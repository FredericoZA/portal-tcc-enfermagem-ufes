import { strict as assert } from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AuthorizedStudent, ProcessData, ProcessMembership } from '../../src/types';
import { DEMO_PROCESSES, INITIAL_SETTINGS } from '../../src/services/demoSeed';
import { accessGroupKey, duplicateAccessNames, groupAccessEntries } from '../../src/utils/linkedEmailAccounts';

test('access display deduplicates repeated records without merging same-name accounts', () => {
  const entry: AuthorizedStudent = {
    id: 'same-id', email: 'joana@ufes.br', nome: 'Joana de Sá', active: true, processIds: [],
    createdAt: '', updatedAt: '', createdBy: '',
  };
  const duplicate = { ...entry, active: false, origin: 'TCC_FORM' } satisfies AuthorizedStudent;
  const namesake = { ...entry, email: 'joana@example.invalid', nome: 'Joana de Sa' };
  const groups = groupAccessEntries([duplicate, entry, namesake]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0], [entry]);
  assert.notEqual(accessGroupKey(groups[0][0]), accessGroupKey(groups[1][0]));
  assert.deepEqual(duplicateAccessNames(groups), [groups]);
});

test('verified linked addresses share TCCs while preserving process permissions and per-address revocation', { timeout: 70000 }, async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'portal-linked-emails-'));
  const stateFile = path.join(directory, 'portal-state.json');
  const master = 'master@fixture.invalid';
  const student = 'joana@edu.ufes.br';
  const advisor = 'joana@ufes.br';
  const other = 'outro@edu.ufes.br';
  const alias = 'joana@example.invalid';
  const now = new Date().toISOString();
  const access = (id: string, email: string, nome: string, role: 'STUDENT' | 'ADVISOR') => ({
    id, email, nome, active: true, processIds: [], roles: [role], origin: 'MASTER_LIST',
    createdAt: now, updatedAt: now, createdBy: master,
  } satisfies AuthorizedStudent);
  const buildProcess = (id: string, studentEmail: string, advisorEmail: string): ProcessData => ({
    ...structuredClone(DEMO_PROCESSES[0]),
    id,
    createdByEmail: studentEmail,
    aluno1: { nome: 'Aluna de Teste', email: studentEmail, matricula: '' },
    aluno2: null,
    orientador: { nome: 'Orientadora de Teste', email: advisorEmail },
    coorientador: null,
    banca: [],
    defesa: { ...structuredClone(DEMO_PROCESSES[0].defesa), localStatus: 'CONFIRMADO',
      startAt: '2026-01-10T12:00:00Z', endAt: '2026-01-10T13:30:00Z' },
  });
  const first = buildProcess('student-record', student, 'advisor-a@example.invalid');
  const second = buildProcess('advisor-record', other, advisor);
  const memberships: ProcessMembership[] = [first, second].flatMap(item => [
    { id: item.id + '-student', processId: item.id, email: item.aluno1.email, roles: ['STUDENT'], active: true, createdAt: now, updatedAt: now },
    { id: item.id + '-advisor', processId: item.id, email: item.orientador.email, roles: ['ADVISOR'], active: true, createdAt: now, updatedAt: now },
  ]);
  await writeFile(stateFile, JSON.stringify({
    settings: { ...INITIAL_SETTINGS, masterEmail: master, ownerEmail: master },
    processes: [first, second], memberships,
    authorizedStudents: [access('student', student, 'Joana de Sá', 'STUDENT'), access('advisor', advisor, 'Joana de Sa', 'ADVISOR'), access('other', other, 'Outra Pessoa', 'STUDENT')],
  }));
  const listener = createServer();
  listener.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  const bound = listener.address();
  assert.ok(bound && typeof bound !== 'string');
  const port = bound.port;
  const stoppedListening = once(listener, 'close');
  listener.close();
  await stoppedListening;
  const base = `http://127.0.0.1:${port}`;
  let child: ChildProcess | undefined;
  let output = '';
  const stop = async () => {
    if (child && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill();
      await exited;
    }
  };
  const start = async () => {
    output = '';
    child = spawn(process.execPath, ['--import', 'tsx', '--input-type=module', '-e',
      "import dotenv from 'dotenv'; dotenv.config = () => ({parsed:{}}); await import('./server.ts');"], {
      env: {
        PATH: globalThis.process.env.PATH,
        NODE_ENV: 'development', HOST: '127.0.0.1', PORT: String(port),
        PORTAL_DATA_DIR: directory, PORTAL_PUBLIC_URL: base, PORTAL_PERSISTENCE_PROVIDER: 'local_file',
        PORTAL_ALLOW_INSECURE_DEMO_AUTH: 'false', PORTAL_ALLOW_LOCAL_OTP_STORE: 'true', PORTAL_OTP_DELIVERY_MODE: 'log',
        PORTAL_SESSION_SECRET: 'synthetic-link-session-secret-for-regression-testing',
        PORTAL_OTP_PEPPER: 'synthetic-link-otp-pepper-for-regression-testing',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', chunk => { output += chunk; });
    child.stderr?.on('data', chunk => { output += chunk; });
    for (let attempt = 0; attempt < 100; attempt++) {
      try { if ((await fetch(base + '/api/health')).ok) return; } catch { /* booting */ }
      assert.equal(child.exitCode, null, output);
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    assert.fail(output);
  };

  const request = (route: string, cookie = '', body?: unknown, method = 'POST') => fetch(base + '/api' + route, {
    headers: { cookie, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    method: body === undefined ? 'GET' : method,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const codeFor = (email: string) => {
    const line = output.split('\n').reverse().find(value => value.startsWith(`[Portal OTP desenvolvimento] ${email}: `));
    const code = line?.match(/(\d{6})$/)?.[1];
    assert.ok(code, 'the isolated provider generated a code');
    return code;
  };
  const signIn = async (email: string) => {
    const sent = await request('/auth/request-code', '', { email });
    assert.equal((await sent.json()).sent, true);
    const challenge = sent.headers.getSetCookie()[0]?.split(';')[0];
    assert.ok(challenge);
    const verified = await request('/auth/verify-code', challenge, { email, code: codeFor(email) });
    assert.equal(verified.status, 200, await verified.clone().text());
    const session = verified.headers.getSetCookie().find(value => value.startsWith('portal_tcc_session='))?.split(';')[0];
    assert.ok(session);
    return session;
  };
  const visible = async (cookie: string) => {
    const response = await request('/processes', cookie);
    assert.equal(response.status, 200);
    return ((await response.json()) as ProcessData[]).map(item => item.id).sort();
  };

  try {
    await start();
    const studentSession = await signIn(student);
    const outsiderSession = await signIn(other);
    const masterSession = await signIn(master);
    assert.equal((await request('/me/linked-emails')).status, 401);
    assert.deepEqual(await visible(studentSession), [first.id]);
    assert.equal((await request('/me/linked-emails/request-code', studentSession, { email: master })).status, 409);
    const sent = await request('/me/linked-emails/request-code', studentSession, { email: advisor });
    assert.equal(sent.status, 200, await sent.clone().text());
    const { challengeId } = await sent.json();
    const detail = { email: advisor, code: codeFor(advisor), challengeId };
    assert.equal((await request('/me/linked-emails/confirm', outsiderSession, detail)).status, 409);
    assert.equal((await request('/me/linked-emails/confirm', studentSession, { ...detail, code: detail.code === '000000' ? '000001' : '000000' })).status, 401);
    assert.deepEqual(await visible(studentSession), [first.id]);
    const confirmed = await request('/me/linked-emails/confirm', studentSession, detail);
    assert.equal(confirmed.status, 200, await confirmed.clone().text());
    assert.deepEqual(new Set((await confirmed.json()).emails), new Set([student, advisor]));
    assert.deepEqual(await visible(studentSession), [second.id, first.id]);
    assert.equal((await request(`/processes/${second.id}/evaluation/draft`, studentSession)).status, 200);
    assert.equal((await request('/admin/access-list', studentSession)).status, 403);
    assert.equal((await request('/admin/access-list/link-emails', masterSession, { entryIds: ['student', 'advisor', 'other'] })).status, 409);
    const newAddress = await request('/me/linked-emails/request-code', studentSession, { email: alias });
    assert.equal(newAddress.status, 200, await newAddress.clone().text());
    const aliasDetail = { email: alias, code: codeFor(alias), challengeId: (await newAddress.json()).challengeId };
    const wrongSession = await request('/me/linked-emails/confirm', outsiderSession, aliasDetail);
    assert.equal(wrongSession.status, 401, await wrongSession.clone().text());
    assert.equal((await request('/auth/request-code', '', { email: alias }).then(response => response.json())).sent, false);
    assert.equal((await request('/me/linked-emails/confirm', studentSession, aliasDetail)).status, 200);
    const beforeRestart = await request('/processes/' + second.id, studentSession);
    assert.equal(beforeRestart.status, 200);
    assert.equal((await beforeRestart.json() as ProcessData).orientador.email, advisor);
    await stop();
    await start();
    const aliasSession = await signIn(alias);
    const advisorSession = await signIn(advisor);
    assert.deepEqual(await visible(aliasSession), [second.id, first.id]);
    assert.deepEqual(await visible(advisorSession), [second.id, first.id]);
    assert.equal((await request('/admin/access-list/advisor', masterSession, { active: false }, 'PATCH')).status, 200);
    assert.deepEqual(await visible(aliasSession), [first.id]);
    assert.deepEqual(await visible(advisorSession), []);
    const accessList = await request('/admin/access-list', masterSession);
    assert.equal(accessList.status, 200);
    const linkedEntry = ((await accessList.json()) as AuthorizedStudent[]).find(entry => entry.email === alias);
    assert.ok(linkedEntry?.linkedLoginOnly);
    assert.equal((await request(`/admin/access-list/${encodeURIComponent(linkedEntry.id)}/unlink-email`, masterSession, {})).status, 200);
    assert.deepEqual(await visible(aliasSession), []);
    assert.equal((await request('/me/linked-emails/request-code', aliasSession, { email: 'unrelated@example.invalid' })).status, 403);
  } finally {
    await stop();
    await rm(directory, { recursive: true, force: true });
  }
});
