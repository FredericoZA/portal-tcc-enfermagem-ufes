import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import {ASTEN_STATUS_CHECK_INTERVAL_MS} from './workflow/astenAtaStatus';

function actualFunction(name:string){
 const server=readFileSync('server.ts','utf8');
 const start=server.indexOf(`  async function ${name}(`)>=0?server.indexOf(`  async function ${name}(`):server.indexOf(`  function ${name}(`);
 assert.ok(start>=0,name);
 return server.slice(start,server.indexOf('\n  }\n',start)+5).trim();
}
function compile(name:string,ports:Record<string,unknown>){
 return runInNewContext(ts.transpileModule(`(${actualFunction(name)})`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,ports);
}

test('fallback real só consulta envelope existente e não grava estado idêntico nem despacha e-mail',async()=>{
 const calls:string[]=[],now=Date.now();let writes=0,archives=0;
 const process:any={id:'current',dataRevision:3,avaliacao:{status:'CONCLUIDO'}};
 const job:any={id:'existing-term',processId:process.id,documentType:'TERMO',provider:'ASTEN',providerEnvelopeId:'kept-id',status:'SENT',providerDispatchState:'SENT',sentAt:new Date(now-600000).toISOString(),updatedAt:new Date(now-ASTEN_STATUS_CHECK_INTERVAL_MS).toISOString()};
 const pendingSigner={id:'signer',status:'WAITING'}, confirmedSigner={...pendingSigner,status:'SIGNED'};
 job.signers=[pendingSigner];
 let verified='SENT', signers=job.signers;
 const check=compile('checkCurrentAstenEnvelope',{
  Date,astenStatusChecks:new Map(),ASTEN_STATUS_CHECK_INTERVAL_MS,confirmAstenDispatchFromRead:compile('confirmAstenDispatchFromRead',{Date}),
  currentAstenCheckDue:()=>true,
  getPersistentAstenConnection:async()=>({token:'test-only'}),
  readAstenSignatureState:async(current:any)=>{calls.push(current.providerEnvelopeId);return {status:verified,signers};},
  persistPortalStateDurably:async()=>{writes++;},archiveSignatureJobAutomatically:async()=>{archives++;},
 });
 assert.equal(await check(process,job),true);assert.deepEqual(calls,['kept-id']);assert.equal(writes,0);assert.equal(archives,0);
 job.status='PARTIALLY_SIGNED';verified='PARTIALLY_SIGNED';signers=[confirmedSigner];
 assert.equal(await check(process,job),true);assert.deepEqual(job.signers,[confirmedSigner]);assert.equal(writes,1);assert.equal(archives,0);
 verified='SIGNED';assert.equal(await check(process,job),true);assert.equal(job.status,'SIGNED');assert.equal(job.providerDispatchState,'SENT');assert.equal(writes,2);assert.equal(archives,1);
 calls.length=0;assert.equal(await check(process,job),true);assert.equal(calls.length,0,'assinatura já confirmada só retoma arquivo');assert.equal(writes,3);assert.equal(archives,2);
});

test('agendador real limita consulta a uma em andamento e respeita escopo de declaração da Presidência',async()=>{
 const process:any={id:'current'};
 const ata:any={id:'ata',documentType:'ATA'},term:any={id:'term',documentType:'TERMO'},declaration:any={id:'decl',documentType:'DECLARACAO'};
 const checked:string[]=[],scheduled=new Set();let releases=0;
 const schedule=compile('scheduleCurrentAstenCheck',{
  signatureJobsStore:[ata,term,declaration],processesStore:[process],scheduledAstenChecks:scheduled,
  currentAstenCheckDue:()=>true,acquireRuntimeRequest:async()=>()=>{releases++;},
  remotePersistenceQueue:Promise.resolve(),settlePreviousRuntimeWrites:(q:Promise<void>)=>q,
  getSupabaseRuntimeStatus:()=>({durablePersistenceReady:false}),
  checkCurrentAstenEnvelope:async(_process:any,job:any)=>{checked.push(job.id);},
  process:{env:{}},console,
 });
 for(let i=0;i<8;i++)schedule(process,['DECLARACAO']);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(checked,['decl']);assert.equal(releases,1);assert.equal(scheduled.size,0);
});

test('retorno autenticado repara o aviso e a reserva da mesma revisão sem reenviar',async()=>{
 const confirmations:any[]=[];
 const repair=compile('confirmAstenDispatchFromRead',{Date,getSupabaseRuntimeStatus:()=>({durablePersistenceReady:true}),
  readAstenDispatchCheckpoint:async()=>({state:'ENVELOPE_CREATED',provider_envelope_id:'111',provider_envelope_hash:'abc'}),
  updateAstenEnvelopeDispatch:async(input:any)=>{confirmations.push(input);}});
 const job:any={documentType:'TERMO',sourceDataRevision:2,providerEnvelopeId:'111',providerEnvelopeHash:'abc',
   providerCreationState:'CONFIRMED',providerDispatchState:'SENDING',lastError:'PERSIST_SEND',idempotencyKey:'fixture'};
 const record:any={astenSignatureIntent:{documentType:'TERMO',revision:2}};
 assert.equal(await repair(job,record,'PROVIDER_ERROR'),false);
 assert.equal(await repair(job,record,'SENT'),true);
 assert.equal(job.lastError,undefined);assert.equal(job.providerDispatchState,'SENT');
 assert.equal(record.astenSignatureIntent,undefined);assert.equal(confirmations.length,1);
 assert.equal(confirmations[0].providerEnvelopeId,'111');
 record.astenSignatureIntent={documentType:'DECLARACAO',revision:2};
 assert.equal(await repair(job,record,'SENT'),false);
 assert.ok(record.astenSignatureIntent);assert.equal(confirmations.length,1);
});
