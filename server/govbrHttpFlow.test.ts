import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {spawn,type ChildProcess} from 'node:child_process';
import {createHash,createHmac} from 'node:crypto';
import {canReturnGovbrDocument} from './workflow/signaturePolicy';
import {DEMO_PROCESSES,INITIAL_SETTINGS} from '../src/services/demoSeed';
import {pdfWithTestSignature} from '../scripts/fixtures/govbr-test-pdf.mjs';

test('Gov.br HTTP isolado: permissões, PDF pendente, conferência por hash, arquivo exato e auditoria durável', {timeout:90_000},async()=>{
  const directory=await mkdtemp(path.join(tmpdir(),'portal-govbr-test-'));
  const port=41000+Math.floor(Math.random()*1500),base=`http://127.0.0.1:${port}`;
  const fixture=structuredClone(DEMO_PROCESSES.find(item=>item.id==='demo-proc-3')!);
  Object.assign(fixture,{id:'govbr-test',protocolo:'TESTE-GOV-1',dataRevision:1,etapaAtual:'ASSINATURA',status:'AGUARDANDO_ASSINATURA'});
  fixture.avaliacao.status='CONCLUIDO';fixture.acervo={palavrasChave:['um','dois','tres','quatro','cinco'],resumoSintese:'Resumo de teste.',trabalhoCompletoFileUrl:'/private/test.pdf',submittedAt:new Date().toISOString(),publishFullWork:false,publishExpandedAbstract:false};
  const ataFixture={...structuredClone(fixture),id:'govbr-ata',protocolo:'TESTE-GOV-ATA',dataRevision:2,avaliacao:{...fixture.avaliacao,documentRevision:1,coadvisorPresent:true},aluno2:{...fixture.aluno1,nome:'Segundo Autor da Ata',email:'ata-second@example.invalid'},acervo:undefined};
  const examinerEmail=ataFixture.banca.find(member=>member.funcao==='EXAMINER_2')!.email;
  const concurrent={...structuredClone(fixture),id:'govbr-concurrent',protocolo:'TESTE-PARALLEL'};
  const conflicting={...structuredClone(fixture),id:'govbr-conflict',protocolo:'TESTE-GOV-2'};
  conflicting.acervo={...conflicting.acervo,publishFullWork:true,authorizationConfirmedAt:'2026-11-05T12:00:00Z'};
  conflicting.driveFolderId=undefined;
  const publishing={...structuredClone(conflicting),id:'govbr-term',protocolo:'TESTE-GOV-TERMO',aluno2:{...fixture.aluno1,nome:'Segunda Autora de Teste',email:'autora2@example.invalid'}};
  const archivedAta=(processId:string)=>({id:`ata-${processId}`,processId,documentType:'ATA',documentVersion:1,sourceDataRevision:1,status:'ARCHIVED',driveSignedFileId:'fixture-ata',updatedAt:new Date().toISOString(),createdAt:new Date().toISOString(),signers:[]});
  const revisedDelivery={...structuredClone(publishing),id:'govbr-new-delivery',protocolo:'TESTE-NOVA-ENTREGA',dataRevision:2};
  const archivedTerm={...archivedAta(conflicting.id),id:'conflicting-term',documentType:'TERMO'};
  const previousTerm={...archivedTerm,processId:revisedDelivery.id,id:'fixture-previous-term',provider:'GOV_BR'};

  const memberships=[
    {id:'ata-student',processId:ataFixture.id,email:ataFixture.aluno1.email,roles:['STUDENT'],active:true},
    {id:'ata-student2',processId:ataFixture.id,email:ataFixture.aluno2.email,roles:['STUDENT'],active:true},
    {id:'ata-coadvisor',processId:ataFixture.id,email:ataFixture.coorientador!.email,roles:['CO_ADVISOR'],active:true},
    {id:'ata-advisor',processId:ataFixture.id,email:ataFixture.orientador.email,roles:['ADVISOR'],active:true},
    {id:'ata-examiner',processId:ataFixture.id,email:examinerEmail,roles:['EXAMINER'],active:true},
  ];
  await writeFile(path.join(directory,'portal-state.json'),JSON.stringify({settings:{...INITIAL_SETTINGS,featureFlags:INITIAL_SETTINGS.featureFlags?.map(flag=>flag.key==='PUBLIC_AUTHENTICITY'?{...flag,enabled:true}:flag),commissionPresidentName:'Presidente de Teste',documentModels:{ATA:{type:'ATA',driveFileId:'fixture-model-ata'},TERMO:{type:'TERMO',driveFileId:'fixture-model-termo'},DECLARACAO:{type:'DECLARACAO',driveFileId:'fixture-model'}}},processes:[fixture,conflicting,ataFixture,concurrent,publishing,revisedDelivery],memberships,signatureJobs:[archivedAta(publishing.id),archivedAta(revisedDelivery.id),previousTerm,archivedAta(concurrent.id),archivedAta(fixture.id),archivedAta(conflicting.id),archivedTerm,{id:'asten-sent',processId:conflicting.id,documentType:'DECLARACAO',sourceDataRevision:1,provider:'ASTEN',status:'SENT',providerEnvelopeId:'123',documentVersion:1,updatedAt:new Date().toISOString()}]}));
  let child:ChildProcess|undefined;let logs='';
  const start=async()=>{
    child=spawn(process.execPath,['--import','tsx','--import','./scripts/fixtures/asten-readonly-preload.ts','server.ts'],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'development',PORT:String(port),HOST:'127.0.0.1',PORTAL_DATA_DIR:directory,PORTAL_PERSISTENCE_PROVIDER:'local_file',PORTAL_ALLOW_INSECURE_DEMO_AUTH:'true',PORTAL_TEST_DOCUMENT_RENDERER:'true',ASTEN_INTEGRATION_ENABLED:'false',PORTAL_SESSION_SECRET:'govbr-test-session-secret-0123456789',SUPABASE_URL:'',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:'',VERCEL:''},stdio:['ignore','pipe','pipe']});
    child.stdout?.on('data',data=>{logs+=data;});child.stderr?.on('data',data=>{logs+=data;});
    for(let i=0;i<150;i++){
      if(child.exitCode!==null)throw new Error(`Servidor de teste encerrou: ${logs.slice(-1500)}`);
      try{const response=await fetch(`${base}/api/health`);if(response.ok)return;}catch{/* startup */}
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    throw new Error(`Servidor de teste indisponível: ${logs.slice(-1500)}`);
  };
  const stop=async()=>{if(child&&child.exitCode===null){const exited=new Promise(resolve=>child!.once('exit',resolve));child.kill('SIGTERM');await exited;}};
  // Real EMAIL_OTP session still valid after the ten-minute step-up window.
  const sessionHeaders=(email:string)=>{
    if(!email)return {};
    const issuedAt=Math.floor(Date.now()/1000)-3600;
    const payload=Buffer.from(JSON.stringify({sessionId:'govbr_regression_session_123456',uid:`email:${email.toLowerCase()}`,email,emailVerified:true,authTime:issuedAt,issuedAt,expiresAt:issuedAt+10800,isDemo:false,method:'EMAIL_OTP'})).toString('base64url');
    const signature=createHmac('sha256','govbr-test-session-secret-0123456789').update(payload).digest('base64url');
    return {cookie:`portal_tcc_session=${payload}.${signature}`};
  };
  const request=async(url:string,body?:unknown,user='master@portal.local')=>{
    const response=await fetch(`${base}${url}`,{method:body===undefined?'GET':'POST',headers:{'content-type':'application/json',...sessionHeaders(user)},...(body===undefined?{}:{body:JSON.stringify(body)})});
    return {status:response.status,body:await response.json()};
  };
  try{
    await start();
    const revisedDetail=await request(`/api/processes/${revisedDelivery.id}/detail`);
    assert.equal(revisedDetail.status,200);
    const revisedTerm=revisedDetail.body.documents.find((document:{type:string})=>document.type==='TERMO');
    assert.equal(revisedTerm.status,'AGUARDANDO_ASSINATURA');
    assert.equal(revisedTerm.signatureProvider,undefined,'uma assinatura de outra revisão não comprova a atual');

    assert.equal((await request('/api/admin/backup/drill',{})).status,428,'a mesma sessão antiga continua sujeita à confirmação em operações administrativas sensíveis');
    assert.equal((await request('/api/admin/models/DECLARACAO/publish-reviewed',{},'')).status,401);
    assert.equal((await request('/api/admin/models/DECLARACAO/publish-reviewed',{},fixture.aluno1.email)).status,403);
    const preflight='/api/president/declarations/asten-preflight';
    assert.equal((await request(preflight,{processIds:[fixture.id]},'')).status,401);
    assert.equal((await request(preflight,{processIds:[fixture.id]},fixture.aluno1.email)).status,403);
    assert.equal((await request(preflight,{processIds:[]})).status,400);
    const checked=await request(preflight,{processIds:[fixture.id,conflicting.id]});
    assert.equal(checked.status,200);assert.equal(checked.body[0].ready,false);assert.match(checked.body[0].reason,/Envio Asten desativado/);assert.equal(checked.body[0].recipientEmail,INITIAL_SETTINGS.commissionPresidentEmail);assert.equal(checked.body[1].ready,false);
    const parallel=await Promise.all(['ASTEN','GOV_BR'].map(provider=>request('/api/processes/govbr-concurrent/documents/DECLARACAO/sign',{provider})));
    assert.ok(parallel.every(result=>result.body.job),JSON.stringify(parallel));
    assert.deepEqual(parallel.map(result=>result.body.job.provider),['ASTEN','GOV_BR']);
    assert.notEqual(parallel[0].body.job.documentVersion,parallel[1].body.job.documentVersion,'concorrência entre provedores preserva versões e códigos distintos');
    assert.equal(parallel[1].body.job.status,'READY_FOR_REVIEW');
    const prepare='/api/processes/govbr-test/documents/DECLARACAO/sign';
    assert.equal((await request(prepare,{provider:'GOV_BR'},'')).status,401);
    assert.equal((await request(prepare,{provider:'GOV_BR'},fixture.aluno1.email)).status,404);
    const alongside=await request('/api/processes/govbr-conflict/documents/DECLARACAO/sign',{provider:'GOV_BR'});
    assert.equal(alongside.status,200,JSON.stringify(alongside.body));
    assert.equal(alongside.body.job.provider,'GOV_BR');
    const allJobs=await request('/api/signatures/jobs');
    assert.equal(allJobs.body.find((item:any)=>item.id==='asten-sent').status,'SENT','Gov.br não cancela Asten já enviada');
    const prepared=await request(prepare,{provider:'GOV_BR'});assert.equal(prepared.status,200,JSON.stringify(prepared.body));
    const job=prepared.body.job;assert.equal(job.status,'READY_FOR_REVIEW');
    assert.equal((await request(prepare,{provider:'GOV_BR'})).body.job.id,job.id);
    const endpoint=`/api/signatures/jobs/${job.id}/govbr`;
    assert.equal((await request(`${endpoint}/download`,undefined,'')).status,401);
    assert.equal((await request(`${endpoint}/download`,undefined,fixture.aluno1.email)).status,404);
    const originalResponse=await fetch(`${base}${endpoint}/download`,{headers:sessionHeaders('master@portal.local'),redirect:'manual'});
    assert.equal(originalResponse.status,200);
    assert.match(originalResponse.headers.get('content-type')||'',/application\/pdf/);
    assert.match(originalResponse.headers.get('content-disposition')||'',/attachment/);
    assert.equal(originalResponse.headers.get('location'),null,'download entrega bytes no Portal, sem redirecionar ao Drive');
    const original=Buffer.from(await originalResponse.arrayBuffer());
    assert.equal(original.subarray(0,5).toString(),'%PDF-');
    assert.equal(createHash('sha256').update(original).digest('hex'),job.contentSha256);
    assert.equal((await request(`${endpoint}/complete`,{fileName:'original.pdf',contentBase64:original.toString('base64')})).status,409);
    assert.equal((await request(`${endpoint}/complete`,{fileName:'alterado.pdf',contentBase64:(await pdfWithTestSignature(original,{alterContent:true})).toString('base64')})).status,409);
    const returned=await pdfWithTestSignature(original);
    const received=await request(`${endpoint}/complete`,{fileName:'declaracao-assinada-TESTE.pdf',contentBase64:returned.toString('base64')});
    assert.equal(received.status,200,JSON.stringify(received.body));assert.equal(received.body.status,'READY_FOR_REVIEW');assert.equal(received.body.driveSignedFileId,undefined);
    const beforeReview=await request('/api/processes/govbr-test');
    assert.equal(beforeReview.status,200);
    assert.notEqual(beforeReview.body.status,'CONCLUIDO');
    const sha256=received.body.govbrReview.sha256;
    assert.equal((await request(`${endpoint}/approve`,{sha256,itiApproved:true,signerMatches:false,documentMatches:true})).status,409);
    assert.equal((await request(`${endpoint}/approve`,{sha256:'0'.repeat(64),itiApproved:true,signerMatches:true,documentMatches:true})).status,409);
    const confirmation={sha256,itiApproved:true,signerMatches:true,documentMatches:true};
    const approved=await request(`${endpoint}/approve`,confirmation);assert.equal(approved.status,200,JSON.stringify(approved.body));assert.equal(approved.body.status,'ARCHIVED');assert.equal(approved.body.govbrReview.method,'MANUAL_VALIDAR_ITI');assert.equal(approved.body.govbrReview.approvedBy,'master@portal.local');
    const afterArchive=await request('/api/processes/govbr-test');
    assert.equal(afterArchive.status,200);
    assert.equal(afterArchive.body.status,'CONCLUIDO');
    assert.equal(afterArchive.body.etapaAtual,'CONCLUIDO');
    assert.equal(approved.body.signers[0].signedAt,undefined,'conferência manual não inventa horário do certificado');
    const verification=await request(`/api/public/verification/${job.verificationCode}`);
    assert.equal(verification.status,200);assert.equal(verification.body.signatureValidationMethod,'MANUAL_VALIDAR_ITI');assert.equal(verification.body.signedAt,null);
    assert.equal((await request(`${endpoint}/complete`,{fileName:'outra.pdf',contentBase64:returned.toString('base64')})).status,409);
    const independentAsten=await request('/api/processes/govbr-test/documents/DECLARACAO/sign',{provider:'ASTEN'});
    assert.equal(independentAsten.status,409,JSON.stringify(independentAsten.body));
    assert.match(independentAsten.body.error,/já está assinado/);
    const repeatedGovbr=await request('/api/processes/govbr-test/documents/DECLARACAO/sign',{provider:'GOV_BR'});
    assert.equal(repeatedGovbr.status,409);assert.match(repeatedGovbr.body.error,/já está assinado/);
    assert.equal((await request(`${endpoint}/approve`,confirmation)).body.status,'ARCHIVED','Gov.br arquivado permanece preservado');
    const archivedDownload=await fetch(`${base}/api/processes/govbr-test/documents/doc-declaracao/download`,{headers:sessionHeaders('master@portal.local')});
    assert.equal(archivedDownload.status,200);assert.deepEqual(Buffer.from(await archivedDownload.arrayBuffer()),returned);
    const unsignedAta='/api/processes/govbr-ata/evaluation/unsigned-ata.pdf';
    assert.equal((await request(unsignedAta,undefined,'')).status,401);
    assert.equal((await request(unsignedAta,undefined,ataFixture.orientador.email)).status,404);
    const prepareAta='/api/processes/govbr-ata/documents/ATA/sign';
    for(const provider of ['ASTEN','GOV_BR']){
      assert.equal((await request(prepareAta,{provider},examinerEmail)).status,403);
    }
    const ataPrepared=await request(prepareAta,{provider:'GOV_BR'},ataFixture.orientador.email);
    assert.equal(ataPrepared.status,200,JSON.stringify(ataPrepared.body));
    assert.equal(ataPrepared.body.job.sourceDataRevision,1,'a ata usa a revisão do conceito, inclusive após mudanças alheias à ata');
    assert.deepEqual(ataPrepared.body.job.signers.map((s:any)=>s.role),['ADVISOR','EXAMINER','EXAMINER','STUDENT','STUDENT','CO_ADVISOR']);assert.deepEqual(ataPrepared.body.job.signers.map((s:any)=>s.signingOrder),[1,1,1,1,1,1]);assert.equal(ataPrepared.body.job.ataSignerPolicy,'BOARD_AUTHORS_V1');
    const ataEndpoint=`/api/signatures/jobs/${ataPrepared.body.job.id}/govbr`;
    const assertRepositoryBlocked=async()=>{
      const attempt=await request('/api/processes/govbr-ata/files/trabalho-completo',{},ataFixture.aluno1.email);
      assert.equal(attempt.status,409);
      assert.equal(attempt.body.code,'ATA_SIGNATURE_REQUIRED');
      const current=await request('/api/processes/govbr-ata',undefined,ataFixture.aluno1.email);
      assert.equal(current.status,200);
      assert.equal(current.body.etapaAtual,'ASSINATURA');
    };
    await assertRepositoryBlocked();
    const ataOriginal=Buffer.from(await(await fetch(`${base}${ataEndpoint}/download`,{headers:sessionHeaders(ataFixture.orientador.email)})).arrayBuffer());
    assert.equal(ataOriginal.subarray(0,5).toString(),'%PDF-');
    const viewAta=()=>fetch(base+unsignedAta,{headers:sessionHeaders(ataFixture.orientador.email),redirect:'manual'});
    const unsignedPreview=await viewAta();
    assert.equal(unsignedPreview.status,200);
    assert.match(unsignedPreview.headers.get('content-type')||'',/^application\/pdf/);
    assert.match(unsignedPreview.headers.get('content-disposition')||'',/^inline;.*ata-sem-assinatura\.pdf/);
    assert.equal(unsignedPreview.headers.get('cache-control'),'private, no-store');
    assert.equal(unsignedPreview.headers.get('location'),null);
    assert.deepEqual(Buffer.from(await unsignedPreview.arrayBuffer()),ataOriginal);
    for(const email of [examinerEmail,ataFixture.aluno1.email,'foreign@example.invalid']){
      assert.equal((await request(unsignedAta,undefined,email)).status,404);
    }
    const examinerPdf=await fetch(`${base}${ataEndpoint}/download`,{headers:sessionHeaders(examinerEmail)});
    assert.equal(examinerPdf.status,200);assert.deepEqual(Buffer.from(await examinerPdf.arrayBuffer()),ataOriginal);
    for(const email of [ataFixture.aluno1.email,ataFixture.aluno2.email,ataFixture.coorientador!.email])assert.equal((await fetch(`${base}${ataEndpoint}/download`,{headers:sessionHeaders(email)})).status,200);
    assert.equal((await request(`${ataEndpoint}/complete`,{fileName:'ata.pdf',contentBase64:ataOriginal.toString('base64')},examinerEmail)).status,403);
    assert.equal((await request(`${ataEndpoint}/complete`,{fileName:'ata.pdf',contentBase64:ataOriginal.toString('base64')},ataFixture.aluno1.email)).status,403,'o aluno não devolve a ata: o orientador reúne todas as assinaturas');
    for(const signatureCount of [1,2,3,4,5]){
      const incomplete=await pdfWithTestSignature(ataOriginal,{signatureCount});
      const rejected=await request(`${ataEndpoint}/complete`,{fileName:'ata-incompleta.pdf',contentBase64:incomplete.toString('base64')},ataFixture.orientador.email);
      assert.equal(rejected.status,409);assert.match(rejected.body.error,/exige 6 assinaturas/);
    }
    const ataReturned=await pdfWithTestSignature(ataOriginal,{signatureCount:6,earlierRevisionSignatures:true});
    const ataReceived=await request(`${ataEndpoint}/complete`,{fileName:'ata-teste.pdf',contentBase64:ataReturned.toString('base64')},ataFixture.orientador.email);
    assert.equal(ataReceived.status,200,JSON.stringify(ataReceived.body));
    const afterReturnPreview=await viewAta();
    assert.equal(afterReturnPreview.status,200);
    assert.deepEqual(Buffer.from(await afterReturnPreview.arrayBuffer()),ataOriginal,'a devolução ainda não arquivada não substitui a ata sem assinatura');
    await assertRepositoryBlocked();
    assert.equal((await request(`${ataEndpoint}/download?kind=returned`,undefined,examinerEmail)).status,403);
    const ataApproval={sha256:ataReceived.body.govbrReview.sha256,itiApproved:true,signerMatches:true,documentMatches:true};
    assert.equal((await request(`${ataEndpoint}/approve`,ataApproval,ataFixture.orientador.email)).status,403);
    const ataArchived=await request(`${ataEndpoint}/approve`,ataApproval);
    assert.equal(ataArchived.body.status,'ARCHIVED');
    assert.ok(ataArchived.body.driveSignedFileId);
    assert.ok(ataArchived.body.completedAt);
    assert.deepEqual(ataArchived.body.signers.map((signer:{status:string})=>signer.status),['SIGNED','SIGNED','SIGNED','SIGNED','SIGNED','SIGNED']);
    const repository=await request('/api/processes/govbr-ata',undefined,ataFixture.aluno1.email);
    assert.equal(repository.body.etapaAtual,'REPOSITORIO');
    assert.equal((await viewAta()).status,404);
    assert.equal(repository.body.status,'AGUARDANDO_DADOS_FINAIS');
    const duplicateAta=await request('/api/processes/govbr-ata/documents/ATA/sign',{provider:'GOV_BR'},ataFixture.orientador.email);
    assert.equal(duplicateAta.status,409);
    assert.match(duplicateAta.body.error,/já está assinado/);
    const failedPublicationEndpoint=`/api/signatures/jobs/${alongside.body.job.id}/govbr`;
    const publicationOriginal=await fetch(`${base}${failedPublicationEndpoint}/download`,{headers:sessionHeaders('master@portal.local')});
    assert.equal(publicationOriginal.status,200);
    const publicationSigned=await pdfWithTestSignature(Buffer.from(await publicationOriginal.arrayBuffer()));
    const receivedWithPublication=await request(`${failedPublicationEndpoint}/complete`,{fileName:'declaracao-publicacao-teste.pdf',contentBase64:publicationSigned.toString('base64')});
    assert.equal(receivedWithPublication.status,200,JSON.stringify(receivedWithPublication.body));
    const publishedApproval={...confirmation,sha256:receivedWithPublication.body.govbrReview.sha256};
    const archivedWithPublication=await request(`${failedPublicationEndpoint}/approve`,publishedApproval);
    assert.equal(archivedWithPublication.status,200,JSON.stringify(archivedWithPublication.body));
    assert.equal(archivedWithPublication.body.status,'ARCHIVED','uma falha posterior de publicação não retira o PDF arquivado');
    assert.equal(archivedWithPublication.body.postArchivePending,true);
    const archiveId=archivedWithPublication.body.driveSignedFileId;
    await stop();await start();
    assert.equal((await request(`${endpoint}/approve`,confirmation)).body.status,'ARCHIVED');
    const queued=await request('/api/admin/workflow/operations');
    const pendingArchive=queued.body.queue.find((item:{id:string;kind:string})=>item.id===alongside.body.job.id&&item.kind==='POST_SIGNATURE');
    assert.ok(pendingArchive);
    assert.match(pendingArchive.retryPath,/^\/api\/signatures\/jobs\/[^/]+\/reconcile$/);
    const retriedArchive=await request(pendingArchive.retryPath,{});
    assert.equal(retriedArchive.status,200);assert.equal(retriedArchive.body.postArchivePending,true);
    assert.deepEqual((await request('/api/admin/workflow/maintenance',{})).body.archivedWorkflows,{retried:1,pending:1});
    const termPreparation='/api/processes/govbr-term/documents/TERMO/sign';
    const termDeclaration='/api/processes/govbr-term/documents/DECLARACAO/sign';
    const govbr={provider:'GOV_BR'};
    const declarationBeforeTerm=await request(termDeclaration,govbr);
    assert.equal(declarationBeforeTerm.status,409);
    assert.match(declarationBeforeTerm.body.error,/Termo aplicável/);
    const termPrepared=await request(termPreparation,govbr);
    assert.equal(termPrepared.status,200,JSON.stringify(termPrepared.body));
    assert.deepEqual(termPrepared.body.job.signers.map((signer:{role:string;email:string})=>[signer.role,signer.email]),[
      ['STUDENT',publishing.aluno1.email],['STUDENT',publishing.aluno2.email],['ADVISOR',publishing.orientador.email],
    ]);
    const termEndpoint=`/api/signatures/jobs/${termPrepared.body.job.id}/govbr`;
    const termOriginal=await fetch(`${base}${termEndpoint}/download`,{headers:sessionHeaders('master@portal.local')});
    assert.equal(termOriginal.status,200);
    const termSigned=await pdfWithTestSignature(Buffer.from(await termOriginal.arrayBuffer()),{signatureCount:3});
    const termReceived=await request(`${termEndpoint}/complete`,{fileName:'termo-teste.pdf',contentBase64:termSigned.toString('base64')});
    assert.equal(termReceived.status,200,JSON.stringify(termReceived.body));
    assert.equal(termReceived.body.status,'READY_FOR_REVIEW');
    assert.equal((await request(termDeclaration,govbr)).status,409);
    const termApproved=await request(`${termEndpoint}/approve`,{...confirmation,sha256:termReceived.body.govbrReview.sha256});
    assert.equal(termApproved.status,200,JSON.stringify(termApproved.body));
    assert.equal(termApproved.body.status,'ARCHIVED');
    const declarationAfterTerm=await request(termDeclaration,govbr);
    assert.equal(declarationAfterTerm.status,200,JSON.stringify(declarationAfterTerm.body));
    assert.notEqual((await request('/api/processes/govbr-term')).body.status,'CONCLUIDO');
    await stop();
    const state=JSON.parse(await readFile(path.join(directory,'portal-state.json'),'utf8'));
    const persistedArchive=state.signatureJobs.find((item:{id:string})=>item.id===alongside.body.job.id);
    assert.equal(persistedArchive.status,'ARCHIVED');assert.equal(persistedArchive.driveSignedFileId,archiveId);
    assert.equal(persistedArchive.postArchivePending,true);
    const events=state.auditLogs.filter((item:{action:string;processId?:string})=>item.action==='GOVBR_CONFERENCIA_MANUAL_APROVADA'&&item.processId===fixture.id);
    assert.equal(events.length,1);assert.equal(events[0].after.signedSha256,sha256);assert.equal(events[0].after.originalSha256,job.contentSha256);
    state.processes.find((item:{id:string})=>item.id===fixture.id).dataRevision++;
    Object.assign(state.signatureJobs.find((item:{id:string})=>item.id===parallel[0].body.job.id),{status:'ARCHIVED',driveSignedFileId:'archived-asten-fixture'});
    await writeFile(path.join(directory,'portal-state.json'),JSON.stringify(state));await start();
    assert.equal((await request(`${endpoint}/approve`,confirmation)).status,409);
    const competing=await request(`/api/signatures/jobs/${parallel[1].body.job.id}/govbr/download`);
    assert.equal(competing.status,409);
    assert.match(competing.body.error,/já foi arquivada por outra solicitação/);
  }finally{await stop();await rm(directory,{recursive:true,force:true});}
});


test('devolução Gov.br: orientação reúne assinaturas e Presidência devolve declaração',()=>{
  const process=DEMO_PROCESSES.find(item=>item.id==='demo-proc-3')!;
  for(const type of ['ATA','TERMO'] as const){
    assert.equal(canReturnGovbrDocument(process.orientador.email,process,type,INITIAL_SETTINGS),true);
    assert.equal(canReturnGovbrDocument(process.aluno1.email,process,type,INITIAL_SETTINGS),false);
  }
  assert.equal(canReturnGovbrDocument(INITIAL_SETTINGS.commissionPresidentEmail,process,'DECLARACAO',INITIAL_SETTINGS),true);
  assert.equal(canReturnGovbrDocument(process.orientador.email,process,'DECLARACAO',INITIAL_SETTINGS),false);
  assert.equal(canReturnGovbrDocument('master@portal.local',process,'TERMO',INITIAL_SETTINGS,['MASTER_ADMIN']),true);
  assert.equal(canReturnGovbrDocument('',process,'TERMO',INITIAL_SETTINGS,['MASTER_ADMIN']),false);
  assert.equal(canReturnGovbrDocument('president@portal.local',process,'TERMO',INITIAL_SETTINGS,['COMMISSION_PRESIDENT']),false);
});
