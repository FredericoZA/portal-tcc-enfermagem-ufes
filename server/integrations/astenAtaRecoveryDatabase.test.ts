import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';

const approved = {
  id: 'process-fixture', avaliacao: {status: 'CONCLUIDO'},
  astenSignatureIntent: {documentType: 'ATA', revision: 6, queuedAt: new Date().toISOString()},
};

async function fixture() {
  const db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create table public.portal_runtime_state (id text primary key, payload jsonb);
    insert into public.portal_runtime_state values ('global', '{"processes":[]}');
    create schema vault;
    create table vault.decrypted_secrets (name text, decrypted_secret text);
    create schema cron;
    create table cron.job (jobname text primary key);
    create function cron.schedule(text,text,text) returns bigint language sql as
      $$ insert into cron.job values ($1) returning 1::bigint $$;
    create function cron.unschedule(text) returns boolean language sql as
      $$ delete from cron.job where jobname=$1 returning true $$;
    create schema net;
    create table net.requests (url text, headers jsonb);
    create function net.http_post(url text, body jsonb, headers jsonb, timeout_milliseconds integer)
      returns bigint language sql as $$ insert into net.requests values ($1,$3) returning 1::bigint $$;
  `);
  await db.exec(await readFile('supabase/migrations/20261211125043_bounded_asten_ata_recovery.sql','utf8'));
  const scheduleSql = await readFile('supabase/migrations/20261211125048_schedule_due_asten_ata_recovery.sql','utf8');
  await db.exec(scheduleSql.replace(/^create extension .*;\n/gm, ''));
  return db;
}

async function record(db: PGlite, ...processes: unknown[]) {
  await db.query("update portal_runtime_state set payload=$1 where id='global'", [JSON.stringify({processes})]);
}

const fixtureHash = 'b'.repeat(64);
function claim(db: PGlite, tokenHash = fixtureHash) {
  return db.query<{attempt: number; document_revision: number}>('select * from portal_claim_due_asten_ata_recovery($1)', [tokenHash]);
}

async function makeDue(db: PGlite) {
  await db.query(`update portal_asten_ata_recovery
    set next_check_at=now()-interval '1 second', wake_after=now()+interval '5 minutes', wake_token_sha256=$1
    where finished_at is null`, [fixtureHash]);
}

test('records new approved revisions once, then claims at most three checks 15 minutes apart', async () => {
  const db = await fixture();
  try {
    await record(db, approved);
    await record(db, {...approved, astenSignatureIntent: {...approved.astenSignatureIntent, attemptedAt: new Date().toISOString()}});
    assert.deepEqual((await db.query(`select attempts, extract(epoch from next_check_at - queued_at)::int delay
      from portal_asten_ata_recovery`)).rows, [{attempts: 0, delay: 900}]);
    assert.equal((await claim(db)).rows.length, 0);

    for (let attempt = 1; attempt <= 3; attempt++) {
      await makeDue(db);
      assert.equal((await claim(db)).rows[0].attempt, attempt);
      assert.equal((await claim(db)).rows.length, 0, 'the same window cannot be claimed twice');
    }
    await db.exec("update portal_asten_ata_recovery set next_check_at=now()-interval '1 day'");
    assert.equal((await claim(db)).rows.length, 0);
  } finally { await db.close(); }
});

test('a confirmed send or reopening ends the checks; Gov.br and terms never enter the queue', async () => {
  const db = await fixture();
  try {
    await record(db, approved, {...approved, id: 'gov', signatureProviderPreferences: {ATA: 'GOV_BR'}},
      {...approved, id: 'term', astenSignatureIntent: {...approved.astenSignatureIntent, documentType: 'TERMO'}});
    await record(db, {...approved, astenSignatureIntent: undefined});
    await makeDue(db);
    assert.equal((await claim(db)).rows.length, 0);
    assert.deepEqual((await db.query('select process_id, last_outcome from portal_asten_ata_recovery')).rows,
      [{process_id: approved.id, last_outcome: 'INTENT_CLOSED'}]);

    await record(db, {...approved, astenSignatureIntent: {...approved.astenSignatureIntent, revision: 7}});
    await makeDue(db);
    assert.equal((await claim(db)).rows[0].document_revision, 7);
    await db.query("select portal_finish_asten_ata_recovery($1,7,1::smallint,'SENT')", [approved.id]);
    await makeDue(db);
    assert.equal((await claim(db)).rows.length, 0);
  } finally { await db.close(); }
});

test('only due queue entries wake the Portal, and the cron is removed when they finish', async () => {
  const db = await fixture();
  try {
    const wake = () => db.query('select portal_wake_due_asten_ata_recovery() as request');
    const scheduled = () => db.query('select jobname from cron.job');
    const requests = () => db.query('select url from net.requests');
    assert.equal((await scheduled()).rows.length, 0);
    await record(db, approved);
    assert.equal((await scheduled()).rows.length, 1);
    await wake();
    assert.equal((await requests()).rows.length, 0);
    await db.exec("update portal_asten_ata_recovery set next_check_at=now(), wake_after=now()");
    await wake();
    assert.equal((await requests()).rows.length, 0, 'the destination must be configured');
    await db.query('insert into vault.decrypted_secrets values ($1,$2)',
      ['portal_asten_ata_recovery_url','https://portal.example.test/api/cron/asten-ata-recovery']);
    await wake();
    await wake();
    assert.deepEqual((await requests()).rows, [{url: 'https://portal.example.test/api/cron/asten-ata-recovery'}]);
    const sent = await db.query<{authorization: string}>("select headers->>'Authorization' as authorization from net.requests");
    const ticket = sent.rows[0].authorization.slice('Bearer '.length);
    assert.match(ticket, /^[a-f0-9]{64}$/);
    const ticketHash = createHash('sha256').update(ticket).digest('hex');
    assert.equal((await claim(db)).rows.length, 0, 'a different ticket cannot claim the row');
    assert.equal((await claim(db, ticketHash)).rows[0].attempt, 1);
    assert.equal((await claim(db, ticketHash)).rows.length, 0, 'a ticket is consumed atomically');
    await record(db, {...approved, astenSignatureIntent: undefined});
    await wake();
    assert.equal((await scheduled()).rows.length, 0);

    const access = await db.query<{allowed: boolean}>(
      "select has_function_privilege('authenticated','portal_claim_due_asten_ata_recovery(text)','execute') as allowed");
    assert.equal(access.rows[0].allowed, false);
  } finally { await db.close(); }
});
