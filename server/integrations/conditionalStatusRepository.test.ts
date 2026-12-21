import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import test,{type TestContext} from 'node:test';
import {PGlite} from '@electric-sql/pglite';
import {currentPortalRuntimeRevision,loadPortalRepositorySnapshot,portalRuntimeSnapshotRevision,readCachedPortalRuntimeState,refreshPortalSignatureState} from './supabase';

const migration='supabase/migrations/20261117030854_conditional_signature_and_repository_reads.sql';
const signatureRpc='/rest/v1/rpc/portal_read_signature_projection_v1';
const repositoryRpc='/rest/v1/rpc/portal_read_repository_projection_v1';
const keys=['settings','processes','memberships','authorizedStudents','removedAccessProcessKeys','revokedSessionIds','signatureJobs'];
const size=(value:unknown)=>Buffer.byteLength(JSON.stringify(value));
const fingerprint=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function configure(t:TestContext,origin:string){
 for(const[key,value]of Object.entries({SUPABASE_URL:origin,SUPABASE_SECRET_KEY:'local-fixture',PORTAL_PERSISTENCE_PROVIDER:'supabase',PORTAL_RUNTIME_CONDITIONAL_READS:'true'})){
  const previous=process.env[key];process.env[key]=value;t.after(()=>{if(previous===undefined)delete process.env[key];else process.env[key]=previous;});
 }
}
const fixture=()=>({settings:{masterEmail:'master@example.invalid',sessionValidAfter:0},processes:[{id:'one',titulo:'Fixture',privateAnswers:'preserved'}],memberships:[{processId:'one',email:'author@example.invalid',active:true,roles:['STUDENT']}],authorizedStudents:[{email:'author@example.invalid',active:true}],removedAccessProcessKeys:[] as string[],revokedSessionIds:[] as string[],signatureJobs:[{id:'job',processId:'one',status:'SENT'}],
 emailDeliveries:[{id:'email',html:'e'.repeat(100_000)}],workflowRuns:[{id:'workflow',data:'w'.repeat(30_000)}],studioVersions:[{snapshot:'s'.repeat(30_000)}],auditLogs:[{id:'audit',evidence:'a'.repeat(100_000)}],legacyAcademicRecords:[{id:'legacy',provenance:{privateSource:'l'.repeat(100_000)}}]});
const project=(state:ReturnType<typeof fixture>)=>Object.fromEntries(keys.map(key=>[key,state[key as keyof typeof state]]));

