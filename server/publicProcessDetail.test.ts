import {test} from 'node:test';
import assert from 'node:assert/strict';
import {administrativeDocumentAvailability} from '../src/utils/finalDeliveryPresentation';
import {publicProcessDetail} from '../src/utils/publicProcessDetail';
import {DEFAULT_INSTALLATION_PROFILE as profile} from '../src/constants/installation';
import {publicInstitutionalContacts,publicCalendarView,publicRepositoryView} from './publicViews';
import {DEMO_PROCESSES} from '../src/services/demoSeed';

test('shared public detail uses allowlisted people and only publicly issued document URLs',()=>{
 const source=structuredClone(DEMO_PROCESSES[0]);
 source.orientador.tratamento='Professora'; source.orientador.titulacao='Doutora';
 const view=publicRepositoryView(source);
 const exposed=JSON.stringify(view);
 for(const person of [source.aluno1,source.aluno2,source.orientador,source.coorientador,...source.banca]) {
  if(person?.email)assert.ok(!exposed.includes(person.email));
 }
 const result=publicProcessDetail({...view,documents:[{id:'invitation',type:'CONVITE',status:'DISPONIVEL',version:2,url:'/api/public/invitation.pdf'}]});
 assert.equal(result.process.orientador.nome,source.orientador.nome);
 assert.equal(result.process.orientador.tratamento,'Professora');
 assert.equal(result.process.orientador.titulacao,'Doutora');
 assert.equal(result.process.orientador.email,'');
 assert.equal(result.documents.length,4);
 assert.equal(result.documents[0].driveDownloadUrl,'/api/public/invitation.pdf');
 assert.equal(result.documents[0].currentVersion,2);
 for(const doc of result.documents.slice(1)){
  assert.equal(doc.status,'NAO_DISPONIVEL');assert.equal(doc.driveDownloadUrl,undefined);
 }
 assert.equal(result.process.acervo?.trabalhoCompletoFileUrl,undefined);
});


test('legacy public detail preserves each original of the same type',()=>{
 const entries=[0,1].map(i=>({id:`legacy-document-${i}`,type:'DECLARACAO',status:'DISPONIVEL',version:1,url:`/api/public/legacy-academic-records/legado-0001/documents/${i}/download`}));
 const {documents}=publicProcessDetail({legacyRecord:true,documents:entries});
 assert.equal(documents.length,2);assert.deepEqual(documents.map(doc=>doc.id),entries.map(doc=>doc.id));assert.deepEqual(documents.map(doc=>doc.driveDownloadUrl),entries.map(doc=>doc.url));
});

test('public contacts are specific to defended work, roles and the individual view',()=>{
 const p=structuredClone(DEMO_PROCESSES[0]);
 p.aluno1.email='  Aluna.Um@EDU.UFES.BR ';
 p.aluno2={...p.aluno1,nome:'Segundo Autor',email:'aluno.dois@edu.ufes.br'};
 p.aluno3={...p.aluno1,nome:'Terceira Autora',email:'aluna.tres@edu.ufes.br'};
 p.orientador.email='orientador@ufes.br';
 assert.deepEqual(publicInstitutionalContacts(p,profile),{});
 p.status='AGUARDANDO_ASSINATURA';
 p.avaliacao.status='CONCLUIDO';
 const contacts=publicInstitutionalContacts(p,profile);
 assert.deepEqual(contacts,{aluno1:'aluna.um@edu.ufes.br',aluno2:p.aluno2.email,aluno3:p.aluno3.email,orientador:p.orientador.email});
 const view=publicRepositoryView(p);
 assert.doesNotMatch(JSON.stringify([view,publicCalendarView(p)]),/@|institutionalContacts/);
 const {process}=publicProcessDetail({...view,institutionalContacts:contacts});
 assert.deepEqual(process.institutionalContacts,contacts);
 assert.equal(process.aluno1.email,'');
 assert.equal(process.orientador.email,'');
 p.status='EM_RASCUNHO';
 assert.deepEqual(publicInstitutionalContacts(p,profile),{});
});

test('public contacts reject personal, mismatched and malformed addresses without fallback',()=>{
 const p=structuredClone(DEMO_PROCESSES[0]);
 p.status='CONCLUIDO';
 p.orientador.email='orientador@edu.ufes.br';
 p.registrationAnswers={ORIENTADOR_EMAIL:'alternativo@ufes.br'};
 for(const value of ['externo@gmail.com','aluno@ufes.br','aluno@edu.ufes.br.example','a?cc=b@edu.ufes.br','a,b@edu.ufes.br','a@b.com;outro@edu.ufes.br','a@edu.ufes.br\n']){
  p.aluno1.email=value;
  assert.deepEqual(publicInstitutionalContacts(p,profile),{});
 }
 p.aluno1.email='aluna@alunos.example.org';
 p.orientador.email='docente@campus.example.org';
 assert.deepEqual(publicInstitutionalContacts(p,{...profile,studentEmailDomains:['alunos.example.org'],internalEmailDomains:['campus.example.org']}),{aluno1:p.aluno1.email,orientador:p.orientador.email});
});

test('recusa de publicação tem a mesma apresentação antes e depois da conclusão, sem divulgar arquivos', () => {
  for (const status of ['AGUARDANDO_ASSINATURA','CONCLUIDO'] as const) {
    const p=structuredClone(DEMO_PROCESSES[0]);
    p.status=status;
    p.acervo={...p.acervo!,submittedAt:'2026-12-17',publishFullWork:false,publishExpandedAbstract:false,
      trabalhoCompletoFileId:'arquivo-restrito',trabalhoCompletoFileUrl:'/arquivo-restrito'};
    const {process,documents}=publicProcessDetail(publicRepositoryView(p));
    const term=documents.find(doc=>doc.type==='TERMO')!;
    const expected={publicationDeclined:true,available:false};
    assert.deepEqual(administrativeDocumentAvailability(process,term,true),expected);
    assert.deepEqual(administrativeDocumentAvailability(p,term,false),expected);
    assert.doesNotMatch(JSON.stringify(process),/arquivo-restrito/);
    for(const doc of documents.filter(doc=>doc.type!=='TERMO'))
      assert.equal(administrativeDocumentAvailability(process,doc,true).publicationDeclined,false);
    assert.deepEqual(administrativeDocumentAvailability(process,{...term,status:'ASSINADO',driveDownloadUrl:'/termo'},true),
      {publicationDeclined:false,available:true});
  }
});

test('ausência de link público não significa recusa do autor', () => {
  for(const choice of [
    {submittedAt:undefined}, {publishFullWork:true}, {publishExpandedAbstract:true},
    {publishFullWork:true,publicationNotBefore:'2099-01-01'}, {publicationWithdrawnAt:'2026-12-18'},
    {publicationState:'WITHDRAWN' as const},
  ]) {
    const p=structuredClone(DEMO_PROCESSES[0]);
    p.status='CONCLUIDO';
    p.acervo={...p.acervo!,submittedAt:'2026-12-17',publishFullWork:false,publishExpandedAbstract:false,...choice};
    const {process,documents}=publicProcessDetail(publicRepositoryView(p));
    const term=documents.find(doc=>doc.type==='TERMO')!;
    assert.equal(administrativeDocumentAvailability(process,term,true).publicationDeclined,false);
    assert.equal(administrativeDocumentAvailability(p,term,false).publicationDeclined,false);
  }
});
