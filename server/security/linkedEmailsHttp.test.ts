import { strict as assert } from 'node:assert';
import { spawn, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { AuthorizedStudent, ProcessData, ProcessMembership } from '../../src/types';
import { DEMO_PROCESSES, INITIAL_SETTINGS } from '../../src/services/demoSeed';
import { accessGroupKey, duplicateAccessNames, groupAccessEntries, suggestedEmailLinks } from '../../src/utils/linkedEmailAccounts';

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
  const president = 'presidente@ufes.br';
  const presidentAlias = 'presidente@example.invalid';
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
  const additionalAccess = [
    access('first-a', 'first-a@example.invalid', 'Pessoa Um', 'STUDENT'),
    access('first-b', 'first-b@example.invalid', 'Pessoa Um', 'ADVISOR'),
    access('second-a', 'second-a@example.invalid', 'Pessoa Dois', 'STUDENT'),
    access('second-b', 'second-b@example.invalid', 'Pessoa Dois', 'ADVISOR'),
    access('conflict-a', 'conflict-a@example.invalid', 'Pessoa com Conflito', 'STUDENT'),
    access('conflict-b', 'conflict-b@example.invalid', 'Pessoa com Conflito', 'ADVISOR'),
  ];
  const conflict = buildProcess('conflicting-record', additionalAccess[4].email, additionalAccess[5].email);
  conflict.protocolo = 'TCC - 09845';
  conflict.aluno1.nome = additionalAccess[4].nome;
  conflict.orientador.nome = additionalAccess[5].nome;
  const presidencyRecords = [president, presidentAlias].map((email, index) => {
    const process = buildProcess('presidency-record-' + index, `presidency-student-${index}@edu.ufes.br`, email);
    process.protocolo = `TCC - 0985${index}`;
    process.orientador.nome = 'Docente da Comissão';
    process.banca = structuredClone(DEMO_PROCESSES[0].banca).filter(member => member.funcao !== 'ORIENTADOR');
    if (email===presidentAlias) process.acervo={...process.acervo,submittedAt:undefined};
    return process;
  });
  for (const process of presidencyRecords) {
    memberships.push({
      id: process.id + '-advisor', processId: process.id, email: process.orientador.email,
      roles: ['ADVISOR'], active: true, createdAt: now, updatedAt: now,
    });
  }
  const privilegedAccess = [
    access('president', president, 'Docente da Comissão', 'ADVISOR'),
    access('president-alias', presidentAlias, 'Docente da Comissão', 'ADVISOR'),
    access('master', master, 'Pessoa Master', 'ADVISOR'),
    access('master-alias', 'master@example.invalid', 'Pessoa Master', 'ADVISOR'),
  ];
  await writeFile(stateFile, JSON.stringify({
    settings: {
      ...INITIAL_SETTINGS, masterEmail: master, ownerEmail: master,
      commissionPresidentEmail: president, masterRecoveryEmails: [president],
    },
    processes: [first, second, conflict, ...presidencyRecords], memberships,
    authorizedStudents: [access('student', student, 'Joana de Sá', 'STUDENT'), access('advisor', advisor, 'Joana de Sa', 'ADVISOR'), access('other', other, 'Outra Pessoa', 'STUDENT'), ...additionalAccess, ...privilegedAccess],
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
    const getAccess = async (): Promise<AuthorizedStudent[]> => {
      const response = await request('/admin/access-list', masterSession);
      assert.equal(response.status, 200);
      return response.json();
    };
    const suggestionFor = async (id: string) => {
      const result = suggestedEmailLinks(groupAccessEntries(await getAccess())).find(suggestion =>
        suggestion.entries.some(entry => entry.id === id));
      assert.ok(result, 'a suggestion exists for the test identity');
      return result.key;
    };
    const batch = (keys: string[], session=masterSession) => request(
      '/admin/access-list/link-emails', session, { suggestionKeys: keys },
    );
    const firstKey = await suggestionFor('first-a');
    const oldSecondKey = await suggestionFor('second-a');
    const conflictKey = await suggestionFor('conflict-a');
    const conflictMembers = JSON.parse(conflictKey).map(entry => entry[0]);
    assert.deepEqual(conflictMembers, ['conflict-a','conflict-b']);
    const loadedConflict = (await (await request('/processes', masterSession)).json() as ProcessData[]).find(item => item.id === conflict.id);
    assert.ok(loadedConflict);
    assert.equal(loadedConflict.aluno1.email, additionalAccess[4].email);
    assert.equal(loadedConflict.orientador.email, additionalAccess[5].email);
    assert.equal((await batch([firstKey, oldSecondKey], '')).status, 401);
    assert.equal((await batch([firstKey, oldSecondKey], studentSession)).status, 403);
    assert.equal((await batch([firstKey, firstKey])).status, 400);
    assert.equal((await batch([firstKey, conflictKey])).status, 409);
    assert.ok((await getAccess()).filter(entry => entry.id.startsWith('first-')).every(entry => !entry.linkedEmailGroup));

    const changed = await request('/admin/access-list/second-a', masterSession, {nome:'Pessoa Dóis'}, 'PATCH');
    assert.equal(changed.status, 200, await changed.clone().text());
    assert.equal((await batch([firstKey, oldSecondKey])).status, 409);
    assert.ok((await getAccess()).filter(entry => /^(first|second)-/.test(entry.id)).every(entry => !entry.linkedEmailGroup));

    const currentSecondKey = await suggestionFor('second-a');
    const merged = await batch([firstKey, currentSecondKey]);
    assert.equal(merged.status, 200, await merged.clone().text());
    assert.deepEqual(await merged.json(), {linked:true,groupCount:2});
    const saved = JSON.parse(await readFile(stateFile, 'utf8'));
    const linkOf = (id: string) => (saved.authorizedStudents as AuthorizedStudent[]).find(entry => entry.id === id)?.linkedEmailGroup;
    assert.ok(linkOf('first-a') && linkOf('second-a'));
    assert.equal(linkOf('first-a'), linkOf('first-b'));
    assert.equal(linkOf('second-a'), linkOf('second-b'));
    assert.notEqual(linkOf('first-a'), linkOf('second-a'));
    assert.equal(linkOf('conflict-a'), undefined);
    assert.deepEqual(saved.auditLogs.filter(log => log.action === 'VINCULACAO_EMAIL_MASTER').map(log => log.after.entries.sort()), [
      ['first-a','first-b'], ['second-a','second-b'],
    ]);
    assert.equal((await batch([firstKey,currentSecondKey])).status, 409);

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

    const legacyMerge = (entryIds: string[]) => request('/admin/access-list/link-emails', masterSession, { entryIds });
    assert.equal((await legacyMerge(['master', 'master-alias'])).status, 409);
    assert.equal((await batch([await suggestionFor('master')])).status, 409);
    const presidentSession = await signIn(president);
    const alternateSession = await signIn(presidentAlias);
    assert.deepEqual(await visible(presidentSession), [presidencyRecords[0].id]);
    assert.deepEqual(await visible(alternateSession), [presidencyRecords[1].id]);
    assert.equal((await request('/me/linked-emails/request-code', alternateSession, { email: president })).status, 409);
    assert.equal((await request('/me/linked-emails/request-code', presidentSession, { email: presidentAlias })).status, 403);

    const presidencyKey = await suggestionFor('president');
    assert.equal((await batch([presidencyKey], presidentSession)).status, 403);
    const legacyResult = await legacyMerge(['president', 'president-alias']);
    assert.equal(legacyResult.status, 200, await legacyResult.clone().text());
    assert.equal((await request('/admin/access-list/president-alias/unlink-email', masterSession, {})).status, 200);
    const approved = await batch([await suggestionFor('president')]);
    assert.equal(approved.status, 200, await approved.clone().text());
    const expectedTccs = presidencyRecords.map(process => process.id);
    assert.deepEqual(await visible(presidentSession), expectedTccs);
    assert.deepEqual(await visible(alternateSession), expectedTccs);
    assert.equal((await request(`/processes/${presidencyRecords[0].id}/evaluation/draft`, alternateSession)).status, 200);

    const linkedAdvisorPath = `/processes/${presidencyRecords[1].id}`;
    assert.equal((await request(`${linkedAdvisorPath}/data-review/schema`, presidentSession)).status, 200);
    for (const operation of ['data-review', 'reservation-change']) {
      const response = await request(`${linkedAdvisorPath}/${operation}`, presidentSession, {});
      assert.equal(response.status, 409);
      assert.equal((await response.json()).code, 'STALE_DATA_REVISION');
    }

    const linkedAdvisorRecord = await (await request(linkedAdvisorPath, presidentSession)).json() as ProcessData;
    const edited = await request(`${linkedAdvisorPath}/data-review`, presidentSession, {
      expectedDataRevision: linkedAdvisorRecord.dataRevision,
      confirmed: true,
      titulo: 'Título revisado pela orientadora',
    });
    assert.equal(edited.status, 200, await edited.clone().text());
    assert.equal((await edited.json() as ProcessData).orientador.email, presidentAlias);

    const rolesFor = async (session: string) => (await (await request('/me', session)).json()).globalRoles;
    assert.deepEqual(await rolesFor(presidentSession), ['COMMISSION_PRESIDENT']);
    assert.deepEqual(await rolesFor(alternateSession), []);
    assert.equal((await request('/president/signature-queue', presidentSession)).status, 200);
    assert.equal((await request('/president/signature-queue', alternateSession)).status, 403);
    for (const process of presidencyRecords) {
      const detailPath = `/processes/${process.id}/detail`;
      assert.equal((await (await request(detailPath, alternateSession)).json()).signatureRequiresInstitutionalLogin, true);
      assert.equal((await (await request(detailPath, presidentSession)).json()).signatureRequiresInstitutionalLogin, false);
      for (const type of ['DECLARACAO', 'ATA']) {
        const blocked = await request(`/processes/${process.id}/documents/${type}/sign`, alternateSession, { provider: 'GOV_BR' });
        assert.equal(blocked.status, 403);
        assert.equal((await blocked.json()).code, 'INSTITUTIONAL_SIGNATURE_LOGIN_REQUIRED');
      }
      const release = await request(`/processes/${process.id}/evaluation`, alternateSession, { signatureProvider: 'ASTEN' });
      assert.equal(release.status, 403);
      assert.equal((await release.json()).code, 'INSTITUTIONAL_SIGNATURE_LOGIN_REQUIRED');
      const signAsInstitution = await request(`/processes/${process.id}/documents/ATA/sign`, presidentSession, { provider: 'GOV_BR' });
      assert.equal(signAsInstitution.status, 409, await signAsInstitution.clone().text());
      assert.equal((await signAsInstitution.json()).code, 'DOCUMENT_MODEL_REQUIRED');
    }
    assert.equal((await request('/admin/access-list', alternateSession)).status, 403);
    assert.equal((await request('/me/linked-emails/request-code', alternateSession, { email: 'third@example.invalid' })).status, 403);
    assert.equal((await request('/admin/access-list/president-alias/unlink-email', masterSession, {})).status, 200);
    assert.deepEqual(await visible(presidentSession), [presidencyRecords[0].id]);
    assert.deepEqual(await visible(alternateSession), [presidencyRecords[1].id]);
  } finally {
    await stop();
    await rm(directory, { recursive: true, force: true });
  }
});
