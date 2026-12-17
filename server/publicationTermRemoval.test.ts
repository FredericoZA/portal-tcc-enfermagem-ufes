import test from 'node:test';
import assert from 'node:assert/strict';
import {publicationDeclined} from '../src/utils/finalDeliveryPresentation';
import {destroyPreviousPublicationTerms} from './publicationTermRemoval';
import {beginPublicationChoice,finishPublicationRevocation} from './workflow/publicationChoice';
const fixture=()=>({id:'process-one',dataRevision:1,status:'CONCLUIDO',acervo:{submittedAt:'2026-11-16',publishFullWork:true,trabalhoCompletoFileId:'academic-original',publicationAuthorizationFileIds:['legacy-term']},avaliacao:{},aluno1:{},orientador:{}} as any);
const term=()=>({id:'old-term',processId:'process-one',documentType:'TERMO',status:'ARCHIVED',driveSignedFileId:'signed-term',driveUnsignedFileId:'unsigned-term'} as any);
function prepare(){const jobs=[term()];return {jobs,p:beginPublicationChoice(fixture(),{publishFullWork:false,publishExpandedAbstract:false},jobs,'author@example.invalid','request','2026-11-16')};}
test('restriction destroys only old authorization PDFs and cancels the obsolete signature job',async()=>{
 const {p,jobs}=prepare();let removed:string[]=[];
 await destroyPreviousPublicationTerms(p,jobs,async ids=>{removed=ids;});
 assert.deepEqual(removed.sort(),['legacy-term','signed-term','unsigned-term']);
 assert.equal(jobs[0].status,'CANCELED');assert.equal(jobs[0].driveSignedFileId,undefined);
 assert.equal(p.acervo.trabalhoCompletoFileId,'academic-original');
 assert.deepEqual(p.acervo.publicationAuthorizationFileIds,[]);
});
test('failed deletion retains references so a later retry can complete',async()=>{
 const {p,jobs}=prepare();
 await assert.rejects(destroyPreviousPublicationTerms(p,jobs,async()=>{throw Error('Drive unavailable');}));
 assert.equal(jobs[0].status,'ARCHIVED');assert.equal(jobs[0].driveSignedFileId,'signed-term');
 await destroyPreviousPublicationTerms(p,jobs,async()=>{});
 assert.equal(jobs[0].status,'CANCELED');
});
test('a document belonging to another job or an academic PDF is never deleted',async()=>{
 const {p,jobs}=prepare();jobs.push({id:'ata',processId:'process-one',documentType:'ATA',driveSignedFileId:'signed-term'} as any);
 await assert.rejects(destroyPreviousPublicationTerms(p,jobs,async()=>assert.fail('must not delete')),/conflitantes/);
 const other=prepare();other.p.acervo.publicationChange.previousTermFileIds.push('academic-original');
 await assert.rejects(destroyPreviousPublicationTerms(other.p,other.jobs,async()=>assert.fail('must not delete')),/conflitantes/);
});

test('a second restriction omits terms whose deletion already completed',async()=>{
 const initial=fixture();initial.acervo.publishFullWork=false;
 const jobs=[term()];
 const pending=beginPublicationChoice(initial,{publishFullWork:true,publishExpandedAbstract:false},jobs,'author@example.invalid','renew','2026-11-16');
 await destroyPreviousPublicationTerms(pending,jobs,async()=>{});
 finishPublicationRevocation(pending,'2026-11-16');
 const restricted=beginPublicationChoice(pending,{publishFullWork:false,publishExpandedAbstract:false},jobs,'author@example.invalid','veto','2026-11-17');
 assert.deepEqual(restricted.acervo.publicationChange.previousTermFileIds,[]);
 await destroyPreviousPublicationTerms(restricted,jobs,async ids=>assert.deepEqual(ids,[]));
 finishPublicationRevocation(restricted,'2026-11-17');
 assert.equal(restricted.acervo.publicationChange.status,'COMPLETED');
});
test('another restriction retains every pending public-copy revocation',()=>{
 const initial=fixture();initial.acervo.publicFullWorkFileId='retired-public-copy';
 const pending=beginPublicationChoice(initial,{publishFullWork:true,publishExpandedAbstract:false},[],'author@example.invalid','edit','2026-11-16',true);
 assert.equal(pending.acervo.publicFullWorkFileId,undefined);
 const restricted=beginPublicationChoice(pending,{publishFullWork:false,publishExpandedAbstract:false},[],'author@example.invalid','veto','2026-11-17');
 assert.ok(restricted.acervo.publicationChange.revokeFileIds.includes('retired-public-copy'));
});

