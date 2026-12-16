import test from 'node:test';
import assert from 'node:assert/strict';
import {PDFDocument,StandardFonts} from 'pdf-lib';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {DEMO_PROCESSES,INITIAL_SETTINGS} from '../src/services/demoSeed';
import {storeReviewPdf} from './localReviewFiles';
import {assertPublicAcademicPdf} from './publicAcademicDocuments';
async function pdf(text:string){const d=await PDFDocument.create(),font=await d.embedFont(StandardFonts.Helvetica);d.addPage().drawText(text,{x:40,y:700,font,size:12});return Buffer.from(await d.save());}
test('verificação restrita preserva bytes e recusa contato e registro acadêmico',async()=>{
 const p=structuredClone(DEMO_PROCESSES[0]);const clean=await pdf('Ata da defesa de Ana Silva, Universidade Federal.');const hash=createHash('sha256').update(clean).digest('hex');await assertPublicAcademicPdf(clean,p);assert.equal(createHash('sha256').update(clean).digest('hex'),hash);
 const contact=await pdf('Ata de Ana Silva. E-mail do signatario professor@example.invalid');await assert.rejects(assertPublicAcademicPdf(contact,p));
 const registration=await pdf('Ata da defesa de Ana Silva. Matricula: 9988776655');await assert.rejects(assertPublicAcademicPdf(registration,p));
});

