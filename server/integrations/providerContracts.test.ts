import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { assertAstenEnvelopeAuthentication, assertAstenEnvelopeDestination, assertAstenEnvelopeSigners, buildAstenEnvelopeParams, AstenRepositorySelectionError, parseAstenAccountAndRepository, extractAstenSignedPdf, extractAstenEnvelopeIdentity, inferAstenJobStatus, callAsten } from './asten';
import { buildGoogleAuthorizationUrl, decodeGoogleOAuthState, getGoogleWorkspaceScopes } from './googleWorkspace';
import { buildSupabaseAdminHeaders } from './supabase';
import { buildProtocol, emailMatchesDomains } from '../../src/utils/installationProfile';
import { DEFAULT_INSTALLATION_PROFILE } from '../../src/constants/installation';
import { parseStudentImportFile } from '../../src/utils/studentImport';

test('contrato Asten mantém PDF confidencial, envio explícito e prioridade paralela', () => {
  process.env.ASTEN_WEBHOOK_SECRET='w'.repeat(40);
  process.env.ASTEN_CALLBACK_URL='https://portal.example/api/integrations/asten/webhook';
  process.env.PORTAL_PUBLIC_URL='https://portal.example';
  process.env.ASTEN_REQUIRE_CODE='false';
  process.env.ASTEN_AUTHENTICATION_OPTION='4';
  const contentBase64=Buffer.from('%PDF-1.4\nobj\n%%EOF','utf8').toString('base64');
  const payload=buildAstenEnvelopeParams({description:'TCC-2026-0001 — Termo',fileName:'termo.pdf',mimeType:'application/pdf',contentBase64,repositoryId:42,signers:[{name:'Aluno',email:'aluno@example.edu',order:1,cellphone:'(11) 99999-9999'},{name:'Prof.ª Dr.ª Márcia Valéria de Souza Almeida',email:'orientador@example.edu',order:1,cellphone:'11999998888'}]});
  const envelope=payload.Envelope as any;
  assert.equal(envelope.listaSignatariosEnvelope.SignatarioEnvelope[1].ConfigAssinatura.nomeSignatario,'Prof.ª Dr.ª Márcia Valéria de Souza Almeida');
  assert.equal(payload.encaminharImediatamente,'N');
  assert.equal(payload.detectarModeloSimilar,'N');
  assertAstenEnvelopeAuthentication(envelope.listaSignatariosEnvelope,[{email:'aluno@example.edu',order:1,cellphone:'11999999999'},{email:'orientador@example.edu',order:1,cellphone:'11999998888'}]);
  const divergent=structuredClone(envelope.listaSignatariosEnvelope);
  divergent.SignatarioEnvelope[0].ConfigAssinatura.opcaoAutenticacao='2';
  assert.throws(()=>assertAstenEnvelopeAuthentication(divergent,[{email:'aluno@example.edu',order:1,cellphone:'11999999999'},{email:'orientador@example.edu',order:1,cellphone:'11999998888'}]),/autenticação/);
  assert.throws(()=>buildAstenEnvelopeParams({description:'Teste',fileName:'teste.pdf',mimeType:'application/pdf',contentBase64,repositoryId:42,signers:[{name:'Aluno',email:'aluno@example.edu',order:1}]}),/celular autorizado/);
  assert.equal(envelope.confidencial,'S');
  assert.equal(envelope.usarOrdem,'S');
  assert.equal(envelope.listaSignatariosEnvelope.SignatarioEnvelope[0].ConfigAssinatura.exigirCodigo,'N');
  assert.equal(envelope.listaSignatariosEnvelope.SignatarioEnvelope[0].ConfigAssinatura.opcaoAutenticacao,'4');
  assert.equal(envelope.listaSignatariosEnvelope.SignatarioEnvelope[0].ConfigAssinatura.celularSignatario,'11999999999');
  assert.equal(envelope.listaSignatariosEnvelope.SignatarioEnvelope[1].ConfigAssinatura.celularSignatario,'11999998888');
  assert.throws(()=>buildAstenEnvelopeParams({description:'Teste',fileName:'teste.pdf',mimeType:'application/pdf',contentBase64,repositoryId:42,signers:[{name:'Aluno',email:'aluno@example.edu',order:1,cellphone:'invalido'}]}),/Celular.*inválido/);
  assert.deepEqual(envelope.listaSignatariosEnvelope.SignatarioEnvelope.map((item:any)=>item.ordem),[1,1]);
  assert.equal(envelope.listaSignatariosEnvelope.SignatarioEnvelope[0].ConfigAssinatura.permitirDelegar,'N');
  assert.equal(envelope.urlCallbackHeaderProp,'x-portal-webhook-key');
  assert.equal('tokenAPI' in envelope,false);
});