function astenFixture(initialStatus=3) {
  const {p,jobs}=prepare();
  const job=jobs[0];
  Object.assign(job,{provider:'ASTEN',providerEnvelopeId:'123',providerRepositoryId:42,providerFolderId:11,providerEnvelopeHash:'hash'});
  let status=initialStatus;
  const events:string[]=[];
  const provider={
    repositoryId:42,
    read:async(id:string)=>({Envelope:{id,status,hashSHA256:'hash'},Repositorio:{id:42},Pasta:{id:11}}),
    readSigners:async()=>[],
    cancel:async(id:string)=>{events.push('cancel '+id);status=5;},
    purge:async(id:string)=>{events.push('purge '+id);return {listaAvisos:{aviso:{tipo:'S'}}};},
  };
  const ports={connect:async()=>provider,assertCurrent:()=>{},persist:async()=>{events.push('persist');}};
  const run=()=>destroyPreviousPublicationTerms(p,jobs,async()=>{events.push('drive');},ports);
  return {p,jobs,job,events,provider,run,ports};
}

test('retira o termo assinado ou pendente na Asten antes de destruir PDFs no Drive',async()=>{
  for(const status of [1,2,3,4,5,6]){
    const h=astenFixture(status);
    await h.run();
    assert.deepEqual(h.events,[...(status===2?['persist','cancel 123']:[]),'persist','purge 123','persist','drive']);
    assert.ok(h.job.publicationTermRemoval.purgedAt);
    assert.equal(h.job.status,'CANCELED');
    assert.equal(h.p.acervo.trabalhoCompletoFileId,'academic-original');
    finishPublicationRevocation(h.p,'2026-12-17');
    assert.equal(publicationDeclined(h.p),true);
    assert.equal(h.p.acervo.publicationChange.status,'COMPLETED');
  }
});
test('uma exclusão incerta não autoriza outra exclusão nem a reemissão',async()=>{
  const h=astenFixture();
  h.provider.purge=async()=>{h.events.push('timeout');throw Error('timeout');};
  await assert.rejects(h.run);
  await assert.rejects(h.run);
  assert.deepEqual(h.events,['persist','timeout']);
  assert.equal(h.p.acervo.publicationChange.status,'REVOKING_DRIVE');
  assert.equal(h.job.driveSignedFileId,'signed-term');
  assert.equal(h.job.publicationTermRemoval.purgedAt,undefined);
});
test('falha no Drive após expurgo confirmado retoma somente a remoção dos PDFs',async()=>{
  const h=astenFixture();
  await assert.rejects(destroyPreviousPublicationTerms(h.p,h.jobs,async()=>{throw Error('drive');},h.ports));
  await h.run();
  assert.deepEqual(h.events,['persist','purge 123','persist','drive']);
});
test('referências conflitantes, ausentes ou divergentes impedem expurgo e remoção',async()=>{
  for(const mismatch of ['id','pasta','hash','repositório','outro processo','outro documento','revisão']){
    const h=astenFixture(2);
    if(mismatch==='id')delete h.job.providerEnvelopeId;
    if(mismatch==='pasta')h.job.providerFolderId=12;
    if(mismatch==='hash')h.job.providerEnvelopeHash='other';
    if(mismatch==='repositório')h.job.providerRepositoryId=43;
    if(mismatch==='outro processo')h.jobs.push({...h.job,id:'other',processId:'other',driveSignedFileId:undefined,driveUnsignedFileId:undefined});
    if(mismatch==='outro documento')h.jobs.push({...h.job,id:'other',documentType:'ATA',driveSignedFileId:undefined,driveUnsignedFileId:undefined});
    if(mismatch==='revisão')h.p.dataRevision++;
    await assert.rejects(h.run);
    assert.deepEqual(h.events,[]);
  }
});
test('ignora envelopes já expurgados na reemissão excepcional e trata apenas o PDF de Gov.br',async()=>{
  for(const patch of [{embargoReplacement:{purgedAt:'2026-12-16'}},{provider:'GOV_BR',providerEnvelopeId:undefined}]){
    const h=astenFixture();
    Object.assign(h.job,patch);
    await h.run();
    assert.deepEqual(h.events,['drive']);
  }
});

test('a devolução do termo Gov.br também é removida sem tocar na devolução da ata',async()=>{
  const jobs=[{...term(),provider:'GOV_BR',govbrReview:{fileId:'termo-devolvido'}},
    {id:'ata',processId:'process-one',documentType:'ATA',govbrReview:{fileId:'ata-devolvida'}}];
  const p=beginPublicationChoice(fixture(),{publishFullWork:false,publishExpandedAbstract:false},jobs,'author@example.invalid','request','2026-12-17');
  await destroyPreviousPublicationTerms(p,jobs,async ids=>{
    assert.ok(ids.includes('termo-devolvido'));
    assert.ok(!ids.includes('ata-devolvida'));
  });
  assert.equal(jobs[0].govbrReview,undefined);
  assert.equal(jobs[1].govbrReview.fileId,'ata-devolvida');
});
