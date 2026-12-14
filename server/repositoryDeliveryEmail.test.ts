import test from 'node:test';
import assert from 'node:assert/strict';
import {withRepositoryDeliveryEmail,repositoryDeliveryReady,repositoryDeliveryEmailKey,REPOSITORY_DELIVERY_EMAIL_ID,REPOSITORY_DELIVERY_READY} from '../src/utils/repositoryDeliveryEmail';
import {executeWorkflowEvent,planWorkflowEvent} from './workflow/runtime';
import {DEMO_PROCESSES} from '../src/services/demoSeed';
import type {IntegrationStudioSettings} from '../src/types/integrationStudio';
import type {SignatureJob} from '../src/types/signatures';
import {deriveSignatureSigners} from './workflow/signaturePolicy';

const processFixture={...structuredClone(DEMO_PROCESSES[0]),etapaAtual:'REPOSITORIO' as const,acervo:undefined};
const job={processId:processFixture.id,documentType:'ATA',status:'ARCHIVED',sourceDataRevision:processFixture.dataRevision,driveSignedFileId:'fixture-pdf',signers:deriveSignatureSigners(processFixture,'ATA',{},'BOARD_ONLY_LEGACY').map(signer=>({...signer,status:'SIGNED' as const}))} as SignatureJob;
const studio=withRepositoryDeliveryEmail({revision:1,emailTemplates:[],workflowStages:[],docTemplates:[],formTemplates:[]} as unknown as IntegrationStudioSettings);
const context=(ready:boolean)=>({process:processFixture,eventCode:'SIGNATURE_COMPLETED',actorEmail:'webhook@asten.local',actorRoles:[],extraVariables:{[REPOSITORY_DELIVERY_READY]:ready}});

test('entrega final só é liberada pela ata arquivada da revisão atual e antes da entrega',()=>{
 assert.equal(repositoryDeliveryReady(processFixture,[job]),true);
 assert.equal(repositoryDeliveryReady(processFixture,[{...job,status:'SIGNED'}]),false);
 assert.equal(repositoryDeliveryReady(processFixture,[{...job,documentType:'TERMO'}]),false);
 assert.equal(repositoryDeliveryReady(processFixture,[{...job,sourceDataRevision:processFixture.dataRevision+1}]),false);
 assert.equal(repositoryDeliveryReady({...processFixture,acervo:{submittedAt:new Date().toISOString()} as any},[job]),false);
 assert.equal(repositoryDeliveryReady({...processFixture,etapaAtual:'ASSINATURA'},[job]),false);
});
test('o aviso exige as três assinaturas da ata atual e mantém a chave após mudanças no repositório',()=>{
 const evaluated={...processFixture,avaliacao:{status:'CONCLUIDO' as const,documentRevision:processFixture.dataRevision}};
 const afterUpload={...evaluated,dataRevision:evaluated.dataRevision+1};
 assert.equal(repositoryDeliveryReady(afterUpload,[job]),true);
 assert.equal(repositoryDeliveryReady(afterUpload,[{...job,signers:job.signers.slice(0,2)}]),false);
 assert.equal(repositoryDeliveryReady(afterUpload,[{...job,driveSignedFileId:undefined}]),false);
 assert.equal(repositoryDeliveryEmailKey(afterUpload,'aluno@example.org'),repositoryDeliveryEmailKey(evaluated,'aluno@example.org'));
});
test('rotina fica configurável sem duplicar estágio, ação ou modelo',()=>{
 assert.deepEqual(withRepositoryDeliveryEmail(studio),studio);
 const personalized={...studio,emailTemplates:studio.emailTemplates.map(e=>({...e,subject:'Assunto personalizado'}))};
 assert.equal(withRepositoryDeliveryEmail(personalized).emailTemplates[0].subject,'Assunto personalizado');
 assert.equal(planWorkflowEvent(studio,context(false)).actions.length,0);
 assert.equal(planWorkflowEvent(studio,context(true)).actions.length,1);
});
test('após ata arquivada, avisa todos os participantes com os passos da entrega',async()=>{
 const before=process.env.PORTAL_PUBLIC_URL;process.env.PORTAL_PUBLIC_URL='https://portal.example/';
 try{
  for(const paired of [false,true]){
   const p={...processFixture,aluno2:paired?{nome:'Segundo autor',email:'segundo@example.org',matricula:'123'}:null};
   const deliveries:any[]=[];
   const run=await executeWorkflowEvent(studio,{...context(true),process:p},{createDocument:async()=>{throw Error('Não deve gerar documento')},createFormTask:async()=>{throw Error('Não deve gerar formulário')},sendEmail:async input=>{deliveries.push(input);return {externalId:'fake-delivery'};}});
   assert.equal(run.status,'COMPLETED',JSON.stringify(run.issues));
   assert.deepEqual(deliveries.flatMap(d=>d.to).sort(),[p.aluno1.email,p.orientador.email,...(p.aluno2?[p.aluno2.email]:[]),...p.banca.filter(person=>person.funcao!=='ORIENTADOR').map(person=>person.email)].map(s=>s.toLowerCase()).sort());
   for(const delivery of deliveries){
    assert.equal(delivery.template.id,REPOSITORY_DELIVERY_EMAIL_ID);
    assert.deepEqual(delivery.template.attachments,[]);
    assert.match(delivery.text,/Concluam os ajustes solicitados/);
    assert.match(delivery.text,/preencham o resumo e as palavras-chave/);assert.match(delivery.text,/quais arquivos autorizam publicar/);assert.doesNotMatch(delivery.text,/E-mail de acesso:|Clique em Entrar/);
    assert.match(delivery.html,/<a href="https:\/\/portal.example\/\?tcc=[^" ]+&amp;secao=acervo"/);
    assert.match(delivery.html,/Acessar entrega no Repositório/);
   }
   const resumed:any[]=[];
   await executeWorkflowEvent(studio,{...context(true),process:p,completedActions:run.actions},{createDocument:async()=>({}),createFormTask:async()=>({}),sendEmail:async input=>{resumed.push(input);return {};}});
   assert.equal(resumed.length,0);
  }
 }finally{if(before===undefined)delete process.env.PORTAL_PUBLIC_URL;else process.env.PORTAL_PUBLIC_URL=before;}
});

test('chave de entrega é estável por processo, revisão e destinatário, sem depender do autor da nova tentativa',()=>{
 assert.equal(repositoryDeliveryEmailKey(processFixture,' ALUNO@EXAMPLE.ORG '),repositoryDeliveryEmailKey(processFixture,'aluno@example.org'));
 assert.notEqual(repositoryDeliveryEmailKey(processFixture,'aluno@example.org'),repositoryDeliveryEmailKey({...processFixture,dataRevision:processFixture.dataRevision+1},'aluno@example.org'));
});
