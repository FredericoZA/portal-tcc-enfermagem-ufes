import test from 'node:test';
import { recordedRestriction } from '../src/utils/publicationRestriction';
import { publicationAuthorizationVariables,termMatchesAuthorization } from '../src/utils/publicationAuthorization';
import { buildAuthorizationBodyStyleRequests } from './integrations/googleDocsStyles';
import { createPublicationDeclaration } from './documents/registrationSnapshot';
import { INITIAL_SETTINGS } from '../src/services/demoSeed';
import assert from 'node:assert/strict';
import express from 'express';
import type { Server } from 'node:http';
import { installPublicationChoiceRoutes } from './publicationChoiceRoutes';
import {
  beginPublicationChoice,
  finishPublicationRevocation,
  assertRenewedPublicationSigners,
  authorMayChangePublication,
  publicationChoiceView,
} from './workflow/publicationChoice';
import { publicFileAuthorized } from './workflow/publicationAccess';
import { signatureDocumentRevision } from '../src/utils/documentSignatureState';
import { assertDocumentSignatureOpen } from './workflow/signaturePolicy';
import type { ProcessData, SignatureJob } from '../src/types';
import { restoreChangesPublicFiles } from './workflow/publicationRestoreGuard';

function fixture(): ProcessData {
  return {
    id: 'p1',
    protocolo: 'TCC - 00001',
    dataRevision: 7,
    status: 'CONCLUIDO',
    etapaAtual: 'CONCLUIDO',
    aluno1: { nome: 'Alice', email: 'alice@example.com' },
    aluno2: { nome: 'Bob', email: 'bob@example.com' },
    orientador: { nome: 'Advisor', email: 'advisor@example.com' },
    avaliacao: { status: 'CONCLUIDO', documentRevision: 3 },
    acervo: {
      submittedAt: '2026-01-01',
      authorizationConfirmedAt: '2026-01-01',
      publishFullWork: true,
      publishExpandedAbstract: false,
      publicationState: 'PUBLIC',
      publicationSyncedAt: '2026-01-01',
      trabalhoCompletoFileId: 'full_original',
      trabalhoCompletoSha256: 'a'.repeat(64),
      publicFullWorkFileId: 'full_original',
    },
  } as ProcessData;
}
const job = (type: string, revision: number) =>
  ({
    id: type,
    processId: 'p1',
    documentType: type,
    status: 'ARCHIVED',
    sourceDataRevision: revision,
    documentVersion: 1,
    driveSignedFileId: 'signed_' + type,
    signers:
      type === 'ATA'
        ? [
            { email: 'advisor@example.com', role: 'ADVISOR', status: 'SIGNED' },
            { email: 'examiner1@example.com', role: 'EXAMINER', status: 'SIGNED' },
            { email: 'examiner2@example.com', role: 'EXAMINER', status: 'SIGNED' },
          ]
        : [],
  }) as SignatureJob;

test('a coauthor may withdraw a pending public choice and a late term remains obsolete', () => {
  const p = fixture();
  p.acervo.publishFullWork = false;
  const pending = beginPublicationChoice(
    p,
    { publishFullWork: true, publishExpandedAbstract: false },
    [],
    'alice@example.com',
    'pending-publication',
    '2026-11-16',
  );
  finishPublicationRevocation(pending, '2026-11-16');
  assert.equal(publicationChoiceView(pending, 'bob@example.com').request?.canRetry, false);
  const restricted = beginPublicationChoice(
    pending,
    { publishFullWork: false, publishExpandedAbstract: false },
    [],
    'bob@example.com',
    'author-veto',
    '2026-11-17',
  );
  assert.equal(restricted.acervo.publicationChange?.requestedBy, 'bob@example.com');
  assert.equal(restricted.dataRevision, 9);
  finishPublicationRevocation(restricted, '2026-11-17');
  assert.equal(restricted.acervo.publicationChange?.status, 'COMPLETED');
  assert.equal(publicFileAuthorized(restricted, [job('TERMO', 8)], 'trabalho-completo'), false);
  assert.throws(() =>
    beginPublicationChoice(
      pending,
      { publishFullWork: true, publishExpandedAbstract: true },
      [],
      'bob@example.com',
      'wider',
      '2026-11-17',
    ),
  );
});