test('Asten informa erro textual do provedor sem revelar a credencial', async () => {
  const originalFetch=globalThis.fetch;
  const token='token-ficticio-do-teste-asten';
  try {
    globalThis.fetch=async()=>new Response(JSON.stringify({error:`Saldo indisponível para ${token}`}),{status:400,headers:{'content-type':'application/json'}});
    await assert.rejects(callAsten('getIdentificador',{},token),(error:unknown)=>{
      assert.ok(error instanceof Error);
      assert.match(error.message,/Saldo indisponível/);
      assert.ok(!error.message.includes(token));
      return true;
    });
  } finally { globalThis.fetch=originalFetch; }
});

test('API Asten resolve Usuario.id e recusa repositório não autorizado',()=>{
  const identity={Usuario:{id:'3'}};
  const repos=[{id:'113',Usuario:{id:'3'},isProprietario:'S',compartilharCriacaoDocs:'S'}, {id:'44',Usuario:{id:'4'},isProprietario:'S'}];
  assert.deepEqual(parseAstenAccountAndRepository(identity,repos,undefined),{identifier:'3',repositoryId:113});
  assert.throws(()=>parseAstenAccountAndRepository(identity,repos,'44'),/não pertence/);
  assert.throws(()=>parseAstenAccountAndRepository({},repos,'113'),/Usuario.id/);
  assert.throws(()=>parseAstenAccountAndRepository(identity,[...repos,{id:'114',Usuario:{id:'3'},isProprietario:'S'}],undefined),/ASTEN_REPOSITORY_ID/);
});
test('Asten distingue lista vazia e permite selecionar somente um repositório autorizado', () => {
  const identity = {Usuario: {id: 3}};
  const repos = [{id: 113, nome: 'Portal TCC', Usuario: {id: 3}, isProprietario: 'S'}, {id: 114, nome: 'Secretaria', Usuario: {id: 3}, compartilharCriacaoDocs: 'S'}, {id: 115, nome: 'Conta de terceiro', Usuario: {id: 4}, isProprietario: 'S'}];
  assert.throws(() => parseAstenAccountAndRepository(identity, repos, undefined), (error: unknown) => {
    assert.ok(error instanceof AstenRepositorySelectionError);
    assert.equal(error.code, 'ASTEN_REPOSITORY_SELECTION_REQUIRED');
    assert.deepEqual(error.repositories, [{id: 113, name: 'Portal TCC'}, {id: 114, name: 'Secretaria'}]);
    return true;
  });
  assert.deepEqual(parseAstenAccountAndRepository(identity, repos, '114'), {identifier: '3', repositoryId: 114});
  assert.throws(() => parseAstenAccountAndRepository(identity, repos, '115'), /não pertence/);
  assert.throws(() => parseAstenAccountAndRepository(identity, repos, '114x'), /numérico/);
  assert.throws(() => parseAstenAccountAndRepository(identity, [], undefined), /Nenhum repositório Asten autorizado/);
});

