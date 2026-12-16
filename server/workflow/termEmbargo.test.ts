import test from 'node:test';
import assert from 'node:assert/strict';
import {pendingTermForEmbargo} from './termEmbargo';
import {reconcileDeletedAstenEnvelope,type DeletionEnvelope} from './astenDeletion';

test('substituição só para termo pendente exclusivo e revisão exata',()=>{
 const p:any={id:'p',status:'AGUARDANDO_ASSINATURA',dataRevision:7,avaliacao:{status:'CONCLUIDO',documentRevision:3},acervo:{
  submittedAt:'x',authorizationConfirmedAt:'x',publishFullWork:true,trabalhoCompletoFileId:'pdf'}};
 const ata:any={processId:'p',status:'ARCHIVED',driveSignedFileId:'ata',sourceDataRevision:3,documentType:'ATA',signers:['ADVISOR','EXAMINER','EXAMINER'].map((role,email)=>({role,email:String(email),status:'SIGNED'}))};
 const term:any={id:'t',processId:'p',status:'PARTIALLY_SIGNED',sourceDataRevision:7,documentType:'TERMO',provider:'ASTEN',
  providerEnvelopeId:'12',providerEnvelopeHash:'hash',providerRepositoryId:1,providerFolderId:2};
 const request={revision:7,release:'2029-01-01',jobId:'t'};
 const check=(jobs=[ata,term],changes={})=>pendingTermForEmbargo(p,jobs,{...request,...changes},new Date('2026-12-16T12:00:00Z'));
 assert.equal(check()?.old,term);
 for(const changes of [{jobId:'other'},{revision:6},{release:'2026-12-16'},{release:'2027-02-29'}])assert.equal(check(undefined,changes),undefined);
 assert.equal(check([ata,term,{...term,processId:'other'}]),undefined);
 assert.equal(check([ata,{...term,status:'SIGNED'}]),undefined);
 p.acervo.publicationNotBefore='2030-01-01';
 assert.equal(check(),undefined);
});
test('nunca excluir termo já concluído ou arquivado na Asten. Cancelar e expurgar uma única vez',async()=>{
 for(const initial of [2,3,4,5,6]){
  let status=initial;
  const calls:string[]=[];
  const env:DeletionEnvelope={id:'12',folderId:2,repositoryId:1,hash:'abc',state:'PENDING',pendingTermOnly:true,purgeRequired:true};
  const ports={repositoryId:1,read:async()=>({Envelope:{id:12,status,hashSHA256:'abc'},Repositorio:{id:1},Pasta:{id:2}}),
    readSigners:async()=>[],persist:async()=>{},cancel:async()=>{calls.push('cancel');status=5;},
    purge:async()=>{calls.push('purge');return {listaAvisos:{aviso:{tipo:'S'}}};}};
  await reconcileDeletedAstenEnvelope(env,ports);
  await reconcileDeletedAstenEnvelope(env,ports);
  assert.deepEqual(calls,initial===2?['cancel','purge']:[]);
 }
});