test('requests require active authorship and cannot be removed through backup restoration', () => {
  const p = fixture();
  assert.equal(authorMayChangePublication(p, 'alice@example.com', true), true);
  assert.equal(authorMayChangePublication(p, 'alice@example.com', false), false);
  assert.equal(authorMayChangePublication({ ...p, legacyRecord: true }, 'alice@example.com', true), false);
  assert.equal(
    authorMayChangePublication({ ...p, status: 'AGUARDANDO_ASSINATURA' }, 'alice@example.com', true),
    false,
  );
  assert.equal(authorMayChangePublication(p, 'master@example.com', true, true), false);
  assert.equal(authorMayChangePublication(p, 'advisor@example.com', true), false);
  assert.equal(authorMayChangePublication({...p,aluno3:{...p.aluno1,email:'trio@example.com'}}, 'trio@example.com', true), true);
  const next = beginPublicationChoice(
    p,
    { publishFullWork: false, publishExpandedAbstract: false },
    [],
    'alice@example.com',
    'request-backup',
    '2026-11-16',
  );
  const before = { processes: [next], jobs: [], legacy: [] };
  assert.equal(restoreChangesPublicFiles(before, structuredClone(before)), false);
  assert.equal(restoreChangesPublicFiles(before, { ...before, processes: [p] }), true);
  const view = JSON.stringify(publicationChoiceView(next, 'alice@example.com'));
  assert.ok(!view.includes('full_original'));
  assert.ok(!view.includes('alice@example.com'));
});

