import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationDay,publicationDateError,publicationDue,earliestEmbargoRelease} from '../../src/utils/publicationDate';
import {canRelease,releaseScheduledPublications} from './scheduledPublication';
import {publicFileAuthorized} from './publicationAccess';
import {workflowRetryBlocker} from './retryEligibility';
import {beginPublicationChoice,finishPublicationRevocation} from './publicationChoice';

const before=new Date('2028-01-01T02:59:59Z'),midnight=new Date('2028-01-01T03:00:00Z');
function fixture(){
 const p:any={id:'p',status:'CONCLUIDO',dataRevision:2,defesa:{},acervo:{
  submittedAt:'2026-12-01',authorizationConfirmedAt:'2026-12-01',publishFullWork:true,publishExpandedAbstract:false,
  publicationState:'SCHEDULED',publicationNotBefore:'2028-01-01',trabalhoCompletoFileId:'private',trabalhoCompletoSha256:'a'.repeat(64)
 }};
 const jobs:any[]=['ATA','TERMO','DECLARACAO'].map(documentType=>({processId:'p',documentType,status:'ARCHIVED',
  documentVersion:1,driveSignedFileId:'signed',sourceDataRevision:2}));
 let releases=0;
 const ports:Parameters<typeof releaseScheduledPublications>[0]={
  processes:()=>[p],jobs:()=>jobs,now:()=>midnight,
  prepare:async c=>{Object.assign(c.acervo!,{publicationSyncedAt:midnight.toISOString(),publicationState:'PUBLIC',publicFullWorkFileId:'private'});},
  publish:async(c,current)=>{assert.ok(current());assert.equal(c.acervo?.publishExpandedAbstract,false);releases++;},
  commit:async(original,c)=>{original.acervo=c.acervo!;}
 };
 return {p,jobs,ports,releases:()=>releases};
}

test('data civil em Brasília, prazo opcional e datas inválidas',()=>{
 assert.equal(publicationDay(before),'2027-12-31');
 assert.equal(publicationDay(midnight),'2028-01-01');
 assert.equal(publicationDue(undefined,before),true);
 for(const value of ['2028-13-01','2028-02-30','01/01/2028',null,'',0,'2028-01-01T00:00Z']){
  assert.ok(publicationDateError(value,true,midnight));
  assert.equal(publicationDue(value,midnight),false);
 }
 assert.equal(publicationDateError('2028-02-29',true,midnight),undefined);
 assert.equal(earliestEmbargoRelease(midnight),'2028-01-02');
 assert.equal(earliestEmbargoRelease(new Date('2028-01-01T02:59:59Z')),'2028-01-01');
 assert.match(publicationDateError('2028-01-01',true,midnight)!,/data futura/);
 assert.ok(publicationDateError('2027-12-31',true,midnight));
 assert.ok(publicationDateError('2028-01-01',false,midnight));
});

test('liberação só a partir do dia escolhido, sem repetição',async()=>{
 const {p,ports,releases}=fixture();
 assert.equal((await releaseScheduledPublications({...ports,now:()=>before})).released,0);
 assert.equal(releases(),0);
 assert.equal((await releaseScheduledPublications(ports)).released,1);
 assert.equal(p.acervo.publicationState,'PUBLIC');
 assert.equal((await releaseScheduledPublications(ports)).released,0);
 assert.equal(releases(),1);
});

test('conclusão e três documentos atuais arquivados são obrigatórios',()=>{
 const {p,jobs}=fixture();
 for(const missing of jobs)assert.equal(canRelease(p,jobs.filter(j=>j!==missing),midnight),false);
 for(const field of [{authorizationConfirmedAt:undefined},{publicationWithdrawnAt:'now'},{publishFullWork:false},
  {publicationNotBefore:undefined},{publicationChange:{status:'REVOKING_DRIVE'}}]){
  assert.equal(canRelease({...p,acervo:{...p.acervo,...field}},jobs,midnight),false);
 }
 p.status='AGUARDANDO_ASSINATURA';
 assert.equal(canRelease(p,jobs,midnight),false);
 assert.equal(workflowRetryBlocker(p,'PUBLICATION_CLEARED',jobs.slice(0,2)),undefined);
 assert.ok(workflowRetryBlocker(p,'PUBLICATION_CLEARED',jobs.slice(0,1)));
});

