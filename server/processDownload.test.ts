import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_PROCESSES } from '../src/services/demoSeed';
import { DEFAULT_TCC_DETAIL_POPUP_FORMAT } from '../src/types/tccDetailFormat';
import { processFiles, processTabReport, type ProcessExportSource } from '../src/utils/processDownload';
import { publicProcessDetail } from '../src/utils/publicProcessDetail';

function fixture(): ProcessExportSource {
  const process = structuredClone(DEMO_PROCESSES[0]);
  const { documents } = publicProcessDetail({ documents: [
    { type:'ATA', status:'ASSINADO', url:'/ata', id:'ata' },
    { type:'CONVITE', status:'DISPONIVEL', url:'/convite', id:'convite' },
    { type:'TERMO', status:'AGUARDANDO_ASSINATURA', url:'/pendente', id:'termo' },
  ] });
  process.acervo = {
    palavrasChave:['Enfermagem'], resumoSintese:'Resumo de exemplo',
    trabalhoCompletoFileId:'privado', trabalhoCompletoFileUrl:'/arquivo',
    publicationNotBefore:'2099-01-01',
  } as typeof process.acervo;
  return { process, documents, readOnly:true, master:false, format:{...DEFAULT_TCC_DETAIL_POPUP_FORMAT},
    sections:[
      {id:'cadastral',label:'Dados do processo'}, {id:'avaliacao',label:'Conceito e Ata'},
      {id:'acervo',label:'Repositório acadêmico'}, {id:'docs',label:'Documentos administrativos'},
    ] };
}

test('exportação pública mantém os limites da consulta em cada aba', () => {
  const input = fixture();
  const p = input.process;
  p.aluno1.email = 'oculto@example.org';
  p.avaliacao = {status:'CONCLUIDO',parecer:'parecer restrito',submittedBy:'oculto@example.org'};
  const files = processFiles(input);
  const reports = input.sections.map(tab=>processTabReport(input,tab.id,files));
  const text = JSON.stringify(reports);
  assert.ok(text.includes(p.aluno1.nome));
  assert.match(text,/Resumo de exemplo/);
  assert.doesNotMatch(text,/oculto@|parecer restrito|privado|\/pendente/);
  for(const report of reports)assert.match(JSON.stringify(report),/31\/12\/2098.*01\/01\/2099/);
  assert.throws(()=>processTabReport(input,'andamento',files),/indisponível/);
  input.readOnly = false;
  input.format.showStudentEmail = false;
  assert.doesNotMatch(JSON.stringify(processTabReport(input,'cadastral',files)),/oculto@/);
});

test('ZIP considera cada comprovante, omite pendências e respeita embargo e abas ocultas', () => {
  const input = fixture();
  input.receipts = ['a','b'].map(id=>({id,local:'Sala',current:id==='b',decision:'CONFIRMED',startAt:'',url:''}));
  assert.deepEqual(processFiles(input).map(f=>f.key),['RECEIPT:a','RECEIPT:b','CONVITE','ATA']);
  input.process.acervo!.resumoExpandidoFileUrl='/resumo';
  assert.deepEqual(processFiles(input).filter(file=>file.section==='acervo').map(file=>file.key),['RESUMO_EXPANDIDO']);
  delete input.process.acervo!.resumoExpandidoFileUrl;
  input.process.acervo!.publicationNotBefore = '2000-01-01';
  assert.equal(processFiles(input).length,5);
  input.process.acervo!.trabalhoCompletoFileUrl = undefined;
  assert.equal(processFiles(input).length,4);
  input.readOnly = false;
  assert.equal(processFiles(input).length,5);
  input.sections = input.sections.filter(s=>s.id!=='docs');
  assert.deepEqual(processFiles(input).map(f=>f.key),['TRABALHO_COMPLETO']);
  assert.throws(()=>processTabReport(input,'docs',[]),/indisponível/);
});

test('acervo importado respeita a identidade do processo e a permissão de avaliação', () => {
  const input = fixture();
  input.process.legacyRecord = true;
  const id = encodeURIComponent(input.process.id);
  input.documents.find(doc=>doc.type==='ATA')!.driveDownloadUrl = '/api/public/legacy-academic-records/outro/documents/2/download';
  input.legacyDocs = [{index:1, kind:'AVALIACAO',fileName:'Instrumento.pdf',downloadUrl:'/restrito'}];
  assert.deepEqual(processFiles(input),[]);
  input.documents.find(doc=>doc.type==='ATA')!.driveDownloadUrl = '/api/public/legacy-academic-records/'+id+'/documents/2/download';
  assert.deepEqual(processFiles(input).map(f=>f.source),[{kind:'legacyPublicDocument',index:2}]);
  input.legacyEvaluation = true;
  assert.ok(processFiles(input).some(f=>f.source.kind==='legacyEvaluation'));
});

test('o relatório administrativo segue o cartão do termo na consulta pública e privada', () => {
  for (const readOnly of [true, false]) {
    const input = fixture();
    input.readOnly = readOnly;
    input.process.acervo = { ...input.process.acervo!, submittedAt:'2026-12-17', publicationNotBefore:undefined,
      publishFullWork:false, publishExpandedAbstract:false };
    input.process.publicationDeclined = readOnly;
    const report = () => JSON.stringify(processTabReport(input,'docs',processFiles(input)));
    assert.match(report(), /Publicação não autorizada/);
    assert.ok(!processFiles(input).some(file=>file.key==='TERMO'));
    if (readOnly) {
      delete input.process.publicationDeclined;
      assert.doesNotMatch(report(), /Publicação não autorizada/);
    }
  }
});

test('ZIP de participante e Master não inclui a monografia sob embargo',()=>{
  for (const master of [false,true]) {
    const input={...fixture(),readOnly:false,master};
    assert.ok(!processFiles(input).some(file=>file.key==='TRABALHO_COMPLETO'));
    delete input.process.acervo!.publicationNotBefore;
    assert.ok(processFiles(input).some(file=>file.key==='TRABALHO_COMPLETO'));
  }
});