test('HTTP público: protocolo abre ficha sanitizada e somente documentos expedidos, mantendo originais privados',{timeout:40000},async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'portal-public-access-')),port=42000+Math.floor(Math.random()*500),base=`http://127.0.0.1:${port}`;
 const env={...process.env,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),PORTAL_DATA_DIR:dir,PORTAL_PUBLIC_URL:base,APP_URL:base,PORTAL_PERSISTENCE_PROVIDER:'local_file',PORTAL_ALLOW_INSECURE_DEMO_AUTH:'true',PORTAL_TEST_DOCUMENT_RENDERER:'true',PORTAL_LOCAL_REVIEW_DATA:'true',ASTEN_INTEGRATION_ENABLED:'false',PORTAL_SESSION_SECRET:'public-access-fixture-secret-0123456789',SUPABASE_URL:'',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:'',VERCEL:''};
 const old=Object.fromEntries(Object.keys(env).map(k=>[k,process.env[k]]));let child:any;
 try{
  Object.assign(process.env,env);
  const p=structuredClone(DEMO_PROCESSES[0]);p.id='public-fixture';p.protocolo='TCC-2026-7777';p.status='CONCLUIDO';p.etapaAtual='CONCLUIDO';p.aluno1.email='secret-contact@example.invalid';p.aluno1.matricula='9988776655';p.registrationAnswers={PRIVATE_VALUE:'secret-internal'};
  p.aluno2={...p.aluno1,nome:'Segunda Autora',email:'aluna.teste@edu.ufes.br'};
  p.orientador.email='docente.teste@ufes.br';
  const bytes=await pdf('Carta convite da defesa de Ana Silva, Universidade Federal.');const file=storeReviewPdf({processId:p.id,artifactType:'CONVITE',fileName:'convite.pdf',pdf:bytes,sha256:createHash('sha256').update(bytes).digest('hex')});p.defesa={...p.defesa,localStatus:'CONFIRMADO',invitationDriveFileId:file.id,invitationSentAt:new Date().toISOString()};
  const embargo={...structuredClone(p),id:'embargo-fixture',protocolo:'TCC-2026-9999',acervo:{
    submittedAt:p.updatedAt,authorizationConfirmedAt:p.updatedAt,publishFullWork:true,
    publicationState:'SCHEDULED',publicationNotBefore:'2099-01-01',
    trabalhoCompletoFileId:'restricted-full-id',publicFullWorkFileUrl:'https://example.invalid/restricted-full-link',
  }};
  const draft={...structuredClone(p),id:'draft-fixture',protocolo:'TCC-2026-8888',status:'EM_RASCUNHO'};
  await writeFile(path.join(dir,'portal-state.json'),JSON.stringify({settings:{...INITIAL_SETTINGS,documentModels:{CONVITE:{type:'CONVITE',driveFileId:'fixture'}}},processes:[p,draft,embargo],signatureJobs:[],memberships:[]}));
  child=spawn(process.execPath,['--import','tsx','server.ts'],{cwd:process.cwd(),env,stdio:'ignore'});
  const until=Date.now()+20000;while(true){try{if((await fetch(base+'/api/health')).ok)break;}catch{}if(Date.now()>until||child.exitCode!==null)throw Error('Fixture failed to start');await new Promise(r=>setTimeout(r,100));}
  const response=await fetch(base+'/api/public/processes/'+p.protocolo);assert.equal(response.status,200);const body=await response.json(),serialized=JSON.stringify(body);assert.equal(body.protocolo,p.protocolo);assert.equal(body.canAccessPrivate,false);assert.equal(body.documents.length,1);assert.doesNotMatch(serialized,/secret-contact|9988776655|secret-internal|driveFileId|matricula|siape|"email"|local_review_/i);
  assert.deepEqual(body.institutionalContacts,{aluno2:p.aluno2.email,orientador:p.orientador.email});
  assert.doesNotMatch(serialized,/roberto.lima@|carlos.rocha@|beatriz.mendes@|ana.santos@/);
  const listing=await fetch(base+'/api/public/repository');
  assert.equal(listing.status,200);
  const catalog=await listing.text();
  assert.doesNotMatch(catalog,/institutionalContacts|aluna.teste@|docente.teste@|secret-contact|restricted-full/);
  assert.match(catalog,/31\/12\/2098/);
  const detail=base+'/api/public/processes/'+embargo.protocolo;
  assert.equal((await (await fetch(detail)).json()).acervo.publicationNotBefore,'2099-01-01');
  for(const suffix of ['','?delivery=drive-links']){
    const blocked=await fetch(detail+'/files/trabalho-completo/download'+suffix);
    assert.equal(blocked.status,403);
    const warning=await blocked.text();
    assert.match(warning,/31\/12\/2098.*01\/01\/2099/);
    assert.doesNotMatch(warning,/restricted-full/);
  }
  const fileResponse=await fetch(base+body.documents[0].url);assert.equal(fileResponse.status,200);assert.deepEqual(Buffer.from(await fileResponse.arrayBuffer()),bytes);
  assert.equal((await fetch(base+'/api/public/processes/draft-fixture')).status,404);assert.equal((await fetch(base+'/api/public/processes/'+p.protocolo+'/documents/doc-ata/download')).status,404);assert.equal((await fetch(base+'/api/public/processes/'+p.protocolo+'/files/trabalho-completo/download')).status,404);
  assert.equal((await fetch(base+'/api/processes/'+p.id+'/documents')).status,401);assert.equal((await fetch(base+'/api/processes/'+p.id+'/signatures')).status,401);
 }finally{if(child&&child.exitCode===null){const done=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await done;}for(const [k,v] of Object.entries(old)){if(v===undefined)delete process.env[k];else process.env[k]=v;}await rm(dir,{recursive:true,force:true});}
});
test('catálogo público só lista documentos aceitos e termo aplicável, sem campos operacionais',async()=>{
 const {publicAcademicDocuments}=await import('./publicAcademicDocuments');const p=structuredClone(DEMO_PROCESSES[0]);p.acervo={...p.acervo,publishFullWork:false,publishExpandedAbstract:false} as any;
 const docs=['CONVITE','ATA','TERMO','DECLARACAO'].map((type,index)=>({id:'doc-'+type.toLowerCase(),type,title:type,status:type==='CONVITE'?'DISPONIVEL':'ASSINADO',currentVersion:1,driveFileId:'internal-file',visibleToRoles:['STUDENT']})) as any;
 assert.deepEqual(publicAcademicDocuments(p,docs).map(d=>d.type),['CONVITE','ATA','TERMO','DECLARACAO']);p.acervo!.publishExpandedAbstract=true;assert.equal(publicAcademicDocuments(p,docs).length,4);
 docs[1].status='AGUARDANDO_ASSINATURA';assert.equal(publicAcademicDocuments(p,docs).length,3);assert.doesNotMatch(JSON.stringify(publicAcademicDocuments(p,docs)),/internal-file|visibleToRoles/);
});
