#!/usr/bin/env node

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));
const results = [];
const failures = [];

function record(name, error) {
  if (error) {
    failures.push({ name, error: error instanceof Error ? error.message : String(error) });
    console.error(`FAIL  ${name}: ${error instanceof Error ? error.message : String(error)}`);
  } else {
    results.push(name);
    console.log(`PASS  ${name}`);
  }
}

async function check(name, fn) {
  try {
    await fn();
    record(name);
  } catch (error) {
    record(name, error);
  }
}

function includesEvery(haystack, needles) {
  for (const needle of needles) assert.ok(haystack.includes(needle), `não encontrou ${JSON.stringify(needle)}`);
}

async function staticChecks() {
  const [server, types, auth, otp, asten, envExample, pdfHelpers, presidentPage, loginPage, studioPanel, supabaseRuntime, transactionalMigration, outboxMigration] = await Promise.all([
    readFile(path.join(projectRoot, 'server.ts'), 'utf8'),
    readFile(path.join(projectRoot, 'src/types/index.ts'), 'utf8'),
    readFile(path.join(projectRoot, 'server/security/firebaseAuth.ts'), 'utf8'),
    readFile(path.join(projectRoot, 'server/security/portalOtp.ts'), 'utf8'),
    readFile(path.join(projectRoot, 'server/integrations/asten.ts'), 'utf8'),
    readFile(path.join(projectRoot, '.env.example'), 'utf8'),
    readFile(path.join(projectRoot, 'src/utils/pdfHelpers.ts'), 'utf8'),
    readFile(path.join(projectRoot, 'src/pages/CoordenadorPage.tsx'), 'utf8'),
    readFile(path.join(projectRoot, 'src/pages/HomePage.tsx'), 'utf8'),
    readFile(path.join(projectRoot, 'src/components/IntegrationStudioPanel.tsx'), 'utf8'),
    readFile(path.join(projectRoot, 'server/integrations/supabase.ts'), 'utf8'),
    readFile(path.join(projectRoot, 'supabase/migrations/202608310001_portal_transactional_runtime.sql'), 'utf8'),
    readFile(path.join(projectRoot, 'supabase/migrations/202609060001_asten_transactional_outbox_v6.sql'), 'utf8')
  ]);

  await check('papéis globais limitados a Master e Presidente', () => {
    assert.ok(!server.includes('COURSE_COORDINATOR'), 'server.ts ainda contém COURSE_COORDINATOR');
    assert.ok(!types.includes('COURSE_COORDINATOR'), 'GlobalRole ainda contém COURSE_COORDINATOR');
    assert.match(types, /GlobalRole\s*=\s*'MASTER_ADMIN'\s*\|\s*'COMMISSION_PRESIDENT'/);
  });

  await check('lista de acesso usa o guardião de administração máxima', () => {
    assert.match(server, /\['\/api\/admin\/access-list','\/api\/admin\/students'\][^\n]*requireAuthenticated,requireAdministrator/);
    assert.match(server, /\['\/api\/admin\/access-list\/:id','\/api\/admin\/students\/:id'\][^\n]*requireAuthenticated,requireAdministrator/);
  });

  await check('limite de autoria não bloqueia outras participações', () => {
    includesEvery(server, [
      'Cada aluno pode autuar apenas um TCC',
      'process.aluno1.email',
      'process.aluno2?.email',
      "'EXAMINER'",
      "role:'CO_ADVISOR'"
    ]);
    assert.ok(!/membershipsStore[^;]{0,400}Cada aluno pode autuar/.test(server), 'o limite de TCC parece usar memberships em vez de somente autores');
  });

  await check('participantes do primeiro formulário entram na autorização', () => {
    includesEvery(server, [
      "role:'STUDENT',origin:'TCC_FORM'",
      "role:'ADVISOR',origin:'TCC_FORM'",
      "role:'CO_ADVISOR',origin:'TCC_FORM'",
      "role:'EXAMINER',origin:'TCC_FORM'"
    ]);
  });

  await check('OTP comunica cadastro de forma clara, aplica limite por IP, expira e é de uso único', () => {
    includesEvery(server, [
      '/api/auth/request-code',
      "if(!allowedByIp)",
      "canRequestPortalAccess(email)",
      "code:'EMAIL_NOT_REGISTERED'",
      "status(429)",
      'await enforceMinimumResponseTime(startedAt)',
      '/api/auth/verify-code'
    ]);
    includesEvery(otp, [
      "createHmac('sha256'",
      '10 * 60_000',
      'max_attempts: 5',
      'consumed_at',
      'Este código já foi utilizado.'
    ]);
    includesEvery(auth, ['HttpOnly', 'SameSite=Lax', 'timingSafeEqual']);
  });

  await check('downloads privados exigem sessão e vínculo ao processo', () => {
    assert.match(server, /app\.get\('\/api\/processes\/:id\/files\/:kind\/download',requireAuthenticated/);
    assert.match(server, /if\(!process\|\|!canAccessProcess\(identity\.email,process\.id\)\)return res\.status\(404\)/);
    assert.ok(server.includes("'Cache-Control','private, no-store'"), 'download privado sem Cache-Control private, no-store');
  });

  await check('download público tem rota separada e política por artefato', () => {
    assert.ok(/\/api\/public\/processes\/:id\/files\/:kind\/download/.test(server), 'rota pública separada não encontrada');
    includesEvery(server, ['publishFullWork', 'publishExpandedAbstract']);
  });

  await check('Asten usa os signatários e a ordem definidos', () => {
    assert.ok(server.includes("from './server/workflow/signaturePolicy'"));
    assert.ok(server.includes('return registeredSignatureSigners(p,type,currentSettings)'));
    assert.match(asten, /ordem:\s*s\.order/);
  });

  await check('webhook Asten é autenticado e idempotente', () => {
    includesEvery(server, ['safeCompareWebhookSecret', 'normalizeAstenWebhookEvent', 'event.duplicate', 'duplicate:true']);
    includesEvery(asten, ['timingSafeEqual', 'ASTEN_WEBHOOK_SECRET', 'fingerprintWebhook']);
  });

  await check('auditoria aceita busca no servidor', () => {
    assert.match(server, /\/api\/admin\/audit-logs[^\n]*req/);
    assert.ok(/req\.query\.(q|search)|String\(req\.query\?\.(q|search)/.test(server), 'a rota de auditoria ainda não aplica q/search');
  });

  await check('segredos não são expostos em configuração ou VITE_', () => {
    includesEvery(server, ['containsSensitiveConfigurationKey', 'Segredos não podem ser salvos nas configurações.']);
    assert.ok(!/VITE_[A-Z0-9_]*(SECRET|TOKEN|API_KEY|PRIVATE_KEY)/.test(envExample), 'há segredo com prefixo público VITE_ no .env.example');
    assert.ok(!/^ASTEN_API_KEY\s*=.+$/m.test(envExample), 'token Asten não deve ser persistido em .env.example');
    for (const line of envExample.split(/\r?\n/)) {
      if (!/^[A-Z0-9_]*(SECRET|TOKEN|PEPPER|ENCRYPTION_KEY|PRIVATE_KEY)=/.test(line)) continue;
      assert.match(line, /=\s*""\s*$/, `valor sensível preenchido em .env.example: ${line.split('=')[0]}`);
    }
  });

  await check('PDFs não são persistidos no snapshot como Base64',()=>{
    assert.match(server,/signatureJobsStore\.map\(\(\{artifactBase64:_artifact,\.\.\.job\}\)=>job\)/);
    assert.match(server,/formArchiveJobsStore\.map\(\(\{artifactBase64:_artifact,\.\.\.job\}\)=>\(\{\.\.\.job,artifactBase64:''\}\)\)/);
  });

  await check('declaração não possui modelo textual embutido no portal',()=>{
    assert.ok(!pdfHelpers.includes('%PDF-1.4'), 'pdfHelpers ainda contém um PDF de declaração fixo');
    assert.ok(!pdfHelpers.includes('createDeclarationPdfBlob'), 'gerador local de declaração ainda existe');
    assert.ok(presidentPage.includes("downloadProcessDocument(proc.id, 'doc-declaracao')"), 'Área do Presidente não baixa a declaração assinada pela rota autenticada');
  });

  await check('login ativo exige e-mail e código, sem senha ou CPF',()=>{
    const start=loginPage.indexOf('<div data-portal-login-modal');
    assert.ok(start>=0,'modal ativo de acesso não encontrado');
    const login=loginPage.slice(start,loginPage.indexOf('</form>',start));
    assert.doesNotMatch(login,/type="password"|CPF ou Matrícula|Senha de Acesso/);
    includesEvery(login, ['type="email"', 'autoComplete="email"', 'Código de confirmação', 'autoComplete="one-time-code"', 'pattern="[0-9]{6}"']);
  });

  await check('convite usa o modelo de e-mail publicado pelo Master',()=>{
    includesEvery(server, ['workflowEmailTemplateId(template.id)']);
    const render = server.match(/const message\s*=\s*processEmailMessage\(\{[^;]+?\}\);/)?.[0] || '';
    includesEvery(render, ['process:presentedProcess', 'recipient:input.recipient', 'templateId:input.templateId', 'studio:emailStudioWithPublicImages()']);
    assert.ok(!server.includes('officialInvitationEmail('), 'o convite ainda possui um renderizador paralelo');
    assert.ok(!server.includes('const inviteSubject='), 'o assunto do convite continua fixo no servidor');
    assert.ok(!server.includes('const inviteText='), 'o corpo do convite continua fixo no servidor');
  });

  await check('Estúdio não persiste conteúdo de modelos documentais',()=>{
    assert.ok(!studioPanel.includes('value={selectedDoc.templateContentText}'), 'o Estúdio ainda permite editar o conteúdo do documento no portal');
    assert.ok(studioPanel.includes("templateContentText: ''"), 'o snapshot do Estúdio não limpa o conteúdo documental');
    assert.ok(studioPanel.includes('O arquivo visual permanece no Google Drive'), 'a interface não orienta que o arquivo visual permanece no Drive');
    assert.ok(!studioPanel.includes('Fonte oficial única.'), 'a caixa legada Fonte oficial única reapareceu');
    assert.ok(server.includes('DOCX_LAYOUT_IS_SOURCE_OF_TRUTH'), 'a API antiga ainda pode reestilizar o DOCX oficial');
  });

  await check('Supabase usa commit transacional com revisão otimista e projeções normalizadas',()=>{
    includesEvery(supabaseRuntime, ['/rest/v1/rpc/${routine}', 'portal_commit_runtime_patch_v1', 'portal_commit_runtime_state', 'expected_revision', 'portal_runtime_capabilities', 'transactionalRuntimeReady']);
    includesEvery(transactionalMigration, ['for update', "errcode='40001'", 'portal_project_runtime_state', 'portal_runtime_commits', 'portal_signature_jobs', 'portal_email_deliveries', 'portal_audit_events']);
    assert.match(server, /if \(!databaseStatus\.transactionalRuntimeReady\) \{[\s\S]{0,500}throw Object\.assign/, 'produção não bloqueia a ausência do runtime transacional');
    assert.match(supabaseRuntime, /payload(?:\?)?\.asten_transactional_outbox\s*===\s*true/);
    assert.match(supabaseRuntime, /Number\(payload(?:\?)?\.schema_version\)\s*>=\s*6/);
    assert.ok(outboxMigration.includes("'outcome','UNCERTAIN'"), 'resultado ambíguo da Asten não fica bloqueado contra recriação');
    assert.ok(!server.includes('const queued = remotePersistenceQueue;'), 'a resposta ainda captura uma fila antiga antes de a rota agendar o próprio commit');
    assert.match(server, /res\.json = \(\(body: unknown\) => \{[\s\S]{0,700}remotePersistenceQueue\.then\(\(\) => originalJson\(body\)\)/, 'resposta de escrita não aguarda a fila vigente no momento do envio');
  });
}

async function waitForHealth(baseUrl, child) {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`servidor encerrou com código ${child.exitCode}`);
    try {
      const response = await fetch(`${baseUrl}/api/health`);
      if (response.ok) return;
    } catch { /* inicialização em andamento */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('servidor local não ficou saudável em 30 segundos');
}

async function liveChecks() {
  const port = 39000 + Math.floor(Math.random() * 1500);
  const baseUrl = `http://127.0.0.1:${port}`;
  const dataDir = await mkdtemp(path.join(tmpdir(), 'portal-tcc-security-'));
  await writeFile(path.join(dataDir,'portal-state.json'),JSON.stringify({signatureJobs:[{id:'fixture-ata-archived',processId:'demo-proc-3',documentType:'ATA',documentVersion:1,sourceDataRevision:1,status:'ARCHIVED',driveSignedFileId:'fixture-signed-pdf',createdAt:'2026-01-01T00:00:00Z',completedAt:'2026-01-02T00:00:00Z',updatedAt:'2026-01-02T00:00:00Z',signers:[]}]}));
  const output = [];
  // The direct Node loader avoids the tsx CLI IPC socket, which is blocked in
  // some CI/sandbox environments while preserving the same TypeScript runtime.
  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: projectRoot,
    env: {
      ...process.env,
      NODE_ENV: 'development',
      PORT: String(port),
      PORTAL_DATA_DIR: dataDir,
      PORTAL_SESSION_SECRET: 'test-session-secret-0123456789-abcdef',
      PORTAL_OTP_PEPPER: 'test-otp-pepper-0123456789-abcdefghi',
      PORTAL_ALLOW_LOCAL_OTP_STORE: 'true',
      PORTAL_ALLOW_INSECURE_DEMO_AUTH: 'true',
      PORTAL_OTP_DELIVERY_MODE: 'log',
      ASTEN_INTEGRATION_ENABLED: 'false',
      ASTEN_WEBHOOK_SECRET: 'test-webhook-secret-0123456789abcdef',
      PORTAL_TEST_DOCUMENT_RENDERER: 'true',
      PORTAL_PERSISTENCE_PROVIDER: 'local_file'
    },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  child.stdout.on('data', (chunk) => output.push(String(chunk)));
  child.stderr.on('data', (chunk) => output.push(String(chunk)));

  const master = 'master@portal.local';
  const president = 'presidente@portal.local';
  const ordinaryStudent = 'mariana.silva@aluno.ufes.br';
  const newStudent = 'security.test.student@aluno.ufes.br';
  const asUser = (email) => ({ 'content-type': 'application/json', 'x-demo-user-email': email });
  const request = async (pathname, options = {}) => {
    const response = await fetch(`${baseUrl}${pathname}`, options);
    const text = await response.text();
    let body;
    try { body = text ? JSON.parse(text) : null; } catch { body = text; }
    return { response, body };
  };

  try {
    try {
      await waitForHealth(baseUrl, child);
      record('runtime: servidor isolado iniciou');
    } catch (error) {
      record('runtime: servidor isolado iniciou', error);
      return;
    }

    await check('runtime: só Master administra a lista', async () => {
      const unauth = await request('/api/admin/access-list');
      const masterResponse = await request('/api/admin/access-list', { headers: asUser(master) });
      const presidentResponse = await request('/api/admin/access-list', { headers: asUser(president) });
      const studentResponse = await request('/api/admin/access-list', { headers: asUser(ordinaryStudent) });
      const inventedCoordinator = await request('/api/admin/access-list', { headers: asUser('coordenacao.teste@ufes.br') });
      assert.equal(unauth.response.status, 401);
      assert.equal(masterResponse.response.status, 200);
      assert.equal(presidentResponse.response.status, 403);
      assert.equal(studentResponse.response.status, 403);
      assert.equal(inventedCoordinator.response.status, 403);
    });

    await check('runtime: um TCC por autor e participação ilimitada em outro', async () => {
      const profileConfigured = await request('/api/admin/installation-profile', {
        method: 'PATCH', headers: asUser(master), body: JSON.stringify({
          profile: {
            installationId: 'portal-test', portalName: 'Portal TCC Teste', institutionName: 'Instituição Teste', institutionAcronym: 'IT',
            courseName: 'Curso Teste', courseAcronym: 'CT', departmentName: 'Unidade Teste', campusName: 'Campus Teste', city: 'Cidade/UF',
            countryCode: 'BR', locale: 'pt-BR', studentEmailDomains: ['aluno.ufes.br'], internalEmailDomains: ['ufes.br'],
            protocolPrefix: 'TCC', driveRootFolderName: 'PORTAL_TCC_TESTE', defaultInstitutionName: 'Instituição Teste', defaultDefenseLocation: 'Local a confirmar'
          }
        })
      });
      assert.equal(profileConfigured.response.status, 200, JSON.stringify(profileConfigured.body));
      const authorized = await request('/api/admin/access-list', {
        method: 'POST', headers: asUser(master), body: JSON.stringify({ nome: 'Aluno Teste Segurança', email: newStudent, matricula: '2026999999' })
      });
      assert.equal(authorized.response.status, 201, JSON.stringify(authorized.body));
      const payload = {
        aluno1: { nome: 'Aluno Teste Segurança', email: newStudent, matricula: '2026999999' },
        aluno2: null,
        orientador: { nome: 'Orientadora Nova', email: 'orientadora.nova@ufes.br', siape:'1234567' },
        coorientador: null,
        titulo: 'Teste de autorização por papel no processo',
        banca: [
          { nome: 'Mariana Silva de Oliveira', email: ordinaryStudent, docente_ativo: 'Não', funcao: 'EXAMINER_2', instituicao: 'UFES' },
          { nome: 'Examinador Externo', email: 'examinador.seguro@example.org', docente_ativo: 'Não', funcao: 'EXAMINER_3', instituicao: 'Instituição Externa' }
        ],
        defesa: { local:'Auditório do Departamento de Enfermagem', startAt: '2026-12-10T14:00:00.000Z', localStatus: 'PENDENTE' }
      };
      const created = await request('/api/processes', { method: 'POST', headers: asUser(master), body: JSON.stringify(payload) });
      assert.ok([201,202].includes(created.response.status), JSON.stringify(created.body));
      assert.ok(created.body?.id);
      const duplicate = await request('/api/processes', { method: 'POST', headers: asUser(master), body: JSON.stringify({ ...payload, titulo: 'Segundo TCC proibido' }) });
      assert.equal(duplicate.response.status, 409, JSON.stringify(duplicate.body));
      const list = await request('/api/admin/access-list', { headers: asUser(master) });
      const mariana = list.body.find((entry) => entry.email === ordinaryStudent);
      assert.ok(mariana?.roles?.includes('STUDENT'));
      assert.ok(mariana?.roles?.includes('EXAMINER'));
    });

    await check('runtime: OTP autorizado é de uso único', async () => {
      const requested = await request('/api/auth/request-code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: newStudent }) });
      assert.equal(requested.response.status, 200, JSON.stringify(requested.body));
      const otpCookie = requested.response.headers.get('set-cookie').split(';')[0];
      const otpLine = output.join('').split(/\r?\n/).find(line => line.startsWith(`[Portal OTP desenvolvimento] ${newStudent}: `));
      const code = otpLine?.match(/\d{6}$/)?.[0];
      assert.ok(code, 'O canal de entrega local deve receber o código gerado.');
      const fromNewBrowser = await request('/api/auth/request-code', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: newStudent }) });
      assert.equal(fromNewBrowser.response.status, 429);
      assert.equal(fromNewBrowser.body.code, 'OTP_RESEND_COOLDOWN');
      assert.equal(fromNewBrowser.response.headers.has('set-cookie'), false);
      const resumed = await request('/api/auth/request-code', { method: 'POST', headers: { 'content-type': 'application/json', cookie: otpCookie }, body: JSON.stringify({ email: newStudent }) });
      assert.equal(resumed.response.status, 429);
      assert.equal(resumed.body.code, 'OTP_CHALLENGE_ACTIVE');
      assert.ok(Number(resumed.response.headers.get('retry-after')) > 0);
      assert.equal(resumed.response.headers.has('set-cookie'), false);
      for(let attempt=0;attempt<5;attempt++){
        const unrelated = await request('/api/auth/verify-code',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:newStudent,code:'000000'})});
        assert.equal(unrelated.response.status,401);
      }
      const verified = await request('/api/auth/verify-code', { method: 'POST', headers: { 'content-type': 'application/json', cookie:otpCookie }, body: JSON.stringify({ email: newStudent, code }) });
      assert.equal(verified.response.status, 200, JSON.stringify(verified.body));
      assert.match(verified.response.headers.get('set-cookie') || '', /HttpOnly/i);
      const reused = await request('/api/auth/verify-code', { method: 'POST', headers: { 'content-type': 'application/json', cookie:otpCookie }, body: JSON.stringify({ email: newStudent, code }) });
      assert.equal(reused.response.status, 401, JSON.stringify(reused.body));
    });

    await check('runtime: download privado não revela existência', async () => {
      const unauth = await request('/api/processes/demo-proc-3/files/trabalho-completo/download');
      const unrelated = await request('/api/processes/demo-proc-3/files/trabalho-completo/download', { headers: asUser('joao.pedro@aluno.ufes.br') });
      assert.equal(unauth.response.status, 401);
      assert.equal(unrelated.response.status, 404);
    });

    await check('runtime: somente Master configura pastas Asten; aluno não inicia ata ou declaração',async()=>{
      for(const email of [ordinaryStudent,president]){
        const forbidden=await request('/api/integrations/asten/folders',{headers:asUser(email)});
        assert.equal(forbidden.response.status,403);
        const mutation=await request('/api/integrations/asten/folders',{method:'PUT',headers:asUser(email),body:JSON.stringify({mapping:{ATA:1,TERMO:2,DECLARACAO:3}})});
        assert.equal(mutation.response.status,403);
      }
      const anonymous=await request('/api/integrations/asten/folders');assert.equal(anonymous.response.status,401);
      for(const type of ['ATA','DECLARACAO']){
        const wrongRole=await request(`/api/processes/demo-proc-3/documents/${type}/sign`,{method:'POST',headers:asUser('lucas.almeida@aluno.ufes.br'),body:JSON.stringify({recipientEmail:'forjado@example.org',signers:[{email:'forjado@example.org'}]})});
        assert.equal(wrongRole.response.status,403);
        const unrelated=await request(`/api/processes/demo-proc-3/documents/${type}/sign`,{method:'POST',headers:asUser('joao.pedro@aluno.ufes.br'),body:'{}'});
        assert.equal(unrelated.response.status,404);
      }
    });

    await check('runtime: rota pública é anônima e separada', async () => {
      const unknown = await request('/api/public/processes/processo-inexistente/files/trabalho-completo/download');
      assert.equal(unknown.response.status, 404, `esperava 404 anônimo; recebeu ${unknown.response.status}`);
    });

    await check('runtime: DTO público não expõe e-mails nem metadados internos', async () => {
      const publicList = await request('/api/processes');
      assert.equal(publicList.response.status, 200, JSON.stringify(publicList.body));
      const serialized = JSON.stringify(publicList.body);
      for (const forbidden of ['invitationRecipients','invitationDriveFileId','localEvidenceUrl','localConfirmedBy','submittedBy','driveFolderId','createdByEmail']) {
        assert.ok(!serialized.includes(forbidden), `campo interno exposto: ${forbidden}`);
      }
      assert.ok(!/@(?:ufes\.br|aluno\.ufes\.br|example\.org)/i.test(serialized), 'um e-mail pessoal apareceu na resposta pública');
    });

    await check('runtime: aluno não altera participantes pelo PATCH genérico', async () => {
      const before = await request('/api/processes/demo-proc-3', { headers: asUser('lucas.almeida@aluno.ufes.br') });
      assert.equal(before.response.status, 200, JSON.stringify(before.body));
      const attempted = await request('/api/processes/demo-proc-3', { method:'PATCH', headers:asUser('lucas.almeida@aluno.ufes.br'), body:JSON.stringify({orientador:{nome:'Atacante',email:'atacante@example.org'},banca:[],defesa:{localStatus:'CONFIRMADO',invitationDriveFileId:'forjado'}}) });
      assert.ok([200,400,403,409].includes(attempted.response.status),JSON.stringify(attempted.body));
      if(attempted.response.status===200){
        assert.equal(attempted.body.orientador.email,before.body.orientador.email);
        assert.deepEqual(attempted.body.banca,before.body.banca);
        assert.equal(attempted.body.defesa.invitationDriveFileId,before.body.defesa.invitationDriveFileId);
      }
      const preserved=await request('/api/processes/demo-proc-3',{headers:asUser('lucas.almeida@aluno.ufes.br')});assert.equal(preserved.body.orientador.email,before.body.orientador.email);assert.deepEqual(preserved.body.banca,before.body.banca);assert.equal(preserved.body.defesa.invitationDriveFileId,before.body.defesa.invitationDriveFileId);
    });

    await check('runtime: respostas aplicam cabeçalhos de endurecimento', async () => {
      const response=await fetch(`${baseUrl}/api/health`);
      assert.equal(response.headers.get('x-content-type-options'),'nosniff');
      assert.equal(response.headers.get('x-frame-options'),'DENY');
      assert.match(response.headers.get('content-security-policy')||'',/default-src 'self'/);
      assert.match(response.headers.get('referrer-policy')||'',/(no-referrer|strict-origin)/);
    });

    await check('runtime: TERMO só existe quando há publicação', async () => {
      const models = Object.fromEntries(['CONVITE', 'ATA', 'TERMO', 'DECLARACAO'].map((type) => [type, {
        id: `model-${type.toLowerCase()}`, type, label: type, fileName: `${type}.docx`, driveFileId: `drive-model-${type.toLowerCase()}`, templateContentText: ''
      }]));
      const settings = (await request('/api/settings', { headers: asUser(master) })).body;
      const expectedRevision = (settings.integrationStudioDraft || settings.integrationStudio)?.revision || 0;
      const configured = await request('/api/admin/settings', {
        method: 'PATCH', headers: asUser(master),
        body: JSON.stringify({
          studioExpectedRevision: expectedRevision,
          studioSaveMode: 'publish',
          integrationStudio: {
            schemaVersion: 3, revision: expectedRevision + 1, savedAt: new Date().toISOString(), savedBy: master,
            brandKit: { institutionName: 'Universidade de Teste', courseName: 'Curso de Teste', primaryColor: '#005830', secondaryColor: '#ffffff', accentColor: '#0f766e', textColor: '#172033', universityLogoUrl: '', courseLogoUrl: '', emailBannerUrl: '', fontFamily: 'Arial', documentHeaderText: '', documentFooterText: '', emailFooterText: '' },
            driveModelosFolderUrl: '', documentDesigns: {}, emailDesigns: {}, formDesigns: {}, matrixColumns: [{ id: 'AUTORIZACAO_TESTE', name: 'AUTORIZACAO_TESTE', label: 'Autorização de teste', dataType: 'text' }, { id: 'PUBLICAR_TRABALHO', name: 'PUBLICAR_TRABALHO', label: 'Publicar trabalho', dataType: 'text' }], matrixRows: [],
            docTemplates: Object.values(models).map((model) => ({ ...model, driveFileUrl: `https://drive.google.com/file/d/${model.driveFileId}/view` })),
            emailTemplates: [{ id: 'email-convite-test', name: 'Convite', recipient: '{{ORIENTADOR_EMAIL}}', subject: 'Convite {{PROTOCOLO}}', body: 'Segue o convite.', attachments: ['model-convite'] }], formTemplates: [{ id: 'confirmacao-aluno', title: 'Confirmação do aluno', stage: 'DADOS FINAIS', targetRole: 'Aluno', description: 'Formulário configurável para teste.', isActive: true, questions: [{ id: 'aceite', fieldKey: 'AUTORIZACAO_TESTE', label: 'Confirma a informação?', fieldType: 'select', expectedAnswer: '', options: ['Sim', 'Não'], required: true }] }],
            workflowStages: [
              { id: 'stage-invite', stageNumber: 1, title: 'Convite', triggerEvent: 'LOCATION_CONFIRMED', actions: [{ id: 'invite-doc', type: 'doc', refId: 'model-convite', title: 'Gerar convite' }, { id: 'invite-mail', type: 'email', refId: 'email-convite-test', title: 'Enviar convite' }] },
              { id: 'stage-ata', stageNumber: 2, title: 'Ata', triggerEvent: 'EVALUATION_SUBMITTED', actions: [{ id: 'ata-doc', type: 'doc', refId: 'model-ata', title: 'Gerar ata' }] },
              { id: 'stage-test', stageNumber: 3, title: 'Teste', triggerEvent: 'REPOSITORY_SUBMITTED', description: 'Libera o formulário configurável após os dados finais.', actions: [{ id: 'term-doc', type: 'doc', refId: 'model-termo', title: 'Gerar termo', condition: { fieldKey: 'PUBLICAR_TRABALHO', operator: 'IS_TRUE' } }] }
              ,{ id:'stage-declaration',stageNumber:4,title:'Declaração',triggerEvent:'PUBLICATION_CLEARED',actions:[{id:'declaration-doc',type:'doc',refId:'model-declaracao',title:'Gerar declaração'}]}
              ,{id:'stage-future-form',stageNumber:5,title:'Confirmação futura',triggerEvent:'PROCESS_COMPLETED',actions:[{ id: 'action-test', type: 'form', refId: 'confirmacao-aluno', title: 'Liberar confirmação do aluno' }]}
            ],
            auditTrail: []
          }
        })
      });
      assert.equal(configured.response.status, 200, JSON.stringify(configured.body));
      const baseFinalData = {
        palavrasChave: ['Oncologia', 'Quimioterapia', 'Enfermagem', 'Segurança', 'Cuidado'],
        resumoSintese: 'Primeiro parágrafo do resumo sintético, com objetivos e método.\n\nSegundo parágrafo do resumo sintético, com resultados e conclusões.',
        workType: 'MONOGRAFIA'
      };
      const initialReopen=await request('/api/processes/demo-proc-3/repository/reopen',{method:'POST',headers:asUser('lucas.almeida@aluno.ufes.br'),body:JSON.stringify({reason:'Correção dos arquivos da entrega'})});assert.equal(initialReopen.response.status,200,JSON.stringify(initialReopen.body));
      for(const malformed of [{resumoSintese:{text:'Resumo'}},{palavrasChave:['Oncologia','Quimioterapia','Enfermagem','Segurança',{}]},{workType:['ARTIGO']}]){
        const invalid=await request('/api/processes/demo-proc-3/final-data',{method:'POST',headers:asUser('lucas.almeida@aluno.ufes.br'),body:JSON.stringify({...baseFinalData,...malformed})});
        assert.equal(invalid.response.status,400,JSON.stringify(invalid.body));
      }
      const privateSubmission = await request('/api/processes/demo-proc-3/final-data', {
        method: 'POST', headers: asUser('lucas.almeida@aluno.ufes.br'),
        body: JSON.stringify({ ...baseFinalData, publishFullWork: false, publishExpandedAbstract: false })
      });
      assert.ok([200,202].includes(privateSubmission.response.status), JSON.stringify(privateSubmission.body));
      const privateDocs = await request('/api/processes/demo-proc-3/documents', { headers: asUser('lucas.almeida@aluno.ufes.br') });
      assert.equal(privateDocs.response.status, 200, JSON.stringify(privateDocs.body));
      const pendingDeclarationJobs=await request('/api/processes/demo-proc-3/signatures',{headers:asUser(master)});
      assert.equal(pendingDeclarationJobs.response.status,200);
      assert.ok(!pendingDeclarationJobs.body.some(job=>job.documentType==='DECLARACAO'),'Declaração não pode iniciar Asten antes da escolha da Presidência');
      assert.ok(privateDocs.body.filter((document)=>document.type==='TERMO').every((document)=>document.status==='NAO_DISPONIVEL'), 'TERMO disponível sem publicação');
      const prohibitedTerm = await request('/api/processes/demo-proc-3/documents/TERMO/sign', { method: 'POST', headers: asUser('lucas.almeida@aluno.ufes.br'), body: '{}' });
      assert.equal(prohibitedTerm.response.status, 409, JSON.stringify(prohibitedTerm.body));

      const reopen=await request('/api/processes/demo-proc-3/repository/reopen',{method:'POST',headers:asUser('lucas.almeida@aluno.ufes.br'),body:JSON.stringify({reason:'Correção dos arquivos da entrega'})});assert.equal(reopen.response.status,200,JSON.stringify(reopen.body));
      const publicSubmission = await request('/api/processes/demo-proc-3/final-data', {
        method: 'POST', headers: asUser('lucas.almeida@aluno.ufes.br'),
        body: JSON.stringify({ ...baseFinalData, publishFullWork: true, publishExpandedAbstract: false })
      });
      assert.ok([200,202].includes(publicSubmission.response.status), JSON.stringify(publicSubmission.body));
      const publicDocs = await request('/api/processes/demo-proc-3/documents', { headers: asUser('lucas.almeida@aluno.ufes.br') });
      assert.equal(publicDocs.response.status, 200, JSON.stringify(publicDocs.body));
      assert.ok(publicDocs.body.some((document) => document.type === 'TERMO'), 'TERMO ausente com publicação autorizada');
    });

    await check('runtime: formulário futuro permanece bloqueado até o evento configurado', async () => {
      const available = await request('/api/processes/demo-proc-3/forms', { headers: asUser('lucas.almeida@aluno.ufes.br') });
      assert.equal(available.response.status, 200, JSON.stringify(available.body));
      assert.ok(!available.body.some((form) => form.id === 'confirmacao-aluno'));
      const invalid = await request('/api/processes/demo-proc-3/forms/confirmacao-aluno/submissions', { method: 'POST', headers: asUser('lucas.almeida@aluno.ufes.br'), body: JSON.stringify({ answers: {} }) });
      assert.equal(invalid.response.status, 404, JSON.stringify(invalid.body));
    });

    await check('runtime: assinatura falha fechada sem Google Drive autorizado', async () => {
      const result = await request('/api/processes/demo-proc-3/documents/TERMO/sign', { method: 'POST', headers: asUser('lucas.almeida@aluno.ufes.br'), body: '{}' });
      assert.equal(result.response.status, 409, JSON.stringify(result.body));
      assert.ok(!result.body?.job, 'um trabalho Asten não deveria ser criado antes do arquivamento no Drive');
    });

    await check('runtime: Gov.br exige documento preparado e preserva a Ata arquivada',async()=>{
      const headers=asUser(master);
      const upload=await request('/api/uploads/staging',{method:'POST',headers,body:JSON.stringify({purpose:'GOV_BR_SIGNED_PDF',processId:'demo-proc-3'})});
      assert.equal(upload.response.status,409);assert.equal(upload.body.code,'GOVBR_JOB_REQUIRED');
      const signed=await request('/api/signatures/jobs/qualquer/govbr/complete',{method:'POST',headers,body:'{}'});assert.equal(signed.response.status,404);
      const download=await request('/api/signatures/jobs/qualquer/govbr/download',{headers});assert.equal(download.response.status,404);
      const manual=await request('/api/processes/demo-proc-3/documents/ATA/sign',{method:'POST',headers,body:JSON.stringify({provider:'GOV_BR'})});assert.equal(manual.response.status,409,JSON.stringify(manual.body));assert.match(manual.body.error,/já está assinado/);
    });

    await check('runtime: webhook exige segredo, envelope válido e vínculo com o portal', async () => {
      const invalid = { evento: 'teste_homologacao', idEnvelope:'envelope-inexistente-001', status:'EM_ANDAMENTO' };
      const rejected = await request('/api/integrations/asten/webhook', { method:'POST', headers:{'content-type':'application/json','x-portal-webhook-key':'errado'}, body:JSON.stringify(invalid) });
      assert.equal(rejected.response.status,401);
      const malformed = await request('/api/integrations/asten/webhook', { method:'POST', headers:{'content-type':'application/json','x-portal-webhook-key':'test-webhook-secret-0123456789abcdef'}, body:JSON.stringify(invalid) });
      assert.equal(malformed.response.status,400);
      const unmatched = await request('/api/integrations/asten/webhook', { method:'POST', headers:{'content-type':'application/json','x-portal-webhook-key':'test-webhook-secret-0123456789abcdef'}, body:JSON.stringify({envelope:{id:'123456',status:'2'}}) });
      assert.equal(unmatched.response.status,409,'O Portal deve recusar eventos de envelopes externos.');
    });

    await check('runtime: logs são pesquisáveis por pessoa ou código', async () => {
      const byPerson = await request(`/api/admin/audit-logs?q=${encodeURIComponent(newStudent)}`, { headers: asUser(master) });
      assert.equal(byPerson.response.status, 200);
      assert.ok(Array.isArray(byPerson.body) && byPerson.body.length > 0, 'busca por pessoa vazia');
      assert.ok(byPerson.body.every((entry) => JSON.stringify(entry).toLowerCase().includes(newStudent)));
      const processes = await request('/api/processes', { headers: asUser(master) });
      const created = processes.body.find((process) => process.aluno1?.email === newStudent);
      assert.ok(created?.protocolo);
      const byCode = await request(`/api/admin/audit-logs?q=${encodeURIComponent(created.protocolo)}`, { headers: asUser(master) });
      assert.equal(byCode.response.status, 200);
      assert.ok(byCode.body.length > 0, 'busca por código vazia');
      assert.ok(byCode.body.every((entry) => JSON.stringify(entry).toLowerCase().includes(created.protocolo.toLowerCase())));
    });

    await check('runtime: esquema inicial autenticado expõe somente o formulário do aluno', async () => {
      assert.equal((await request('/api/forms/registration-schema')).response.status, 401);
      const schema = await request('/api/forms/registration-schema', { headers: asUser(ordinaryStudent) });
      assert.equal(schema.response.status, 200);
      assert.equal(schema.body.operationalConfig.reservation.departmentEmail, '');
      assert.equal(schema.body.emailTemplates, undefined);
      assert.equal(schema.body.docTemplates, undefined);
      assert.ok(schema.body.formTemplates.every(form => form.id === 'form-reserva-aluno'));
    });

    await check('runtime: rascunho é privado, versionado e não aceita conflito silencioso', async () => {
      const draftStudent='rascunho.seguro@aluno.ufes.br';
      for (const email of [draftStudent,'outro@aluno.ufes.br']) {
        const enrollment=await request('/api/admin/access-list',{method:'POST',headers:asUser(master),body:JSON.stringify({nome:'Aluno de teste',email})});
        assert.equal(enrollment.response.status,201);
      }
      assert.equal((await request('/api/registration/draft')).response.status,401);
      const schema=(await request('/api/forms/registration-schema',{headers:asUser(draftStudent)})).body;
      const saved=await request('/api/registration/draft',{method:'PUT',headers:asUser(draftStudent),body:JSON.stringify({expectedRevision:0,schemaRevision:schema.revision,section:0,answers:{ALUNO_1_NOME:'Aluno de Rascunho',ALUNO_1_EMAIL:'redirecionado@example.org'}})});
      assert.equal(saved.response.status,200,JSON.stringify(saved.body));assert.equal(saved.body.answers.ALUNO_1_EMAIL,draftStudent);assert.equal(saved.body.revision,1);
      assert.equal((await request('/api/registration/draft',{headers:asUser('outro@aluno.ufes.br')})).body,null);
      const conflict=await request('/api/registration/draft',{method:'PUT',headers:asUser(draftStudent),body:JSON.stringify({expectedRevision:0,schemaRevision:schema.revision,answers:{}})});assert.equal(conflict.response.status,409);
      assert.equal((await request('/api/registration/draft',{method:'DELETE',headers:asUser(draftStudent)})).response.status,200);
    });

    await check('runtime: não existe confirmação manual nem envio de comprovante de reserva', async () => {
      const processes=(await request('/api/processes',{headers:asUser(master)})).body;const target=processes.find(process=>process.aluno1?.email===newStudent);assert.ok(target?.id);
      const before=await request(`/api/processes/${target.id}`,{headers:asUser(master)});
      const missing=await request(`/api/processes/${target.id}/confirm-location`,{method:'POST',headers:asUser(master),body:JSON.stringify({local:'Auditório',confirmationReceived:true,manualConfirmationReason:'Conferência administrativa de teste'})});
      assert.equal(missing.response.status,404);assert.equal(missing.body.code,'API_NOT_FOUND');
      const badProof=await request(`/api/processes/${target.id}/location-proof`,{method:'POST',headers:asUser(master),body:JSON.stringify({fileName:'texto.pdf',contentBase64:Buffer.from('isto não é pdf').toString('base64')})});assert.equal(badProof.response.status,404);assert.equal(badProof.body.code,'API_NOT_FOUND');
      const staging=await request('/api/uploads/staging',{method:'POST',headers:asUser(master),body:JSON.stringify({purpose:'LOCATION_PROOF',processId:target.id,fileName:'reserva.pdf',size:1024,mimeType:'application/pdf',sha256:'a'.repeat(64)})});assert.equal(staging.response.status,400);
      const after=await request(`/api/processes/${target.id}`,{headers:asUser(master)});assert.equal(after.body.dataRevision,before.body.dataRevision);assert.equal(after.body.defesa.localStatus,before.body.defesa.localStatus);
    });

    await check('runtime: central de fluxo é administrativa e a prévia real falha fechada sem Google', async () => {
      assert.equal((await request('/api/admin/workflow/operations')).response.status,401);
      assert.equal((await request('/api/admin/workflow/operations',{headers:asUser(ordinaryStudent)})).response.status,403);
      const operations=await request('/api/admin/workflow/operations',{headers:asUser(master)});assert.equal(operations.response.status,200);assert.ok(Array.isArray(operations.body.queue));assert.ok(Array.isArray(operations.body.deadlines));
      const preview=await request('/api/admin/models/CONVITE/preview',{method:'POST',headers:asUser(master),body:JSON.stringify({answers:{TITULO:'Amostra'}})});assert.equal(preview.response.status,422);assert.equal(preview.body.contentBase64,undefined);
    });

    await check('runtime: panorama estatístico e exportações são administrativos', async () => {
      for (const format of ['', '?format=csv', '?format=pdf']) {
        assert.equal((await request('/api/admin/analytics/advanced' + format)).response.status, 401);
        assert.equal((await request('/api/admin/analytics/advanced' + format, { headers: asUser(ordinaryStudent) })).response.status, 403);
        const report = await request('/api/admin/analytics/advanced' + format, { headers: asUser(master) });
        assert.equal(report.response.status, 200);
        assert.match(report.response.headers.get('cache-control'), /no-store/);
        if (format.includes('pdf')) assert.match(report.body.slice(0, 8), /^%PDF-/);
        else if (format.includes('csv')) assert.match(report.body, /Tempo por etapa/);
        else assert.ok(Array.isArray(report.body.stages));
        assert.ok(!JSON.stringify(report.body).includes(ordinaryStudent));
      }
    });

    await check('runtime: simulador administrativo não grava efeitos no processo', async () => {
      const endpoint = '/api/admin/workflow/simulate';
      assert.equal((await request(endpoint, { method: 'POST', headers: asUser(ordinaryStudent), body: '{}' })).response.status, 403);
      const before = (await request('/api/processes', { headers: asUser(master) })).body;
      const simulation = await request(endpoint, { method: 'POST', headers: asUser(master), body: JSON.stringify({ scenario: { locationConfirmed: false } }) });
      assert.equal(simulation.response.status, 200, JSON.stringify(simulation.body));
      assert.equal(simulation.body.externalEffects, false);
      assert.deepEqual((await request('/api/processes', { headers: asUser(master) })).body, before);
    });

    await check('runtime: configuração recusa segredo aninhado', async () => {
      const attempt = await request('/api/admin/settings', {
        method: 'PATCH', headers: asUser(master), body: JSON.stringify({ integrations: { astenApiKey: 'nao-persistir' } })
      });
      assert.equal(attempt.response.status, 400, JSON.stringify(attempt.body));
    });
  } finally {
    child.kill('SIGTERM');
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 3000);
      child.once('exit', () => { clearTimeout(timer); resolve(); });
    });
    await rm(dataDir, { recursive: true, force: true });
    if (failures.length && process.env.PORTAL_TEST_VERBOSE === 'true') {
      console.error('\n--- saída do servidor local ---\n' + output.join('').replace(/^\[Portal OTP desenvolvimento\].*$/gm, '[Portal OTP desenvolvimento] [omitido]').slice(-12000));
    }
  }
}

console.log('Portal TCC — auditoria de fluxo seguro\n');
await staticChecks();
if (process.env.STATIC_ONLY !== 'true') await liveChecks();

console.log(`\nResultado: ${results.length} aprovados; ${failures.length} falharam.`);
if (failures.length) {
  console.error('\nFalhas:');
  for (const failure of failures) console.error(`- ${failure.name}: ${failure.error}`);
  process.exitCode = 1;
}