test('SQL signature/catalog projections retain current ACL and consent, omit unchanged payloads and deny public roles',async()=>{
 const db=new PGlite();try{
  await db.exec('create role anon;create role authenticated;create role service_role bypassrls;create table public.portal_runtime_state(id text primary key,revision bigint,payload jsonb);alter table public.portal_runtime_state enable row level security;alter table public.portal_runtime_state force row level security;revoke all on public.portal_runtime_state from public,anon,authenticated;grant select on public.portal_runtime_state to service_role;');
  const original=fixture();await db.query("insert into public.portal_runtime_state values('global',7,$1)",[JSON.stringify(original)]);
  await db.exec(await readFile('supabase/migrations/20261117023313_repository_body_row_link_projection.sql','utf8'));
  await db.exec(await readFile(migration,'utf8'));
  const read=(kind:'signature'|'repository',hash:string|null=null)=>db.query<any>(`select * from public.portal_read_${kind}_projection_v1($1)`,[hash]);
  const first=(await read('signature')).rows[0],catalog=(await read('repository')).rows[0];
  assert.deepEqual(first.payload,project(original));assert.ok(size(first)<size(original)/100);
  assert.doesNotMatch(JSON.stringify(catalog.payload),/privateSource|privateAnswers|master@example/);
  await db.exec("update public.portal_runtime_state set revision=8,payload=jsonb_set(payload,'{emailDeliveries,0,html}','\"changed email\"'::jsonb)");
  assert.deepEqual((await read('signature',first.fingerprint)).rows[0],{...first,revision:8,payload:null});
  assert.deepEqual((await read('repository',catalog.fingerprint)).rows[0],{...catalog,revision:8,payload:null});
  await db.exec("update public.portal_runtime_state set revision=9,payload=jsonb_set(payload,'{authorizedStudents,0,active}','false'::jsonb)");
  const revoked=(await read('signature',first.fingerprint)).rows[0];assert.equal(revoked.payload.authorizedStudents[0].active,false);assert.notEqual(revoked.fingerprint,first.fingerprint);
  await db.exec("update public.portal_runtime_state set revision=10,payload=jsonb_set(payload,'{revokedSessionIds}','[\"session\"]'::jsonb)");
  assert.deepEqual((await read('signature',revoked.fingerprint)).rows[0].payload.revokedSessionIds,['session']);
  await db.exec("update public.portal_runtime_state set revision=11,payload=jsonb_set(payload,'{signatureJobs,0,status}','\"SIGNED\"'::jsonb)");
  assert.equal((await read('signature',first.fingerprint)).rows[0].payload.signatureJobs[0].status,'SIGNED');
  await db.exec("update public.portal_runtime_state set revision=12,payload=jsonb_set(payload,'{legacyAcademicRecords,0,provenance,publicationWithdrawal}','{\"withdrawnAt\":\"2026-11-17\"}'::jsonb)");
  const withdrawn=(await read('repository',catalog.fingerprint)).rows[0];assert.notEqual(withdrawn.payload,null);assert.equal(withdrawn.payload.legacyAcademicRecords[0].provenance.publicationWithdrawal.withdrawnAt,'2026-11-17');
  const canonical=(await db.query<any>('select * from public.portal_runtime_state')).rows[0];assert.equal(canonical.revision,12);assert.deepEqual(canonical.payload.auditLogs,original.auditLogs);
  for(const kind of ['signature','repository']as const){
   await assert.rejects(read(kind,'bad'),/Invalid .* fingerprint/);
   for(const role of ['anon','authenticated']){await db.exec('set role '+role);await assert.rejects(read(kind),/permission denied/);await db.exec('reset role');}
   await db.exec('set role service_role');assert.equal((await read(kind)).rows[0].revision,12);await db.exec('reset role');
   assert.equal((await db.query<any>("select prosecdef from pg_proc where oid=$1::regprocedure",[`public.portal_read_${kind}_projection_v1(text)`])).rows[0].prosecdef,false);
  }
 }finally{await db.close();}
});

test('signature reader reuses only verified content; email churn is small, revocation changes content, no partial CAS baseline',async t=>{
 configure(t,'https://signature-projection.invalid');let revision=7;const state=fixture(),calls:Array<{path:string;bytes:number}>=[];
 t.mock.method(globalThis,'fetch',async(url:any,init?:RequestInit)=>{
  const path=new URL(url).pathname;let body:unknown;
  if(path===signatureRpc){const sent=JSON.parse(String(init?.body));const payload=project(state),hash=fingerprint(payload);body=[{revision,fingerprint:hash,payload:sent.known_fingerprint===hash?null:payload}];}
  else{assert.equal(new URL(url).searchParams.get('select'),'revision');body=[{revision}];}
  calls.push({path,bytes:size(body)});return Response.json(body);
 });
 const first=await refreshPortalSignatureState<any>();assert.equal(portalRuntimeSnapshotRevision(first),7);first.processes[0].id='uncommitted';
 assert.equal((await refreshPortalSignatureState<any>()).processes[0].id,'one');assert.equal(calls.at(-1)?.bytes,16);
 state.emailDeliveries[0].html='changed';revision++;
 assert.equal((await refreshPortalSignatureState<any>()).signatureJobs[0].status,'SENT');assert.ok(calls.at(-1)!.bytes<160);
 state.authorizedStudents[0].active=false;state.removedAccessProcessKeys.push('author@example.invalid|one');revision++;
 const revoked=await refreshPortalSignatureState<any>();assert.equal(revoked.authorizedStudents[0].active,false);assert.deepEqual(revoked.removedAccessProcessKeys,state.removedAccessProcessKeys);
 state.signatureJobs[0].status='SIGNED';revision++;
 assert.equal((await refreshPortalSignatureState<any>()).signatureJobs[0].status,'SIGNED');
 assert.equal(currentPortalRuntimeRevision(),null);assert.equal(readCachedPortalRuntimeState(revision),null);
 t.diagnostic(JSON.stringify({fixture:true,signatureResponseBytes:calls[0].bytes,emailOnlyResponseBytes:calls[3].bytes}));
});

