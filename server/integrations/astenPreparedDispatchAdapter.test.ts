import test from 'node:test';
import assert from 'node:assert/strict';
import {claimAstenEnvelopeDispatch,startPreparedAstenEnvelopeDispatch,startAstenForward} from './supabase';

test('prepared dispatch requires the new RPCs, binds one token to the exact job and never falls back or replays ambiguous writes',async()=>{
 const originalFetch=globalThis.fetch;
 const names=['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SUPABASE_SECRET_KEY','PORTAL_PERSISTENCE_PROVIDER'] as const;
 const originalEnv=Object.fromEntries(names.map(name=>[name,process.env[name]]));
 const input={idempotencyKey:'a'.repeat(64),jobId:'fixture-signature',contentSha256:'b'.repeat(64)};
 const calls:Array<{url:string;body:any}>=[];
 let response:()=>Promise<Response>=async()=>Response.json({outcome:'PREPARED'});
 try{
  process.env.SUPABASE_URL='https://prepared-fixture.supabase.co';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-only-key';delete process.env.SUPABASE_SECRET_KEY;process.env.PORTAL_PERSISTENCE_PROVIDER='supabase';
  globalThis.fetch=async(url,options)=>{assert.equal(options?.method,'POST');calls.push({url:String(url),body:JSON.parse(String(options?.body))});return response();};
  const prepared=await claimAstenEnvelopeDispatch(input);
  assert.equal(prepared.outcome,'PREPARED');assert.ok(prepared.claimToken&&prepared.claimToken.length>=20);
  assert.match(calls[0].url,/\/rpc\/portal_prepare_asten_dispatch$/);
  assert.equal(calls[0].body.p_claim_token,prepared.claimToken);
  response=async()=>Response.json({outcome:'STARTED'});
  await startPreparedAstenEnvelopeDispatch({...input,claimToken:prepared.claimToken});
  assert.match(calls[1].url,/\/rpc\/portal_start_prepared_asten_dispatch$/);
  assert.deepEqual(calls[1].body,{p_idempotency_key:input.idempotencyKey,p_job_external_id:input.jobId,p_content_sha256:input.contentSha256,p_claim_token:prepared.claimToken});
  const before=calls.length;await assert.rejects(startPreparedAstenEnvelopeDispatch(input),/token/);assert.equal(calls.length,before);
  for(const status of [403,404,500]){
   response=async()=>Response.json({code:status===404?'PGRST202':'fixture-error'},{status});
   let count=calls.length;await assert.rejects(claimAstenEnvelopeDispatch(input));assert.equal(calls.length,count+1);
   count=calls.length;await assert.rejects(startPreparedAstenEnvelopeDispatch({...input,claimToken:prepared.claimToken}));assert.equal(calls.length,count+1);
  }
  for(const malformed of [{outcome:'CLAIMED'},{outcome:'DISPATCHED'},{outcome:'ALREADY_CREATED'}]){
   response=async()=>Response.json(malformed);await assert.rejects(claimAstenEnvelopeDispatch(input));
  }
  response=async()=>Response.json({outcome:'PREPARED'});await assert.rejects(startPreparedAstenEnvelopeDispatch({...input,claimToken:prepared.claimToken}),/início exclusivo/);
  response=async()=>{throw Object.assign(new Error('response lost'),{name:'TimeoutError'});};
  let count=calls.length;await assert.rejects(claimAstenEnvelopeDispatch(input),/response lost/);assert.equal(calls.length,count+1);
  count=calls.length;await assert.rejects(startPreparedAstenEnvelopeDispatch({...input,claimToken:prepared.claimToken}),/response lost/);assert.equal(calls.length,count+1);
  const job={id:input.jobId,idempotencyKey:input.idempotencyKey,contentSha256:input.contentSha256,providerEnvelopeId:'12345',providerEnvelopeHash:'envelope-hash'} as Parameters<typeof startAstenForward>[0];
  let lost=true;
  response=async()=>{
    if(lost){lost=false;throw new DOMException('ack lost','TimeoutError');}
    return Response.json('STARTED');
  };
  count=calls.length;
  assert.equal(await startAstenForward(job,8),'STARTED');
  assert.equal(calls.length,count+2);
  assert.match(calls[count].url,/\/rpc\/portal_start_asten_forward$/);
  assert.deepEqual(calls[count].body,calls[count+1].body);
  const owner=calls[count].body.p_attempt_id;
  assert.match(owner,/^[a-f0-9-]{36}$/);
  assert.deepEqual(calls[count].body,{p_expected_revision:8,p_job_external_id:input.jobId,p_content_sha256:input.contentSha256,
    p_idempotency_key:input.idempotencyKey,p_attempt_id:owner,p_envelope_id:'12345',p_envelope_hash:'envelope-hash'});
  response=async()=>Response.json('UNCERTAIN');
  assert.equal(await startAstenForward(job,8),'UNCERTAIN');
  assert.notEqual(calls.at(-1)!.body.p_attempt_id,owner);
  for(const code of [403,404,500,503]){
    response=async()=>new Response(null,{status:code});
    count=calls.length;await assert.rejects(startAstenForward(job,8));
    assert.equal(calls.length,count+(code>=500?2:1));
    assert.deepEqual(calls.at(-1)!.body,calls[count].body);
  }
  for(const value of ['STALE','MISMATCH',null,{outcome:'STARTED'}]){
    response=async()=>Response.json(value);count=calls.length;
    await assert.rejects(startAstenForward(job,8));assert.equal(calls.length,count+1);
  }
  await assert.rejects(startAstenForward(job,null),/revisão/);
  assert.ok(calls.every(call=>!call.url.endsWith('/portal_claim_asten_dispatch')),'old one-phase RPC is never a fallback');
 }finally{
  globalThis.fetch=originalFetch;
  for(const name of names){if(originalEnv[name]===undefined)delete process.env[name];else process.env[name]=originalEnv[name];}
 }
});
