import test from 'node:test';
import assert from 'node:assert/strict';
import type { ProcessData, SignatureJob } from '../src/types';
import { buildPublicRepository, publicCalendarView, publicRepositoryView } from './publicViews';
import {ufesFacultyInstitution} from './ufesFacultyInstitution';

function processData(patch: Partial<ProcessData> = {}): ProcessData {
  return {
    id: 'internal-process-id',
    protocolo: 'TCC-2026-0010',
    titulo: 'Segurança do cuidado',
    etapaAtual: 'CONCLUIDO',
    status: 'CONCLUIDO',
    createdByEmail: 'aluno@aluno.ufes.br',
    aluno1: { nome: 'Ana Silva', email: 'ana@aluno.ufes.br', matricula: '20260001' },
    aluno2: null,
    orientador: { nome: 'Bruno Souza', email: 'bruno@ufes.br' },
    coorientador: null,
    banca: [{ id: 'member-internal-id', nome: 'Carla Lima', email: 'carla@ufes.br', funcao: 'EXAMINER_2' }],
    defesa: { startAt: '2026-09-15T17:00:00Z', endAt: '2026-09-15T18:30:00Z', local: 'Auditório', localStatus: 'CONFIRMADO' },
    avaliacao: { status: 'CONCLUIDO', resultadoCode: 'APROVADO', resultadoLabel: 'Aprovado', parecer: 'Parecer interno' },
    acervo: {
      trabalhoCompletoFileId: 'private-full-id',
      trabalhoCompletoFileName: 'privado.pdf',
      trabalhoCompletoFileUrl: '/api/private/full',
      trabalhoCompletoSha256: 'a'.repeat(64),
      trabalhoCompletoVersion: 2,
      resumoExpandidoFileId: 'private-abstract-id',
      resumoExpandidoFileName: 'resumo.pdf',
      resumoExpandidoFileUrl: '/api/private/abstract',
      resumoExpandidoSha256: 'b'.repeat(64),
      resumoExpandidoVersion: 1,
      publishFullWork: false,
      publishExpandedAbstract: false,
      publicationState: 'NOT_REQUESTED',
      palavrasChave: ['segurança'],
    },
    dataRevision: 4,
    createdAt: '2026-09-01T12:00:00Z',
    updatedAt: '2026-09-15T19:00:00Z',
    ...patch,
  };
}

test('calendário público não serializa acervo, avaliação ou dados pessoais sensíveis', () => {
  const view = publicCalendarView(processData({ status: 'AGUARDANDO_DEFESA', etapaAtual: 'DEFESA' }));
  const json = JSON.stringify(view);
  assert.equal(view.id, 'TCC-2026-0010');
  assert.ok(!('acervo' in view));
  assert.ok(!('avaliacao' in view));
  for (const forbidden of ['20260001', 'ana@aluno.ufes.br', 'bruno@ufes.br', 'carla@ufes.br', 'internal-process-id', 'member-internal-id', 'private-full-id']) {
    assert.ok(!json.includes(forbidden), `Calendário expôs ${forbidden}`);
  }
});

test('docente com nome e e-mail documentados recebe vínculo em todos os papéis públicos',()=>{
  const docente={nome:'Carolina Maia Martins Sales',email:'carolina.sales@ufes.br'};
  const process=processData({orientador:docente,coorientador:docente,banca:[{...docente,id:'verified-examiner',funcao:'EXAMINER_2'}]});
  const before=structuredClone(process);
  for(const view of [publicCalendarView(process),publicRepositoryView(process)]){
    assert.equal(view.orientador?.instituicao,'Universidade Federal do Espírito Santo');
    assert.equal(view.coorientador?.instituicao,'Universidade Federal do Espírito Santo');
    assert.equal(view.banca[0].instituicao,'Universidade Federal do Espírito Santo');
    assert.doesNotMatch(JSON.stringify(view),/carolina\.sales@/);
  }
  assert.deepEqual(process,before);
});