test('catalog reader returns current revision with matching content and refreshes withdrawal; result cannot mutate cache',async t=>{
 configure(t,'https://repository-projection.invalid');let revision=7,denied=false,invalid=false;
 const payload={processes:[{id:'one',titulo:'Fixture'}],legacyAcademicRecords:[{id:'legacy',provenance:{originalConsent:['Sim'],publicationWithdrawal:null as unknown}}]},calls:number[]=[];
 t.mock.method(globalThis,'fetch',async(url:any,init?:RequestInit)=>{
  assert.equal(new URL(url).pathname,repositoryRpc);
  if(denied)return Response.json({code:'42501'},{status:403});
  const sent=JSON.parse(String(init?.body)),hash=fingerprint(payload),body=[{revision,fingerprint:invalid?'b'.repeat(64):hash,payload:invalid||sent.known_fingerprint===hash?null:payload}];calls.push(size(body));return Response.json(body);
 });
 const first=await loadPortalRepositorySnapshot();first.processes[0].titulo='mutated';revision++;
 assert.equal((await loadPortalRepositorySnapshot()).processes[0].titulo,'Fixture');assert.ok(calls[1]<160);
 payload.legacyAcademicRecords[0].provenance.publicationWithdrawal={withdrawnAt:'2026-11-17'};revision++;
 assert.deepEqual((await loadPortalRepositorySnapshot()).legacyAcademicRecords[0].provenance.publicationWithdrawal,{withdrawnAt:'2026-11-17'});
 invalid=true;await assert.rejects(loadPortalRepositorySnapshot(),/não confirmado/);
 denied=true;await assert.rejects(loadPortalRepositorySnapshot(),/403/);
 assert.equal(currentPortalRuntimeRevision(),null);assert.equal(readCachedPortalRuntimeState(revision),null);
});

test('signature acknowledgements cannot reuse another fingerprint or omit session/ACL collections',async t=>{
 configure(t,'https://signature-proof.invalid');let revision=7,mode='valid';const payload=project(fixture()),hash=fingerprint(payload);
 t.mock.method(globalThis,'fetch',async(url:any)=>{
  if(new URL(url).pathname!==signatureRpc)return Response.json([{revision}]);
  return Response.json([{revision,fingerprint:mode==='wrong-hash'?'b'.repeat(64):hash,
   payload:mode==='wrong-hash'?null:mode==='missing-acl'?{settings:{},processes:[],signatureJobs:[]}:payload}]);
 });
 assert.ok(await refreshPortalSignatureState());revision++;
 mode='wrong-hash';await assert.rejects(refreshPortalSignatureState(),/não confirmou/);
 mode='missing-acl';await assert.rejects(refreshPortalSignatureState(),/dados inválidos/);
});