test('Asten não encaminha documentos para ID de envelope inválido',()=>{
  assert.deepEqual(extractAstenEnvelopeIdentity({data:{idEnvelope:345}}),{id:'345'});
  assert.deepEqual(extractAstenEnvelopeIdentity({Envelope:{id:'4321'},hashSHA256:'h'}),{id:'4321',hash:'h'});
  for (const value of [0,-1,'',null,'sem-id','abc123','1; DROP', '0','9'.repeat(25)]) {
    assert.throws(()=>extractAstenEnvelopeIdentity({data:{idEnvelope:value}}),/ID numérico/);
  }
});

test('PDF Asten usa envelopeContent e recusa ZIP ou retorno genérico',()=>{
  const pdf=Buffer.concat([Buffer.from('%PDF-1.4\\n'),Buffer.alloc(130),Buffer.from('%%EOF')]);
  assert.deepEqual(extractAstenSignedPdf({envelopeContent:pdf.toString('base64'),mimeType:'application/pdf'}),pdf);
  assert.throws(()=>extractAstenSignedPdf({envelopeContent:Buffer.from('ZIP').toString('base64'),mimeType:'application/zip'}),/PDF/);
  assert.throws(()=>extractAstenSignedPdf({outraPropriedade:pdf.toString('base64')}),/envelopeContent/);
});
test('PDF Asten só é aceito com signatários e ordens exatamente confirmados', () => {
  const response={listaSignatariosEnvelope:{SignatarioEnvelope:[
    {ordem:1,statusAssinatura:'Assinado',ConfigAssinatura:{emailSignatario:'aluno@example.edu'}},
    {ordem:1,dataAssinatura:'2026-09-07T12:00:00Z',ConfigAssinatura:{emailSignatario:'orientador@example.edu'}}
  ]}};
  const expected=[{email:'aluno@example.edu',order:1},{email:'orientador@example.edu',order:1}];
  assert.doesNotThrow(()=>assertAstenEnvelopeSigners(response,expected));
  assert.throws(()=>assertAstenEnvelopeSigners(response,[...expected,{email:'intruso@example.edu',order:1}]),/divergem/);
  assert.throws(()=>assertAstenEnvelopeSigners({listaSignatariosEnvelope:{SignatarioEnvelope:[{ordem:1,statusAssinatura:'Pendente',ConfigAssinatura:{emailSignatario:'aluno@example.edu'}}]}},[{email:'aluno@example.edu',order:1}]),/ainda não confirma/);
});

test('estado OAuth Google rejeita adulteração e limita o retorno ao portal', () => {
  process.env.GOOGLE_OAUTH_CLIENT_ID='client.apps.googleusercontent.com';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET='secret';
  process.env.GOOGLE_OAUTH_STATE_SECRET='s'.repeat(48);
  process.env.PORTAL_SECRET_ENCRYPTION_KEY='e'.repeat(48);
  process.env.APP_URL='https://portal.example';
  const url=new URL(buildGoogleAuthorizationUrl({email:'master@example.edu',returnTo:'/?google=connected'}));
  const state=url.searchParams.get('state')!;
  assert.equal(decodeGoogleOAuthState(state).email,'master@example.edu');
  const [body,signature]=state.split('.');
  const replacement=body.startsWith('a')?'b':'a';
  assert.throws(()=>decodeGoogleOAuthState(`${replacement}${body.slice(1)}.${signature}`),/adulterado|inválido/i);
  assert.match(url.searchParams.get('scope')||'',/gmail\.send/);
  assert.match(url.searchParams.get('scope')||'',/drive\.file/);
});