test('consent change blocks publication immediately and freezes only the completed declaration revision', () => {
  const p = fixture(),
    jobs = [job('ATA', 3), job('TERMO', 7), job('DECLARACAO', 7)];
  assert.equal(publicFileAuthorized(p, jobs, 'trabalho-completo'), true);
  const next = beginPublicationChoice(
    p,
    { publishFullWork: false, publishExpandedAbstract: false },
    jobs,
    'alice@example.com',
    'request-1',
    '2026-11-16',
  );
  assert.equal(publicFileAuthorized(next, jobs, 'trabalho-completo'), false);
  assert.equal(p.acervo!.publishFullWork, true);
  assert.equal(signatureDocumentRevision(next, 'ATA'), 3);
  assert.equal(signatureDocumentRevision(next, 'DECLARACAO'), 7);
  assert.equal(signatureDocumentRevision(next, 'TERMO'), 8);
  assert.ok(next.acervo!.publicationChange!.revokeFileIds.includes('signed_TERMO'));
  assert.equal(jobs[1].status, 'ARCHIVED', 'signed evidence is not erased');
  finishPublicationRevocation(next, '2026-11-16');
  assert.equal(next.acervo!.publicationChange!.status, 'COMPLETED');
  assert.equal(next.acervo!.publicationState, 'WITHDRAWN');
});
test('a new public choice requires a new term and never reuses the completed old one', () => {
  const p = fixture();
  p.acervo!.publishFullWork = false;
  p.acervo!.publicationState = 'WITHDRAWN';
  const next = beginPublicationChoice(
    p,
    { publishFullWork: true, publishExpandedAbstract: false },
    [job('TERMO', 7)],
    'bob@example.com',
    'request-2',
    '2026-11-16',
  );
  finishPublicationRevocation(next, '2026-11-16');
  assert.equal(next.acervo!.publicationChange!.status, 'AWAITING_SIGNATURE');
  assert.equal(publicFileAuthorized(next, [job('ATA', 3), job('TERMO', 7)], 'trabalho-completo'), false);
  assert.doesNotThrow(() => assertDocumentSignatureOpen(next, 'TERMO', [job('TERMO', 7)]));
  assert.throws(() => assertDocumentSignatureOpen(next, 'ATA', []));
  assert.throws(
    () => assertRenewedPublicationSigners(next, { signers: [{ email: 'alice@example.com' }] as any }),
    /todos os autores/,
  );
  assert.doesNotThrow(() =>
    assertRenewedPublicationSigners(next, {
      signers: ['alice@example.com', 'bob@example.com', 'advisor@example.com'].map((email) => ({
        email,
      })) as any,
    }),
  );
});
test('publication choice routes reject impersonation, stale input and preserve a pending Drive failure for retry', async (t) => {
  let p = fixture(),
    revocations = 0,
    failDrive = true,
    terms = 0,
    persists = 0,
    audits = 0,
    accessible = true;
  const app = express();
  app.use(express.json());
  installPublicationChoiceRoutes(app, {
    authenticate: (_req, _res, next) => next(),
    email: (req) => req.get('x-fixture-email'),
    process: (id) => (id === p.id ? p : undefined),
    access: () => accessible,
    replace: (next) => {
      p = next;
    },
    jobs: () => [job('TERMO', 7)],
    audit: () => {
      audits++;
    },
    persist: async () => {
      persists++;
    },
    revoke: async () => {
      revocations++;
      if (failDrive) throw Error('Drive unavailable');
    },
    destroyPreviousTerms: async () => {},
    term: async () => {
      terms++;
    },
  });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  t.after(() => new Promise<void>((resolve, reject) => server.close((e) => (e ? reject(e) : resolve()))));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('address');
  const url = `http://127.0.0.1:${address.port}/api/processes/p1/publication-choice`;
  const request = (email: string | undefined, body?: any) =>
    fetch(url, {
      method: body ? 'POST' : 'GET',
      headers: { ...(email ? { 'x-fixture-email': email } : {}), 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  assert.equal((await request(undefined)).status, 401);
  assert.equal((await request('stranger@example.com')).status, 404);
  assert.equal((await request('advisor@example.com')).status, 404);
  accessible = false;
  assert.equal((await request('alice@example.com')).status, 404);
  accessible = true;
  assert.equal((await request('alice@example.com', { expectedRevision: 1, confirmed: true })).status, 409);
  const body = {
    expectedRevision: 7,
    confirmed: true,
    publishFullWork: false,
    publishExpandedAbstract: false,
  };
  const first = await request('alice@example.com', body);
  assert.equal(first.status, 202);
  const pending = await first.json();
  assert.equal(pending.request.status, 'REVOKING_DRIVE');
  assert.equal(p.acervo!.publicationState, 'WITHDRAWN');
  assert.equal(terms, 0);
  assert.equal(audits, 1);
  failDrive = false;
  const retry = await request('alice@example.com', {
    ...body,
    expectedRevision: 8,
    requestId: pending.request.id,
  });
  assert.equal(retry.status, 200);
  assert.equal((await retry.json()).request.status, 'COMPLETED');
  assert.equal(audits, 1);
  assert.equal(revocations, 2);
  assert.ok(persists >= 3);
  assert.equal(terms, 0);
  assert.equal((await request('alice@example.com', body)).status, 409);
});

test('Master por visualização de conta não pode escolher publicação em nome de um autor',async t=>{
  let p=fixture();
  p.acervo.publishFullWork=false;
  p.acervo.publicationState='WITHDRAWN';
  const audit:Array<{actorEmail:string;after?:unknown}>=[];
  const termRequestedBy:string[]=[];
  const app=express();
  app.use(express.json());
  installPublicationChoiceRoutes(app,{
    authenticate:(_req,_res,next)=>next(),
    email:req=>req.get('x-fixture-profile'),
    operator:(_res,email)=>({email:'master@example.com',roles:['MASTER_ADMIN'],context:{viewedAccountEmail:email}}),
    process:id=>id===p.id?p:undefined, access:()=>true, replace:next=>{p=next;},
    jobs:()=>[], audit:entry=>audit.push(entry), persist:async()=>{}, revoke:async()=>{}, destroyPreviousTerms:async()=>{},
    term:async(_process,actor)=>{termRequestedBy.push(actor);},
  });
  const server:Server=await new Promise(resolve=>{const listener=app.listen(0,'127.0.0.1',()=>resolve(listener));});
  t.after(()=>new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())));
  const address=server.address();
  if(!address||typeof address==='string')throw Error('address');
  const request=(email:string,publishFullWork:boolean)=>fetch(`http://127.0.0.1:${address.port}/api/processes/${p.id}/publication-choice`,{
    method:'POST',headers:{'x-fixture-profile':email,'Content-Type':'application/json'},
    body:JSON.stringify({expectedRevision:p.dataRevision,confirmed:true,publishFullWork,publishExpandedAbstract:false}),
  });
  assert.equal((await request('advisor@example.com',true)).status,404);
  assert.equal((await request('alice@example.com',true)).status,404);
  assert.equal((await request('alice@example.com',false)).status,404);
  assert.equal(p.acervo.publicationChange,undefined);
  assert.deepEqual(termRequestedBy,[]);
  assert.deepEqual(audit,[]);
});

test('o formulário de consentimento não aceita o Master como substituto de um autor histórico', async t=>{
 let p=fixture();p.id='legado-0997';p.legacyRecord=true;
 let revocations=0,terms=0;
 const app=express();app.use(express.json());
 installPublicationChoiceRoutes(app,{authenticate:(_req,_res,next)=>next(),email:req=>req.get('x-fixture-email'),master:email=>email==='master@example.invalid',process:id=>id===p.id?p:undefined,access:()=>true,replace:next=>{p=next;},jobs:()=>[],audit:()=>{},persist:async()=>{},revoke:async()=>{revocations++;},destroyPreviousTerms:async()=>{},term:async()=>{terms++;}});
 const server:Server=await new Promise(resolve=>{const s=app.listen(0,'127.0.0.1',()=>resolve(s));});t.after(()=>new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve())));const address=server.address();if(!address||typeof address==='string')throw Error('address');const root=`http://127.0.0.1:${address.port}/api/processes/${p.id}/publication-choice`;
 const request=(email:string,body:any,path='')=>fetch(root+path,{method:'POST',headers:{'x-fixture-email':email,'Content-Type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await request('alice@example.com',{expectedRevision:7},'/edit')).status,404);
 assert.equal((await request('master@example.invalid',{expectedRevision:7},'/edit')).status,404);
 assert.equal((await request('master@example.invalid',{expectedRevision:7,confirmed:true,publishFullWork:false,publishExpandedAbstract:false})).status,404);
 assert.equal(revocations,0);
 assert.equal(terms,0);
 assert.equal(p.dataRevision,7);
});

test('mudança para embargo só gera o novo termo após a retirada confirmada e preserva a conclusão',async t=>{
  let p=fixture();
  p.titulo='Teste de restrição';
  let confirmed=false;
  const calls:string[]=[];
  const app=express();
  app.use(express.json());
  installPublicationChoiceRoutes(app,{
    authenticate:(_req,_res,next)=>next(),email:req=>req.get('x-user'),access:()=>true,
    master:email=>email==='master@example.com',process:()=>p,replace:next=>{p=next;},
    jobs:()=>[job('ATA',3),job('TERMO',7)],audit:()=>{},persist:async()=>{},
    declaration:current=>createPublicationDeclaration(current,INITIAL_SETTINGS),
    revoke:async()=>{calls.push('restrict');},
    destroyPreviousTerms:async()=>{
      calls.push('remove');
      if(!confirmed)throw Error('Asten offline');
    },
    term:async current=>{
      assert.ok(current.acervo?.publicationChange?.previousTermsDestroyedAt);
      assert.equal(current.signatureProviderPreferences?.TERMO,'ASTEN');
      calls.push('new');
    },
  });
  const server=app.listen(0,'127.0.0.1');
  await new Promise<void>(resolve=>server.once('listening',resolve));
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address();if(!address||typeof address==='string')throw Error('address');
  const post=(email:string,body:object)=>fetch(`http://127.0.0.1:${address.port}/api/processes/p1/publication-choice`,{
    method:'POST',headers:{'x-user':email,'Content-Type':'application/json'},body:JSON.stringify(body),
  });
  const change={publishFullWork:true,publishExpandedAbstract:false,publicationNotBefore:'2099-01-01',confirmed:true,expectedRevision:7};
  for(const actor of ['master@example.com','advisor@example.com'])assert.equal((await post(actor,change)).status,404);
  assert.equal((await post('bob@example.com',{...change,confirmed:false})).status,409);
  assert.equal((await post('bob@example.com',{...change,publicationNotBefore:undefined})).status,400);
  assert.deepEqual(calls,[]);
  const pending=await (await post('bob@example.com',change)).json();
  assert.equal(pending.request.status,'REVOKING_DRIVE');
  const pdf = (email:string,id=pending.request.id)=>fetch(
    `http://127.0.0.1:${address.port}/api/processes/p1/publication-choice/${id}/declaration`,
    {headers:{'x-user':email}});
  assert.equal((await pdf('bob@example.com')).status,404);
  assert.deepEqual(calls,['restrict','remove']);
  assert.equal(p.acervo?.publishFullWork,false);
  const conflict=await post('bob@example.com',{...change,expectedRevision:8,requestId:pending.request.id,publicationNotBefore:'2099-02-01'});
  assert.equal(conflict.status,409);
  confirmed=true;
  const resumed=await (await post('bob@example.com',{...change,expectedRevision:8,requestId:pending.request.id})).json();
  assert.equal(resumed.request.status,'AWAITING_SIGNATURE');
  for(const other of ['master@example.com','advisor@example.com','visitor@example.com'])
    assert.equal((await pdf(other)).status,404);
  assert.equal((await pdf('bob@example.com','old')).status,404);
  const file=await pdf('bob@example.com');
  assert.equal(file.status,200);
  assert.match(file.headers.get('cache-control')||'',/no-store/);
  const {getDocument}=await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task=getDocument({data:new Uint8Array(await file.arrayBuffer()),verbosity:0});
  try{
    const doc=await task.promise;
    assert.equal(doc.numPages,1);
    const text=(await (await doc.getPage(1)).getTextContent()).items.map(i=>'str' in i?i.str:'').join(' ');
    assert.doesNotMatch(text,/acesso público anterior/i);
    assert.match(text,/O TCC estava disponível/);
    assert.match(text,/cópias/);
    assert.match(text,/31\/12\/2098/);
    assert.doesNotMatch(text,/example.com|full_original/);
  }finally{await task.destroy();}
  assert.deepEqual(calls,['restrict','remove','restrict','remove','new']);
  assert.equal(p.status,'CONCLUIDO');
  assert.equal(p.acervo?.publicationNotBefore,'2099-01-01');
  assert.equal((await post('bob@example.com',change)).status,409);
  assert.equal(calls.filter(x=>x==='new').length,1);
});

test('retirada integral registra a exposição, dispensa termo e não leva o aviso à autorização futura', () => {
  const now='2026-12-17T12:00:00Z', actor='alice@example.com';
  const p=fixture();
  const jobs=[job('ATA',3),job('TERMO',7)];
  const edit=beginPublicationChoice(p,publicationChoiceView(p,actor,false,jobs),jobs,actor,'ed',now,true);
  edit.acervo.publicationChange!.status='EDITING';
  assert.equal(recordedRestriction(edit.acervo.publicationChange),undefined);
  assert.equal(publicationChoiceView(edit).previouslyPublic?.fullWork,true);
  const next=beginPublicationChoice(edit,{publishFullWork:false,publishExpandedAbstract:false},[],actor,'no',now);
  finishPublicationRevocation(next,now);
  assert.match(recordedRestriction(next.acervo.publicationChange)!.text,/O TCC estava/);
  assert.equal(publicationAuthorizationVariables(next).AUTORIZACAO_PUBLICACAO_ITENS,'');
  assert.equal(signatureDocumentRevision(next,'DECLARACAO'),7);
  const reverse=beginPublicationChoice(next,{publishFullWork:true,publishExpandedAbstract:false},[],actor,'yes',now);
  finishPublicationRevocation(reverse,now);
  assert.equal(recordedRestriction(reverse.acervo.publicationChange),undefined);
  assert.doesNotMatch(publicationAuthorizationVariables(reverse).AUTORIZACAO_PUBLICACAO_ITENS,/cópias/);
});

test('o aviso do termo acompanha somente os arquivos públicos restringidos e não vence com o embargo',()=>{
  const now='2024-01-01T12:00:00Z';
  for(const mode of ['ambos','resumo','trabalho','nenhum','sem-sincronia','sem-termo']){
    const p=fixture();
    Object.assign(p.acervo,{publishExpandedAbstract:true,resumoExpandidoFileId:'abs',resumoExpandidoSha256:'b'.repeat(64),publicExpandedAbstractFileId:'abs'});
    if(mode==='resumo'||mode==='nenhum')Object.assign(p.acervo,{publicationState:'SCHEDULED',publicationNotBefore:'2099-01-01',publicFullWorkFileId:undefined});
    if(mode==='sem-sincronia')p.acervo.publicationSyncedAt=undefined;
    const choice={publishFullWork:true,publishExpandedAbstract:mode==='trabalho'||mode==='nenhum',publicationNotBefore:'2025-01-01'};
    const next=beginPublicationChoice(p,choice,mode==='sem-termo'?[]:[job('ATA',3),job('TERMO',7)],'alice@example.com','test',now);
    finishPublicationRevocation(next,now);
    const text=publicationAuthorizationVariables(next).AUTORIZACAO_PUBLICACAO_ITENS;
    assert.ok(termMatchesAuthorization(next,text));
    const warning=recordedRestriction(next.acervo.publicationChange);
    if(mode==='nenhum'||mode==='sem-sincronia'||mode==='sem-termo'){
      assert.equal(warning,undefined);
      assert.doesNotMatch(text,/cópias/);
      continue;
    }
    assert.ok(warning);
    assert.equal(warning.text.includes('O TCC'),mode!=='resumo');
    assert.equal(warning.text.includes('resumo expandido'),mode!=='trabalho');
    assert.ok(!termMatchesAuthorization(next,text.replace(warning.text,'')));
    assert.ok(!text.includes(warning.heading));
    assert.ok(text.endsWith('\n\n'+warning.text));
    const body={content:['A autorização se limita aos itens assinalados.',warning.text].map(content=>({
      paragraph:{elements:[{startIndex:1,textRun:{content}}]},
    }))};
    const styles=buildAuthorizationBodyStyleRequests({body},warning.text);
    assert.equal(styles.length,2);
    for(const {updateTextStyle} of styles){
      assert.deepEqual(updateTextStyle.textStyle,{bold:false});
      assert.equal(updateTextStyle.fields,'bold');
    }
  }
});

test('consultas e declarações têm limites independentes por conta antes de consultar o processo', async t => {
  const app = express();
  let reads = 0;
  installPublicationChoiceRoutes(app, {
    authenticate: (_req, _res, next) => next(), email: req => req.get('x-user'),
    process: () => { reads++; return undefined; }, access: () => false,
    replace: () => {}, jobs: () => [], audit: () => {}, persist: async () => {},
    revoke: async () => {}, destroyPreviousTerms: async () => {}, term: async () => {},
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('address');
  const get = async (path: string, email = 'alice@example.com') => {
    const response = await fetch(`http://127.0.0.1:${address.port}/api/processes/p1/publication-choice${path}`,
      { headers: { 'x-user': email } });
    await response.text();
    return response.status;
  };
  for (const [path, limit] of [['/change/declaration', 10], ['', 60]] as const) {
    for (let i = 0; i < limit; i++) assert.equal(await get(path), 404);
    const before = reads;
    assert.equal(await get(path), 429);
    assert.equal(reads, before);
    assert.equal(await get(path, 'bob@example.com'), 404);
  }
});