test('missing additive RPCs use the confirmed installed projections; denied/invalid signature reads never fall back',async t=>{
 configure(t,'https://missing-conditional-status.invalid');const calls:string[]=[];let denied=false;
 t.mock.method(globalThis,'fetch',async(url:any)=>{
  const path=new URL(url).pathname;calls.push(path);
  if(path===signatureRpc||path===repositoryRpc)return Response.json({code:'PGRST202'},{status:404});
  if(path.endsWith('/portal_read_runtime_projection_v1'))return Response.json([{revision:7,fingerprint:'a'.repeat(64),payload:fixture()}].map(row=>({...row,payload:project(row.payload)})));
  assert.ok(path.endsWith('/portal_read_repository_v1'));return Response.json([{revision:7,payload:{processes:[],legacyAcademicRecords:[]}}]);
 });
 assert.ok(await refreshPortalSignatureState());assert.deepEqual(await loadPortalRepositorySnapshot(),{revision:7,processes:[],legacyAcademicRecords:[]});
 assert.ok(calls.includes('/rest/v1/rpc/portal_read_runtime_projection_v1'));assert.ok(calls.includes('/rest/v1/rpc/portal_read_repository_v1'));
 process.env.SUPABASE_URL='https://denied-conditional-status.invalid';
 t.mock.method(globalThis,'fetch',async()=>denied?Response.json({code:'42501'},{status:403}):Response.json([{revision:7,fingerprint:'a'.repeat(64),payload:{...project(fixture()),emailDeliveries:[]}}]));
 await assert.rejects(refreshPortalSignatureState(),/dados inválidos/);denied=true;await assert.rejects(refreshPortalSignatureState(),/403/);
});

test('signature-triggered recovery uses the background queue and refreshes full state before workflows/providers',async()=>{
 const source=await readFile('server.ts','utf8');
 for(const[name,end]of [['scheduleRepositorySignatureRecovery','function currentAstenCheckDue'],['scheduleCurrentAstenCheck','async function recoverReservationNotices']]){
  const start=source.indexOf(`function ${name}`),stop=source.indexOf(end,start),body=source.slice(start,stop);
  assert.ok(start>0&&stop>start);const acquire=body.indexOf("await acquireRuntimeRequest(undefined,'background')");
  const refresh=body.indexOf('await refreshPortalRuntimeState<PersistedPortalState>()');
  assert.ok(acquire>=0&&refresh>acquire);
 }
 assert.match(source,/readProjection==='SIGNATURES'\s*\?await refreshPortalSignatureState/);
 assert.match(source,/if\(state\.registrationDrafts\)registrationDraftsStore=/);
});