test('falha no Drive mantém o agendamento e permite tentar novamente',async()=>{
 const {p,ports}=fixture();
 assert.equal((await releaseScheduledPublications({...ports,publish:async()=>{throw Error('offline');}})).failed,1);
 assert.equal(p.acervo.publicationState,'SCHEDULED');
 assert.equal(p.acervo.publicFullWorkFileId,undefined);
 assert.equal((await releaseScheduledPublications(ports)).released,1);
});
test('retirada durante a preparação impede publicação e alteração durante o envio impede confirmação',async()=>{
 for(const phase of ['prepare','publish']){
  const {p,ports,releases}=fixture();
  const result=await releaseScheduledPublications({...ports,[phase]:async(c:any)=>{
   await ports.prepare(c);p.acervo.publicationWithdrawnAt='now';
  }});
  assert.equal(result.deferred,1);
  assert.equal(releases(),0);
  assert.equal(p.acervo.publicationState,'SCHEDULED');
 }
});
test('data alterada exige novo termo e preserva a declaração anterior',()=>{
 const {p,jobs}=fixture();
 const changed=beginPublicationChoice(p,{publishFullWork:true,publishExpandedAbstract:false,publicationNotBefore:'2029-01-01'},jobs,
  'author@example.invalid','change','2027-12-31T13:00:00Z');
 finishPublicationRevocation(changed,'2027-12-31T13:01:00Z');
 assert.equal(changed.acervo?.publicationNotBefore,'2029-01-01');
 assert.equal(changed.acervo?.declarationDataRevision,2);
 assert.equal(changed.acervo?.publicationChange?.status,'AWAITING_SIGNATURE');
 assert.equal(publicFileAuthorized(changed,jobs,'trabalho-completo'),false);
});
test('prazo futuro impede acesso até se o estado indicar público incorretamente',()=>{
 const {p,jobs}=fixture();
 Object.assign(p.acervo,{publicationState:'PUBLIC',publicationNotBefore:'2099-01-01',publicationSyncedAt:'now',publicFullWorkFileId:'private'});
 assert.equal(publicFileAuthorized(p,jobs,'trabalho-completo'),false);
 delete p.acervo.publicationNotBefore;
 assert.equal(publicFileAuthorized(p,jobs,'trabalho-completo'),true);
});
test('um prazo já encerrado permite reabrir arquivos sem autorizar nova publicação retroativa',()=>{
 const {p,jobs}=fixture();
 const choice={publishFullWork:true,publishExpandedAbstract:false,publicationNotBefore:'2028-01-01'};
 const now='2028-03-02T12:00:00Z';
 const changed=beginPublicationChoice(p,choice,jobs,'author@example.invalid','edit',now,true);
 assert.equal(changed.acervo?.publicationState,'WITHDRAWN');
 changed.acervo!.publicationChange!.status='EDITING';
 assert.throws(()=>beginPublicationChoice(changed,choice,jobs,'author@example.invalid','save',now),/futura/);
});

import {embargoEndLabel} from '../../src/utils/publicationDate';
test('embargo até 31/12/2028 inclusive e liberação em Brasília só com termo e encerramento',()=>{
 const {p,jobs}=fixture();
 p.acervo.publicationNotBefore='2029-01-01';
 assert.equal(embargoEndLabel('2029-01-01'),'31/12/2028');
 assert.equal(embargoEndLabel('2028-03-01'),'29/02/2028');
 const midnight=new Date('2029-01-01T03:00:00Z');
 assert.equal(canRelease(p,jobs,new Date(midnight.getTime()-1)),false);
 assert.equal(canRelease(p,jobs,midnight),true);
 jobs[1].sourceDataRevision=1;
 assert.equal(canRelease(p,jobs,midnight),false);
});

test('resumo independente exige autorização, sincronização, termo vigente e conclusão',()=>{
 const {p,jobs}=fixture();
 Object.assign(p.acervo,{publicationNotBefore:'2099-01-01',publishExpandedAbstract:true,
  resumoExpandidoFileId:'abstract',resumoExpandidoSha256:'a'.repeat(64),publicExpandedAbstractFileId:'abstract',
  publicFullWorkFileId:'private',publicationSyncedAt:'2026-12-16'});
 const summary=()=>publicFileAuthorized(p,jobs,'resumo-expandido');
 assert.equal(summary(),true);
 assert.equal(publicFileAuthorized(p,jobs,'trabalho-completo'),false);
 for(const field of ['publishExpandedAbstract','authorizationConfirmedAt','publicationSyncedAt','publicExpandedAbstractFileId','resumoExpandidoSha256']){
   const old=p.acervo[field]; delete p.acervo[field]; assert.equal(summary(),false,field); p.acervo[field]=old;
 }
 p.status='AGUARDANDO_ASSINATURA';
 assert.equal(summary(),false);
 p.status='CONCLUIDO';
 jobs[1].status='CANCELED';
 assert.equal(summary(),false);
});