test('OAuth Google mantém returnTo restrito ao próprio portal', () => {
  process.env.NODE_ENV='development';
  process.env.GOOGLE_OAUTH_CLIENT_ID='client.apps.googleusercontent.com';
  process.env.GOOGLE_OAUTH_CLIENT_SECRET='secret';
  process.env.GOOGLE_OAUTH_STATE_SECRET='s'.repeat(48);
  process.env.PORTAL_SECRET_ENCRYPTION_KEY='e'.repeat(48);
  process.env.APP_URL='https://portal.example';

  const external=new URL(buildGoogleAuthorizationUrl({email:'master@example.edu',returnTo:'https://attacker.invalid/roubo'}));
  assert.equal(decodeGoogleOAuthState(external.searchParams.get('state')!).returnTo,'/?google=connected');

  const protocolRelative=new URL(buildGoogleAuthorizationUrl({returnTo:'//attacker.invalid/roubo'}));
  assert.equal(decodeGoogleOAuthState(protocolRelative.searchParams.get('state')!).returnTo,'/?google=connected');

  const internal=new URL(buildGoogleAuthorizationUrl({returnTo:'/configuracoes?aba=integracoes'}));
  assert.equal(decodeGoogleOAuthState(internal.searchParams.get('state')!).returnTo,'/configuracoes?aba=integracoes');
});

test('acesso a modelos preexistentes do Drive exige opção administrativa explícita', () => {
  delete process.env.GOOGLE_ALLOW_EXISTING_MODEL_LINKS;
  assert.equal(getGoogleWorkspaceScopes().includes('https://www.googleapis.com/auth/drive.readonly'),false);
  process.env.GOOGLE_ALLOW_EXISTING_MODEL_LINKS='true';
  assert.equal(getGoogleWorkspaceScopes().includes('https://www.googleapis.com/auth/drive.readonly'),true);
  delete process.env.GOOGLE_ALLOW_EXISTING_MODEL_LINKS;
});

test('chave moderna do Supabase nunca é enviada como Bearer', () => {
  process.env.SUPABASE_SECRET_KEY='sb_secret_contract_test';
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  const modern=buildSupabaseAdminHeaders();
  assert.equal(modern.apikey,'sb_secret_contract_test');
  assert.equal(modern.Authorization,undefined);
  delete process.env.SUPABASE_SECRET_KEY;
  process.env.SUPABASE_SERVICE_ROLE_KEY='legacy.jwt.value';
  const legacy=buildSupabaseAdminHeaders();
  assert.equal(legacy.Authorization,'Bearer legacy.jwt.value');
});

test('instalação por curso controla protocolo e domínios sem alterar o código', () => {
  const profile={...DEFAULT_INSTALLATION_PROFILE,protocolPrefix:'MED',studentEmailDomains:['alunos.universidade.br']};
  assert.equal(buildProtocol(profile,9),'MED - 00009');
  assert.equal(emailMatchesDomains('ana@alunos.universidade.br',profile.studentEmailDomains),true);
  assert.equal(emailMatchesDomains('ana@externo.test',profile.studentEmailDomains),false);
});

test('importação CSV aceita ponto e vírgula e acentos, sem coletar matrícula', async () => {
  const file=new File(['\uFEFFnome;email;matrícula\nAna Silva;ANA@ALUNOS.UNIVERSIDADE.BR;20270001\n'],'alunos.csv',{type:'text/csv'});
  const rows=await parseStudentImportFile(file);
  assert.deepEqual(rows,[{row:2,nome:'Ana Silva',email:'ana@alunos.universidade.br'}]);
});