test('vínculo docente exige identidade completa e preserva instituição externa ou histórico sem e-mail',()=>{
  assert.equal(ufesFacultyInstitution({nome:'  MARCIA  VALERIA DE SOUZA ALMEIDA ',email:'SOUZAMARCIA30@YAHOO.COM.BR'}),'Universidade Federal do Espírito Santo');
  for(const person of [
    {nome:'Carolina Maia Martins Sales',email:'homonimo@example.invalid'},
    {nome:'Outra Carolina Sales',email:'carolina.sales@ufes.br'},
    {nome:'Carolina Maia Martins Sales'},
    {nome:'Pessoa externa',email:'externa@ufes.br'},
  ]) assert.equal(ufesFacultyInstitution(person),undefined);
  assert.equal(ufesFacultyInstitution({nome:'Carolina Maia Martins Sales',email:'carolina.sales@ufes.br',instituicao:'Instituição declarada no registro'}),'Instituição declarada no registro');
});

test('repositório distingue arquivo privado, público e resumo não apresentado', () => {
  const privateView = publicRepositoryView(processData());
  assert.equal(privateView.acervo.fullWorkState, 'PRIVATE');
  assert.equal(privateView.acervo.fullWorkLabel, 'Não publicado pelo autor');
  assert.equal(privateView.acervo.expandedAbstractState, 'PRIVATE');
  assert.equal(privateView.acervo.trabalhoCompletoFileUrl, undefined);
  assert.equal(privateView.acervo.resumoExpandidoFileUrl, undefined);

  const publicView = publicRepositoryView(processData({
    acervo: {
      ...processData().acervo,
      publishFullWork: true,
      publishExpandedAbstract: true,
      publicationState: 'PUBLIC',
      publicFullWorkFileId: 'public-full-id',
      publicFullWorkFileUrl: 'https://drive.google.com/public-full',
      publicExpandedAbstractFileId: 'public-abstract-id',
      publicExpandedAbstractFileUrl: 'https://drive.google.com/public-abstract',
    },
  }));
  assert.equal(publicView.acervo.fullWorkState, 'PUBLIC');
  assert.equal(publicView.acervo.expandedAbstractState, 'PUBLIC');
  assert.equal(publicView.acervo.trabalhoCompletoFileUrl, 'https://drive.google.com/public-full');
  assert.equal(publicView.acervo.resumoExpandidoFileUrl, 'https://drive.google.com/public-abstract');
  const publicJson = JSON.stringify(publicView);
  assert.ok(!publicJson.includes('private-full-id'));
  assert.ok(!publicJson.includes('public-full-id'));

  const noAbstract = publicRepositoryView(processData({ acervo: { ...processData().acervo, resumoExpandidoFileId: undefined, resumoExpandidoSha256: undefined } }));
  assert.equal(noAbstract.acervo.expandedAbstractState, 'NOT_PRESENTED');
  assert.equal(noAbstract.acervo.expandedAbstractLabel, 'Não apresentado');
});

test('submitted descriptive metadata and the registered opinion are public independently of PDF consent',()=>{
 const p=processData();p.status='CONCLUIDO';p.acervo={...p.acervo,submittedAt:'2026-11-16T00:00:00Z',resumoSintese:'Resumo público em um parágrafo.',palavrasChave:['Covid-19','RAÇA','COR','GÊNERO','ANÁLISE DE DADOS'],publishFullWork:false,publishExpandedAbstract:false};
 const view=publicRepositoryView(p);assert.equal(view.avaliacao.parecer,p.avaliacao.parecer);assert.equal(view.acervo.resumoSintese,p.acervo.resumoSintese);assert.deepEqual(view.acervo.palavrasChave,['COVID-19','Raça','Cor','Gênero','Análise de dados']);assert.equal(view.acervo.trabalhoCompletoFileUrl,undefined);assert.equal(view.acervo.resumoExpandidoFileUrl,undefined);
 p.avaliacao.status='PENDENTE';assert.equal(publicRepositoryView(p).avaliacao.parecer,undefined);
});