test('production startup does not import the development frontend compiler',async()=>{
 const source=await readFile('server.ts','utf8');
 assert.doesNotMatch(source,/^import .*from ['"]@rsbuild\/core['"]/m);
 const localFrontend=source.slice(source.indexOf("if (typeof __PORTAL_COMPILED_SERVER__ === 'undefined' && !serveCompiledClient) {"));
 assert.match(localFrontend,/await import\('@rsbuild\/core'\)/);
 assert.match(localFrontend,/await createRsbuild\(/);
 assert.match(localFrontend,/frontend \?\?= startDevelopmentClient\(\)/);
 const build=await readFile('scripts/build-server.mjs','utf8');
 assert.match(build,/define:\s*\{\s*__PORTAL_COMPILED_SERVER__:\s*'true'/);
});

test('catalog v2 isolates signature evidence and preserves the installed v1 contract', async () => {
 const db = new PGlite();
 try {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create table public.portal_runtime_state(id text primary key, revision bigint, payload jsonb); grant select on public.portal_runtime_state to service_role;');
  const state = {
   ...fixture(),
   processes: [
    { id: 'public', status: 'CONCLUIDO', acervo: { publicationState: 'PUBLIC' } },
    { id: 'private', status: 'CONCLUIDO', acervo: { publicationState: 'WITHDRAWN' } },
   ],
   signatureJobs: [
    { id: 'ata', processId: 'public', documentType: 'ATA' },
    { id: 'term', processId: 'public', documentType: 'TERMO' },
    { id: 'declaration', processId: 'public', documentType: 'DECLARACAO' },
    { id: 'withdrawn', processId: 'private', documentType: 'ATA' },
   ],
  };
  await db.query("insert into public.portal_runtime_state values ('global', 7, $1)", [JSON.stringify(state)]);
  for (const file of [
   '20261125155300_repository_legacy_faculty_evidence.sql',
   '20261117030854_conditional_signature_and_repository_reads.sql',
   '20261125230901_public_repository_signature_evidence.sql',
  ]) await db.exec(await readFile('supabase/migrations/' + file, 'utf8'));
  const read = (hash:string|null = null) => db.query<any>('select * from public.portal_read_repository_projection_v2($1)', [hash]);
  for (const role of ['anon', 'authenticated']) {
   await db.exec('set role ' + role);
   await assert.rejects(read(), /permission denied/);
   await db.exec('reset role');
  }
  await db.exec('set role service_role');
  const catalog = (await read()).rows[0];
  assert.equal(catalog.revision, 7);
  assert.deepEqual(catalog.payload.repositorySignatures.map((job:{id:string}) => job.id), ['ata', 'term']);
  assert.deepEqual((await read(catalog.fingerprint)).rows[0], { ...catalog, payload: null });
  await db.exec('reset role');
  await db.exec(await readFile('supabase/migrations/20261221153924_repository_phase_evidence.sql','utf8'));
  const updated = {...state,processes:[...state.processes,
    {id:'active',status:'AGUARDANDO_ASSINATURA'}, {id:'closing',status:'CONCLUIDO',closureEmailPending:true},
    {id:'draft',status:'EM_RASCUNHO'}],
    signatureJobs:['ATA','TERMO','DECLARACAO'].map(documentType=>({documentType,processId:'active',status:'SENT',sourceDataRevision:3,
      providerEnvelopeHash:'secret',artifactBase64:'secret',signers:[{role:'ADVISOR',email:'fixture@example.org',status:'WAITING',phone:'secret'}]}))};
  await db.query("update public.portal_runtime_state set revision=8,payload=$1", [JSON.stringify({...updated,signatureJobs:[
    ...updated.signatureJobs,{processId:'draft',documentType:'ATA',status:'SENT'},{processId:'active',documentType:'ATA',status:'CANCELED'}]})]);
  for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);
   await assert.rejects(read(), /permission denied/);
   await db.exec('reset role');
  }
  await db.exec('set role service_role');
  const phases=(await read(catalog.fingerprint)).rows[0];
  assert.deepEqual(phases.payload.repositorySignatures.map((job:any)=>job.documentType),['ATA','TERMO','DECLARACAO']);
  assert.equal(phases.payload.processes.find((p:any)=>p.id==='closing').closureEmailPending,true);
  assert.doesNotMatch(JSON.stringify(phases.payload.repositorySignatures),/secret/);
  assert.equal((await read(phases.fingerprint)).rows[0].payload,null);
  const installed = (await db.query<any>('select * from public.portal_read_repository_projection_v1()')).rows[0];
  assert.equal(installed.payload.repositorySignatures, undefined);
 } finally {
  await db.close();
 }
});

test('catalog v2 can deploy before its migration and preserves authorization errors', async t => {
 configure(t, 'https://catalog-evidence-rollout.invalid');
 const v2 = repositoryRpc.replace('_v1', '_v2');
 const calls:string[] = [];
 const payload = { processes: [], legacyAcademicRecords: [] };
 t.mock.method(globalThis, 'fetch', async (url: string, init?: RequestInit) => {
  const path = new URL(url).pathname;
  calls.push(path);
  if (path === v2) return Response.json({ code: 'PGRST202' }, { status: 404 });
  assert.equal(path, repositoryRpc);
  const hash = fingerprint(payload);
  const unchanged = JSON.parse(String(init?.body)).known_fingerprint === hash;
  return Response.json([{ revision: 7, fingerprint: hash, payload: unchanged ? null : payload }]);
 });
 const read = () => loadPortalRepositorySnapshot({ includeSignatureEvidence: true });
 for (const attempt of [1, 2]) assert.deepEqual(await read(), { ...payload, revision: 7 }, `read ${attempt}`);
 assert.deepEqual(calls, [v2, repositoryRpc, repositoryRpc]);
 process.env.SUPABASE_URL = 'https://catalog-evidence-denied.invalid';
 t.mock.method(globalThis, 'fetch', async (url: string) => {
  assert.equal(new URL(url).pathname, v2);
  return Response.json({ code: '42501' }, { status: 403 });
 });
 await assert.rejects(read(), /403/);
});
