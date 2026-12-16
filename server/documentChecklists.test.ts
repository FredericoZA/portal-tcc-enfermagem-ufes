import test from 'node:test';
import assert from 'node:assert/strict';
import {documentChecklists, visibleSignatureCards} from './documentChecklists';
import {publicProcessDetail} from '../src/utils/publicProcessDetail';
import {DEMO_PROCESSES} from '../src/services/demoSeed';
import type {ProcessDocument} from '../src/types';
import type {SignatureJob} from '../src/types/signatures';

const processData=structuredClone(DEMO_PROCESSES[0]);
processData.aluno1.nome='Ana Silva';
processData.aluno1.email='ana@example.invalid';
processData.orientador.nome='Maria Santos';
processData.orientador.email='maria@example.invalid';
processData.acervo={...processData.acervo,publishFullWork:true} as typeof processData.acervo;
processData.dataRevision=4;
const doc:ProcessDocument={type:'TERMO',requiresSignature:true,currentVersion:2,status:'AGUARDANDO_ASSINATURA',
  id:'private-document',title:'Termo',visibleToRoles:['STUDENT','ADVISOR'],createdAt:'',updatedAt:'',driveDownloadUrl:'private-url'};
const job={processId:processData.id,documentType:'TERMO',documentVersion:2,sourceDataRevision:4,
  status:'PARTIALLY_SIGNED',provider:'ASTEN',providerEnvelopeId:'private-envelope',signers:[
    {name:'private-name',id:'private-id',email:' ANA@example.invalid ',role:'STUDENT',status:'SIGNED',signedAt:'private-time'},
    {name:'private-name',id:'private-id-2',email:'maria@example.invalid',role:'ADVISOR',status:'VIEWED'},
  ]} as SignatureJob;
const expected=[{name:'Ana Silva',signed:true},{name:'Maria Santos',signed:false}];

test('consulta pública mostra nome e marcação, sem identificadores nem dados do provedor',()=>{
  const lists=documentChecklists(processData,[doc],[job]);
  assert.deepEqual(lists.TERMO,expected);
  const term=publicProcessDetail({documentChecklists:lists,documentProgress:{TERMO:{generated:true}}}).documents.find(d=>d.type==='TERMO')!;
  assert.deepEqual(term.signatureChecklist,expected);
  assert.equal(term.driveDownloadUrl,undefined);
  assert.equal(term.status,'AGUARDANDO_ASSINATURA');
  const unknown={...job,signers:job.signers.map(s=>({...s,email:'other@example.invalid'}))};
  assert.doesNotMatch(JSON.stringify(documentChecklists(processData,[doc],[unknown])),/private|@|VIEWED/);
});
test('examinador, coorientador e visualizador recebem apenas o cartão de acompanhamento do termo',()=>{
  for(const roles of [[],['EXAMINER'],['CO_ADVISOR']] as const){
    const cards=visibleSignatureCards(processData,[doc],[job],[...roles],false);
    assert.deepEqual(cards[0].signatureChecklist,expected);
    assert.equal(cards[0].requiresSignature,false);
    assert.doesNotMatch(JSON.stringify(cards),/private|@|driveDownloadUrl|providerEnvelope/);
    assert.deepEqual(visibleSignatureCards(processData,[doc],[],[...roles],false),[]);
  }
  assert.equal(visibleSignatureCards(processData,[doc],[job],['STUDENT'],false)[0].id,doc.id);
  assert.equal(visibleSignatureCards(processData,[doc],[job],[],true)[0].id,doc.id);
});
test('a lista só aparece durante a coleta da ata ou do termo na versão vigente',()=>{
  const ata={...doc,type:'ATA' as const};
  const ataJob={...job,documentType:'ATA' as const};
  const p={...processData,avaliacao:{...processData.avaliacao,documentRevision:4}};
  assert.deepEqual(documentChecklists(p,[ata],[ataJob]).ATA,expected);
  assert.deepEqual(documentChecklists(p,[{...doc,type:'DECLARACAO'}],[{...job,documentType:'DECLARACAO'}]),{});
  assert.deepEqual(documentChecklists(p,[{...doc,status:'ASSINADO'}],[job]),{});
  assert.deepEqual(documentChecklists(p,[doc],[job,{...job,status:'ARCHIVED'}]),{});
  assert.deepEqual(documentChecklists(p,[doc],[{...job,signers:job.signers.map(s=>({...s,status:'SIGNED'}))}]),{});
  for(const patch of [{processId:'different'},{documentVersion:1},{sourceDataRevision:3},{status:'CANCELED'},{status:'QUEUED'},{status:'PROVIDER_ERROR'},{removedFromLogsAt:'yesterday'}]){
    assert.deepEqual(documentChecklists(p,[doc],[{...job,...patch} as SignatureJob]),{});
  }
  const gov={...job,provider:'GOV_BR' as const,status:'READY_FOR_REVIEW' as const,driveUnsignedFileId:'private-file'};
  assert.deepEqual(documentChecklists(p,[doc],[gov]).TERMO,expected);
  assert.deepEqual(documentChecklists({...p,acervo:{...p.acervo,publishFullWork:false,publishExpandedAbstract:false} as typeof p.acervo},[doc],[job]),{});
});
