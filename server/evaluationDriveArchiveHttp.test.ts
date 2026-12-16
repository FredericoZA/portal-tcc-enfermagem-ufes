import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { DEMO_MEMBERSHIPS, DEMO_PROCESSES, INITIAL_SETTINGS } from '../src/services/demoSeed';
import { ataModelFingerprint } from '../src/utils/evaluationDraftModel';
import { evaluationPreviewToken } from './security/evaluationPreview';
import { acceptEvaluation } from './workflow/evaluation';
import { captureSignaturePolicySnapshot } from './workflow/signaturePolicy';

test('HTTP: arquiva a prévia privada e reabre após confirmar o cancelamento na Asten', { timeout:45_000 }, async()=>{
  const directory=await mkdtemp(join(tmpdir(),'portal-ata-drive-'));
  const statePath=join(directory,'portal-state.json');
  const cleanupMarker=join(directory,'preview-deleted');
  const retiredMarker=join(directory,'previous-ata-trashed');
  const ids={root:'fixturePortalRoot',processes:'fixtureProcessesFolder',folder:'fixtureProcessFolder',preview:'fixtureAtaPreview',saved:'fixtureAtaReviewed',markdown:'fixtureProcessMarkdown'};
  const fixture=structuredClone(DEMO_PROCESSES[0]);
  fixture.acervo.submittedAt=undefined;
  fixture.driveFolderId=ids.folder;
  fixture.driveDataSync={fileId:ids.markdown,status:'SYNCED',revision:fixture.dataRevision,updatedAt:fixture.updatedAt};
  fixture.defesa={...fixture.defesa,localStatus:'CONFIRMADO',startAt:new Date(Date.now()-3_600_000).toISOString(),invitationSentAt:undefined};
  const model={
    id:'fixture-ata-model',type:'ATA',label:'Ata de defesa',fileName:'Ata.docx',templateContentText:'',
    driveFileId:'fixtureAtaModel',driveFileUrl:'',variables:[],uploadedAt:fixture.updatedAt,
    uploadedBy:'master@portal.local',contentSha256:'a'.repeat(64),
  };
  const settings={...structuredClone(INITIAL_SETTINGS),driveRootFolderId:ids.root,documentModels:{ATA:model}};
  const memberships=DEMO_MEMBERSHIPS.filter(member=>member.processId===fixture.id);
  const actor=fixture.orientador.email.toLowerCase();
  const previousJob={id:'sig-fixture-reopen',processId:fixture.id,documentType:'ATA',documentVersion:1,
    sourceDataRevision:fixture.dataRevision+1,status:'PARTIALLY_SIGNED',provider:'ASTEN',providerEnvelopeId:'5678',
    providerRepositoryId:123,providerFolderId:124,providerDispatchState:'SENT',
    signers:[{id:'fixture-advisor',status:'SIGNED',name:'Orientadora fictícia',email:actor}]};
  await writeFile(statePath,JSON.stringify({settings,processes:[fixture],memberships,signatureJobs:[previousJob]}));
  const pdf=await PDFDocument.create();
  pdf.addPage().drawText('Ata de teste',{x:48,y:720});
  const reviewedPdf=Buffer.from(await pdf.save());
  const port=49300+Math.floor(Math.random()*200),base=`http://127.0.0.1:${port}`;
  const secret=randomBytes(40).toString('hex');
  const child=spawn(process.execPath,['--import','tsx','--input-type=module','-e',`
    import dotenv from 'dotenv';
    import {readFile,writeFile} from 'node:fs/promises';
    dotenv.config=()=>({parsed:{}});
    const ids=${JSON.stringify(ids)},folderMime='application/vnd.google-apps.folder';
    const pdfBytes=Buffer.from(${JSON.stringify(reviewedPdf.toString('base64'))},'base64');
    const fixtureId=${JSON.stringify(fixture.id)};
    let cancelCount=0,readAfterCancelCount=0;
    globalThis.fetch=async(input,init={})=>{
      const url=new URL(String(input)),path=url.pathname;
      if(url.hostname==='plataforma.astenassinatura.com.br'){
        const {params}=JSON.parse(init.body);
        if(params.idEnvelope!=='5678')throw Error('O cancelamento não pertence ao envelope da ata.');
        if(path.endsWith('/getDadosEnvelope')){
          const status=cancelCount&&++readAfterCancelCount>1?5:2;
          return Response.json({Envelope:{id:'5678',status},Repositorio:{id:123},Pasta:{id:124}});
        }
        if(path.endsWith('/cancelarEnvelope')){
          const stored=JSON.parse(await readFile(${JSON.stringify(statePath)},'utf8')).signatureJobs[0];
          if(!stored.ataReopenCancellationRequestedAt||stored.status!=='PARTIALLY_SIGNED'||params.anularAssinaturas!=='N'||++cancelCount!==1)throw Error('A solicitação de cancelamento está incorreta.');
          return Response.json({listaAvisos:{aviso:{tipo:'S'}}});
        }
      }
      if(url.href==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fake-token',expires_in:3600});
      if(url.hostname==='www.googleapis.com'){
        if(path.endsWith('/permissions'))return Response.json({permissions:[]});
        if(path.endsWith('/'+ids.folder))return Response.json({id:ids.folder,name:${JSON.stringify(fixture.protocolo)},mimeType:folderMime,parents:[ids.processes],properties:{portalDriveLayout:'flat-v1'},inheritedPermissionsDisabled:true});
        if(path.endsWith('/'+ids.processes))return Response.json({id:ids.processes,name:'Processos',mimeType:folderMime,parents:[ids.root]});
        if(path.endsWith('/'+ids.preview)){
          if(init.method==='DELETE'){
            const stored=JSON.parse(await readFile(${JSON.stringify(statePath)},'utf8')).processes[0];
            if(stored.avaliacao.reviewedAta?.fileId!==ids.saved)throw Error('A cópia de revisão só pode ser removida depois do registro.');
            await writeFile(${JSON.stringify(cleanupMarker)},ids.preview);
            return new Response(null,{status:204});
          }
          return Response.json({id:ids.preview,mimeType:'application/vnd.google-apps.document',appProperties:{portal:'portal-tcc',lifecycle:'ata-preview',portalProcessId:fixtureId}});
        }
        if(path.endsWith('/'+ids.preview+'/copy')){
          const body=JSON.parse(init.body);
          if(body.parents?.[0]!==ids.folder||body.appProperties?.lifecycle!=='ata-reviewed')throw Error('Destino incorreto para a ata.');
          return Response.json({id:ids.saved});
        }
        if(path.endsWith('/'+ids.saved+'/export'))return new Response(pdfBytes);
        if(path.endsWith('/'+ids.saved)){
          if(init.method==='DELETE')return new Response(null,{status:204});
          if(init.method==='PATCH'){
            const persisted=JSON.parse(await readFile(${JSON.stringify(statePath)},'utf8')).processes[0];
            if(persisted.avaliacao.status!=='PENDENTE'||JSON.parse(init.body).trashed!==true||new Headers(init.headers).get('Content-Type')!=='application/json')throw Error('Limpeza antes da reabertura confirmada.');
            await writeFile(${JSON.stringify(retiredMarker)},ids.saved);
          }
          return Response.json({id:ids.saved,version:'22',mimeType:'application/vnd.google-apps.document',appProperties:{portal:'portal-tcc',lifecycle:'ata-reviewed',portalProcessId:fixtureId,nativeEdited:'true'}});
        }
        if(url.searchParams.get('q')?.includes('portalProcessData')){
          const persisted=JSON.parse(await readFile(${JSON.stringify(statePath)},'utf8')).processes[0];
          if(persisted.avaliacao.reviewedAta?.fileId!==ids.saved)throw Error('A revisão candidata tentou atualizar o arquivo de dados antes do registro.');
          return Response.json({files:[]});
        }
      }
      if(url.hostname==='docs.googleapis.com'&&path.endsWith('/'+ids.preview)){
        return Response.json({documentId:ids.preview,revisionId:'draft'});
      }
      throw Error('Operação externa não prevista no teste: '+path);
    };
    const {saveIntegrationSecret}=await import('./server/integrations/integrationSecrets.ts');
    await saveIntegrationSecret('google_workspace','fake-refresh-token',{email:'fixture@example.invalid'});
    await saveIntegrationSecret('asten','fixture-value-for-provider',{validatedContractVersion:2,repositoryId:123});
    await import('./server.ts');
  `],{cwd:fileURLToPath(new URL('..',import.meta.url)),env:{
    PATH:process.env.PATH,HOME:process.env.HOME,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),
    PORTAL_DATA_DIR:directory,APP_URL:base,PORTAL_PUBLIC_URL:base,PORTAL_PERSISTENCE_PROVIDER:'local_file',
    PORTAL_ALLOW_INSECURE_DEMO_AUTH:'true',PORTAL_ALLOW_LOCAL_SECRET_STORE:'true',PORTAL_SESSION_SECRET:secret,
    PORTAL_SECRET_ENCRYPTION_KEY:randomBytes(32).toString('hex'),GOOGLE_OAUTH_CLIENT_ID:'fake-client',
    GOOGLE_OAUTH_CLIENT_SECRET:'fake-secret',ASTEN_INTEGRATION_ENABLED:'true',ASTEN_PILOT_APPROVED:'true',
  },stdio:'ignore'});
  try{
    const deadline=Date.now()+20_000;
    while(true){
      try{if((await fetch(base+'/api/health')).ok)break;}catch{}
      if(Date.now()>deadline||child.exitCode!==null)throw Error('Servidor de teste não iniciou.');
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    const route=`${base}/api/processes/${fixture.id}/evaluation`;
    const headers={'x-demo-user-email':actor,'content-type':'application/json'};
    const schema=await fetch(route+'/schema',{headers});
    assert.equal(schema.status,200,await schema.clone().text());
    const {studio}=await schema.json();
    const body={answers:{COORIENTADOR_PRESENTE:'Não'},signatureProvider:'GOV_BR',dataConfirmed:true,expectedDataRevision:fixture.dataRevision,
      expectedSchemaRevision:studio.revision,resultadoCode:'APROVADO',parecer:'Avaliação fictícia registrada após a defesa.'};
    const evaluation=acceptEvaluation(fixture,body,settings,actor);
    const binding={
      processId:fixture.id,dataRevision:fixture.dataRevision,schemaRevision:studio.revision,modelFingerprint:ataModelFingerprint(model),
      actor,provider:body.signatureProvider,ataSignerPolicy:'BOARD_AUTHORS_PROTECTED_V2',
      signaturePolicyDigest:captureSignaturePolicySnapshot({...fixture,avaliacao:{...fixture.avaliacao,...evaluation}},'ATA',settings).digest,
      coadvisorPresent:evaluation.coadvisorPresent,result:evaluation.resultadoCode,answers:evaluation.answers,parecer:evaluation.parecer,
      closingWording:evaluation.closingWording,
    };
    const previewToken=evaluationPreviewToken(secret,binding,Date.now()+60_000,{fileId:ids.preview,version:1,verificationCode:'fixture-ata',nativeRevision:'draft'});
    const post=(suffix:string,payload:unknown,as=headers)=>fetch(route+suffix,{method:'POST',headers:as,body:JSON.stringify(payload)});
    const withoutCopy=await post('',{...body,previewToken:evaluationPreviewToken(secret,binding,Date.now()+60_000)});
    assert.equal(withoutCopy.status,409);
    assert.equal((await withoutCopy.json()).code,'ATA_PREVIEW_REQUIRED');
    const forbidden=await post('/preview',{...body,previewToken,docsAction:'open'});
    assert.equal(forbidden.status,409);
    assert.equal((await forbidden.json()).code,'ATA_PROTECTED_FIELDS');
    const response=await post('',{...body,previewToken});
    const registered=await response.json();
    assert.ok(response.status===200||response.status===202,JSON.stringify(registered));
    const saved=JSON.parse(await readFile(statePath,'utf8')).processes[0];
    assert.equal(saved.dataRevision,fixture.dataRevision+1);
    assert.equal(saved.avaliacao.reviewedAta.fileId,ids.saved);
    assert.equal(saved.avaliacao.reviewedAta.driveVersion,'22');
    assert.equal(saved.driveDataSync.fileId,ids.markdown);
    assert.equal(saved.driveDataSync.revision,saved.dataRevision);
    assert.equal(saved.driveDataSync.status,'PENDING');
    assert.equal(saved.etapaAtual,'ASSINATURA');
    const viewUnsigned=()=>fetch(route+'/unsigned-ata.pdf',{headers});
    const pendingPdf=await viewUnsigned();
    assert.equal(pendingPdf.status,200);
    assert.match(pendingPdf.headers.get('content-disposition')||'',/^inline;/);
    assert.deepEqual(Buffer.from(await pendingPdf.arrayBuffer()),reviewedPdf);
    const cleanupDeadline=Date.now()+2_000;
    let deletedPreview: string | undefined;
    while(!deletedPreview&&Date.now()<cleanupDeadline){
      deletedPreview=await readFile(cleanupMarker,'utf8').catch(()=>undefined);
      if(!deletedPreview)await new Promise(resolve=>setTimeout(resolve,25));
    }
    assert.equal(deletedPreview,ids.preview);
    const reopen=()=>fetch(`${base}/api/processes/${fixture.id}/reopen`,{
      method:'POST',headers,body:JSON.stringify({reason:'Corrigir o horário registrado na ata.'}),
    });
    const pending=await reopen();
    assert.equal(pending.status,409);
    assert.equal((await pending.json()).code,'EVALUATION_REOPEN_PENDING');
    assert.equal(JSON.parse(await readFile(statePath,'utf8')).processes[0].avaliacao.status,'CONCLUIDO');
    const reopened=await reopen();
    const current=await reopened.json();
    assert.equal(reopened.status,200,JSON.stringify(current));
    assert.equal(current.avaliacao.status,'PENDENTE');
    assert.equal(current.avaliacao.submittedAt,undefined);
    assert.equal(current.avaliacao.reviewedAta,undefined);
    assert.equal((await viewUnsigned()).status,404);
    assert.equal(current.astenSignatureIntent,undefined);
    const state=JSON.parse(await readFile(statePath,'utf8'));
    assert.equal(state.signatureJobs[0].status,'CANCELED');
    assert.equal(state.signatureJobs[0].signers[0].status,'SIGNED');
    assert.equal(state.evaluationDrafts[fixture.id].answers.PARECER,body.parecer);
    assert.equal((await (await reopen()).json()).dataRevision,current.dataRevision);
    const deadlineRetire=Date.now()+2_000;
    let retired;
    while(!retired&&Date.now()<deadlineRetire){
      retired=await readFile(retiredMarker,'utf8').catch(()=>undefined);
      if(!retired)await new Promise(resolve=>setTimeout(resolve,25));
    }
    assert.equal(retired,ids.saved);
  }finally{
    if(child.exitCode===null&&child.signalCode===null){
      const stopped=new Promise(resolve=>child.once('exit',resolve));
      child.kill('SIGTERM');await stopped;
    }
    await rm(directory,{recursive:true,force:true});
  }
});