test('contrato Vercel encaminha API ao handler e SPA ao build estático', () => {
  const config=JSON.parse(readFileSync(new URL('../../vercel.json',import.meta.url),'utf8'));
  const packageJson=JSON.parse(readFileSync(new URL('../../package.json',import.meta.url),'utf8'));
  const frontendConfig=readFileSync(new URL('../../rsbuild.config.ts',import.meta.url),'utf8');
  const serverSource=readFileSync(new URL('../../server.ts',import.meta.url),'utf8');
  const genericApiRewrite=config.rewrites.find((rewrite:any)=>rewrite.source==='/api/(.*)');
  const replicationRewrite=config.rewrites.find((rewrite:any)=>rewrite.source==='/api/public/replication-models/:slug/download');
  assert.equal(genericApiRewrite?.destination,'/api/index');
  assert.equal(replicationRewrite?.destination,'/api/replication-model?slug=:slug');
  assert.ok(config.rewrites.indexOf(replicationRewrite)<config.rewrites.indexOf(genericApiRewrite));
  assert.equal(config.rewrites.at(-1).destination,'/index.html');
  assert.equal(config.outputDirectory,'dist/client');
  assert.equal(config.functions['api/index.ts'].maxDuration,300);
  assert.equal(config.functions['api/replication-model.ts'].maxDuration,60);
  assert.deepEqual(config.crons,[{path:'/api/cron/scheduled-publications',schedule:'0 3 * * *'},{path:'/api/cron/storage-cleanup',schedule:'17 3 * * *'},{path:'/api/cron/asten-reconcile',schedule:'23 4 * * *'},{path:'/api/cron/reservation-notices',schedule:'31 4 * * *'}]);
  assert.match(packageJson.scripts.build,/node scripts\/build-server\.mjs/);
  const buildSource=readFileSync(new URL('../../scripts/build-server.mjs',import.meta.url),'utf8');
  assert.match(buildSource,/outfile: 'dist\/server\/server\.cjs'/);
  for(const entry of ['index','runtime-asset','replication-model','public-indicators'])assert.match(config.functions['api/'+entry+'.ts'].includeFiles,/dist\/server\/\*\*/);
  assert.doesNotMatch(packageJson.scripts.build,/--sourcemap/);
  assert.match(frontendConfig,/distPath:\s*\{\s*root:\s*'dist\/client'/);
  assert.match(serverSource,/dotenv\.config\(\{path:'\.env\.local',override:false,quiet:true\}\)/);
  assert.match(serverSource,/path\.join\(process\.cwd\(\), 'dist', 'client'\)/);
});

test('outbox Asten bloqueia recriação após resultado ambíguo', () => {
  const migration=readFileSync(new URL('../../supabase/migrations/202609060001_asten_transactional_outbox_v6.sql',import.meta.url),'utf8');
  assert.match(migration,/portal_asten_dispatch_claims/);
  assert.match(migration,/for update/i);
  assert.match(migration,/CLAIM_EXPIRED_WITHOUT_CONFIRMATION/);
  assert.match(migration,/return jsonb_build_object\('outcome','UNCERTAIN'\)/);
  assert.match(migration,/asten_transactional_outbox', true/);
  assert.match(migration,/force row level security/i);
});


test('Asten bloqueia mutações mas permite consultar envelopes sem habilitar envios', async () => {
  const savedFlag=process.env.ASTEN_INTEGRATION_ENABLED;
  const savedPilot=process.env.ASTEN_PILOT_APPROVED;
  const originalFetch=globalThis.fetch;
  const called:string[]=[];
  try{
    process.env.ASTEN_INTEGRATION_ENABLED='false';
    process.env.ASTEN_PILOT_APPROVED='false';
    globalThis.fetch=async (request)=>{
      const url=String(request);
      called.push(url);
      if(url.endsWith('/getIdentificador')){
        return new Response(JSON.stringify({response:{Usuario:{id:26}}}),{status:200,headers:{'content-type':'application/json'}});
      }
      return new Response(JSON.stringify({response:{status:2}}),{status:200,headers:{'content-type':'application/json'}});
    };
    const token='token-de-teste-exclusivamente-ficticio';
    const identity=await callAsten('getIdentificador',{},token);
    assert.equal(identity.Usuario.id,26);
    await callAsten('getRepositoriosDoUsuario',{idProprietario:26},token);
    await callAsten('getDadosEnvelope',{idEnvelope:11},token);
    await callAsten('getSignatariosPorEnvelope',{idEnvelope:11},token);
    await callAsten('downloadPDFEnvelopeDocs',{idEnvelope:11,incluirDocs:'N'},token);
    for(const service of ['inserirEnvelope','encaminharEnvelopeParaAssinaturas','reenviarLinksDeAssinatura','cancelarEnvelope'] as const){
      await assert.rejects(callAsten(service,{},token),/bloquead/i);
    }
    assert.equal(called.length,5,'As operações proibidas não devem alcançar a rede da Asten');
  }finally{
    globalThis.fetch=originalFetch;
    if(savedFlag===undefined)delete process.env.ASTEN_INTEGRATION_ENABLED;
    else process.env.ASTEN_INTEGRATION_ENABLED=savedFlag;
    if(savedPilot===undefined)delete process.env.ASTEN_PILOT_APPROVED;
    else process.env.ASTEN_PILOT_APPROVED=savedPilot;
  }
});

test('Asten valida envelope e destino nas respostas planas e sob data', () => {
  const expected = { envelopeId: '123', repositoryId: 42, folderId: 11 };
  const destination = { Repositorio: { id: 42 }, Pasta: { id: '11' } };
  const flat = { idEnvelope: 123, statusEnvelope: 3, ...destination };
  const wrapped = { data: { Envelope: { id: '123', status: '3' }, ...destination } };
  for (const response of [flat, wrapped]) {
    assert.doesNotThrow(() => assertAstenEnvelopeDestination(response, expected));
    assert.equal(inferAstenJobStatus(response, 'SENT', '123'), 'SIGNED');
    for (const mismatch of [{ envelopeId: '456' }, { repositoryId: 43 }, { folderId: 12 }]) {
      assert.throws(() => assertAstenEnvelopeDestination(response, { ...expected, ...mismatch }), /pasta esperada/);
    }
  }
  assert.throws(() => assertAstenEnvelopeDestination(destination, expected), /ID numérico/);
  assert.equal(inferAstenJobStatus({ data: { id: 123, status: 2 } }, 'PARTIALLY_SIGNED', '123'), 'PARTIALLY_SIGNED');
  assert.equal(inferAstenJobStatus({ data: { id: 123, status: 2 } }, 'DRIVE_SYNC_PENDING', '123'), 'DRIVE_SYNC_PENDING');
  assert.equal(inferAstenJobStatus({ data: { Envelope: { id: 123, status: 5 } } }, 'SENT', '123'), 'CANCELED');
});

test('reconciliação preserva a versão local com resposta sem identidade ou de outro envelope', () => {
  assert.throws(() => inferAstenJobStatus({ id: '456', status: 3 }, 'SENT', '123'), /outro envelope/);
  assert.throws(() => inferAstenJobStatus({ status: 3 }, 'SENT', '123'), /ID numérico/);
  assert.equal(inferAstenJobStatus({ id: '123', status: 4 }, 'SENT', '123'), 'SENT');
  const completed = { id: '123', status: 4, dataHoraConclusao: '2026-11-06T17:00:00' };
  assert.equal(inferAstenJobStatus(completed, 'SENT', '123'), 'SIGNED');
  assert.equal(inferAstenJobStatus(completed, 'ARCHIVED', '123'), 'ARCHIVED');
});

test('Asten recusa respostas HTTP 200 inválidas ou com erro do provedor', async t => {
  const token = 'token-de-teste-exclusivamente-ficticio';
  const error = { listaAvisos: { aviso: { tipo: 'E', mensagem: 'Operação recusada' } } };
  const payloads = ['<html>Indisponível</html>', '{}', JSON.stringify({ response: error }),
    JSON.stringify({ response: { data: error } }), JSON.stringify({ response: [] })];
  t.mock.method(globalThis, 'fetch', async () => new Response(payloads.shift(), { status: 200 }));
  for (const message of [/resposta válida/, /resposta válida/, /Operação recusada/, /Operação recusada/]) {
    await assert.rejects(callAsten('getDadosEnvelope', { idEnvelope: 123 }, token), message);
  }
  assert.deepEqual(await callAsten('getPastasDoRepositorio', { idRepositorio: 42 }, token), []);
});

test('Asten exige o aviso de sucesso documentado antes de registrar o encaminhamento', async t => {
  const flags = ['ASTEN_INTEGRATION_ENABLED', 'ASTEN_PILOT_APPROVED', 'ASTEN_PRODUCTION_RELEASE_APPROVED'];
  const previous = flags.map(flag => process.env[flag]);
  for (const flag of flags) process.env[flag] = 'true';
  t.after(() => flags.forEach((flag, index) => {
    if (previous[index] === undefined) delete process.env[flag];
    else process.env[flag] = previous[index];
  }));
  const provider = (tipo: string) => ({ response: { data: { listaAvisos: { aviso: { tipo } } } } });
  const payloads = [provider('I'), provider('S')];
  t.mock.method(globalThis, 'fetch', async () => Response.json(payloads.shift()));
  const send = () => callAsten('encaminharEnvelopeParaAssinaturas', { Envelope: { id: 123 } }, 'token-de-teste-exclusivamente-ficticio');
  await assert.rejects(send, /não confirmou o encaminhamento/);
  assert.deepEqual(await send(), provider('S').response);
});

test('assinatura simples usa somente link de e-mail, sem login, identificação adicional ou celular',()=>{
  const prior={profile:process.env.ASTEN_SIGNING_PROFILE,option:process.env.ASTEN_AUTHENTICATION_OPTION,login:process.env.ASTEN_REQUIRE_LOGIN};
  try{
    process.env.ASTEN_SIGNING_PROFILE='EMAIL_LINK';process.env.ASTEN_AUTHENTICATION_OPTION='0';process.env.ASTEN_REQUIRE_LOGIN='false';
    const input={description:'Ata fictícia',fileName:'ata.pdf',mimeType:'application/pdf',contentBase64:Buffer.from('%PDF-1.4\n%%EOF').toString('base64'),repositoryId:42,signers:[{name:'Orientador',email:'orientador@example.edu',order:1}]};
    const payload=buildAstenEnvelopeParams(input);const envelope=payload.Envelope as any;
    assert.equal(envelope.confidencial,'N');assert.equal(payload.encaminharImediatamente,'N');
    const config=envelope.listaSignatariosEnvelope.SignatarioEnvelope[0].ConfigAssinatura;
    assert.equal(config.exigirLogin,'N');assert.equal(config.exigirDadosIdentif,'N');assert.equal(config.opcaoAutenticacao,null);assert.equal('celularSignatario' in config,false);
    assertAstenEnvelopeAuthentication(envelope.listaSignatariosEnvelope,[{email:'orientador@example.edu',order:1}],'EMAIL_LINK');
    delete config.opcaoAutenticacao; // API real omite o campo quando não há autenticação extra.
    assertAstenEnvelopeAuthentication(envelope.listaSignatariosEnvelope,[{email:'orientador@example.edu',order:1}],'EMAIL_LINK');
    config.opcaoAutenticacao='4';assert.throws(()=>assertAstenEnvelopeAuthentication(envelope.listaSignatariosEnvelope,[{email:'orientador@example.edu',order:1}],'EMAIL_LINK'),/autenticação/);
    delete config.opcaoAutenticacao;
    config.exigirLogin='S';assert.throws(()=>assertAstenEnvelopeAuthentication(envelope.listaSignatariosEnvelope,[{email:'orientador@example.edu',order:1}],'EMAIL_LINK'),/autenticação/);
  }finally{
    for(const[key,value]of [['ASTEN_SIGNING_PROFILE',prior.profile],['ASTEN_AUTHENTICATION_OPTION',prior.option],['ASTEN_REQUIRE_LOGIN',prior.login]] as const){if(value===undefined)delete process.env[key];else process.env[key]=value;}
  }
});