test('o catálogo só entrega o link nativo do original público com evidência atual', () => {
  const p = processData();
  const originalId = 'original_public_1234';
  Object.assign(p.acervo, {
    publishFullWork: true, publicationState: 'PUBLIC', submittedAt: p.updatedAt,
    authorizationConfirmedAt: p.updatedAt, publicationSyncedAt: p.updatedAt,
    trabalhoCompletoFileId: originalId, publicFullWorkFileId: originalId,
    publicFullWorkFileUrl: 'https://example.invalid/old-route',
  });
  const jobs = [
    { processId: p.id, documentType: 'ATA', documentVersion: 1, sourceDataRevision: 4, status: 'ARCHIVED', driveSignedFileId: 'ata_restricted_123' },
    { processId: p.id, documentType: 'TERMO', documentVersion: 1, sourceDataRevision: 4, status: 'ARCHIVED', driveSignedFileId: 'term_restricted_123' },
  ] as SignatureJob[];
  const catalog = buildPublicRepository([p], [], jobs)[0];
  assert.equal(catalog.acervo.repositoryFullWorkDriveUrl, 'https://drive.google.com/file/d/original_public_1234/view');
  assert.doesNotMatch(JSON.stringify(catalog), /ata_restricted|term_restricted|private-abstract-id/);
  assert.equal(buildPublicRepository([p], [], jobs.slice(0, 1))[0].acervo.repositoryFullWorkDriveUrl, undefined);
  p.acervo.publicFullWorkFileId = 'previous_public_copy_1234';
  assert.equal(buildPublicRepository([p], [], jobs)[0].acervo.repositoryFullWorkDriveUrl, undefined);
  p.acervo.publicFullWorkFileId = originalId;
  p.acervo.publicationWithdrawnAt = p.updatedAt;
  assert.equal(buildPublicRepository([p], [], jobs)[0].acervo.repositoryFullWorkDriveUrl, undefined);
});

test('calendário e repositório apresentam caixa normal sem alterar o cadastro histórico', () => {
  const process = processData({ titulo: 'ETARISMO NA UNIVERSIDADE: Uma revisão integrativa' });
  process.aluno1.nome = 'ANA DA SILVA';
  process.orientador.nome = 'MARIA DE TESTE';
  process.banca[0].nome = 'PEDRO McDonald';
  for (const view of [publicCalendarView(process), publicRepositoryView(process)]) {
    assert.equal(view.titulo, 'Etarismo na universidade: Uma revisão integrativa');
    assert.equal(view.aluno1?.nome, 'Ana da Silva');
    assert.equal(view.orientador?.nome, 'Maria de Teste');
    assert.equal(view.banca[0].nome, 'Pedro McDonald');
  }
  assert.equal(process.titulo, 'ETARISMO NA UNIVERSIDADE: Uma revisão integrativa');
  assert.equal(process.aluno1.nome, 'ANA DA SILVA');
});

test('repository venue labels do not change the operational reservation location', () => {
  const process = processData();
  process.defesa.local = 'Auditório do Prédio do Departamento de Enfermagem - CCS/UFES';
  assert.equal(publicRepositoryView(process).defesa.local, 'Auditório do Prédio do Departamento de Enfermagem - CCS UFES');
  assert.equal(publicCalendarView(process).defesa.local, process.defesa.local);
  assert.match(process.defesa.local, /CCS\/UFES$/);
});

test('aviso público acompanha o processo sem revelar o original embargado',()=>{
 const p=processData();
 Object.assign(p.acervo!,{publishFullWork:true,publishExpandedAbstract:true,submittedAt:p.updatedAt,
   authorizationConfirmedAt:p.updatedAt,publicationState:'SCHEDULED',publicationNotBefore:'2099-01-01',
   publicationSyncedAt:p.updatedAt,publicFullWorkFileUrl:'private-stale-link',
   publicExpandedAbstractFileId:'private-abstract-id',publicExpandedAbstractFileUrl:'/resumo'});
 const view=publicRepositoryView(p);
 assert.match(view.acervo.fullWorkLabel,/31\/12\/2098/);
 assert.equal(view.acervo.trabalhoCompletoFileUrl,undefined);
 assert.equal(view.acervo.resumoExpandidoFileUrl,'/resumo');
 assert.doesNotMatch(JSON.stringify(view),/private-stale-link/);
 p.status='AGUARDANDO_ASSINATURA';
 assert.equal(publicCalendarView(p).acervo?.publicationNotBefore,'2099-01-01');
 assert.equal(publicRepositoryView(p).acervo.resumoExpandidoFileUrl,undefined);
 p.acervo!.publicationWithdrawnAt=p.updatedAt;
 assert.equal(publicRepositoryView(p).acervo.publicationNotBefore,undefined);
});
