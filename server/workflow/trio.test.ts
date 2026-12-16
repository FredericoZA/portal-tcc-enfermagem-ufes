import {generateOfficialDocumentText} from '../../src/utils/documentTemplateEngine';
import {registrationQuestions} from '../../src/utils/operationalConfig';
import {reservationReceiptTemplateValues} from '../documents/reservationReceiptTemplate';
import test from 'node:test';
import assert from 'node:assert/strict';
import {previewProcess} from './modelPreview';
import {currentAtaArchived} from '../../src/utils/documentSignatureState';
import type {SignatureJob} from '../../src/types/signatures';
import {deriveSignatureSigners,captureSignaturePolicySnapshot,assertSignaturePolicySnapshot} from './signaturePolicy';
import {documentEmailAudience} from '../../src/utils/emailRecipientRoles';
import {orderedAuthors,personPresentationVariables} from '../../src/utils/personPresentation';
import {officialParticipantLines} from '../../src/utils/officialParticipants';
import {registrationIdentityNames} from '../../src/utils/registrationIdentity';
import {registrationInstitutionalEmailRule} from '../../src/utils/registrationInstitutionalEmail';
import {DEFAULT_INSTALLATION_PROFILE} from '../../src/constants/installation';

const president={commissionPresidentEmail:'presidente@example.invalid',commissionPresidentName:'Presidência'};
for(const count of [1,2,3])for(const present of [false,true])test('Autoria e destinatários com '+count+' alunos e coorientador presente='+present,()=>{
 const {process:p}=previewProcess({},{TEM_ALUNO_2:count>1?'Sim':'Não',TEM_ALUNO_3:count===3?'Sim':'Não',TEM_COORIENTADOR:'Sim'});
 p.avaliacao.coadvisorPresent=present;
 const authors=orderedAuthors(p);
 assert.equal(authors.length,count);
 const display=personPresentationVariables(p);
 assert.equal(display.AUTORIA_NOMES,registrationIdentityNames(p.registrationAnswers!));
 assert.equal(display.AUTORIA_TERCEIRO_NOME,authors[2]?.nome||'');
 assert.deepEqual(officialParticipantLines(p).filter(item=>item.key.startsWith('ALUNO_')).map(x=>x.name),authors.map(x=>x.nome));
 for(const [doc,total] of [['ATA',count+3+Number(present)],['TERMO',count+1],['DECLARACAO',1]] as const){
  const signers=deriveSignatureSigners(p,doc,president);
  assert.equal(signers.length,total);
  assert.deepEqual(signers.filter(s=>s.role==='STUDENT').map(s=>s.email),doc==='DECLARACAO'?[]:authors.map(a=>a.email));
 }
 for(const id of ['email-comprovante-reserva','email-convite','email-entrega-repositorio','email-termo-assinado','email-conclusao']){
  const audience=documentEmailAudience(id,p)!;
  const emails=[...audience.to,...audience.cc];
  for(const student of authors)assert.equal(emails.includes(student.email),id!=='email-conclusao');
  assert.equal(emails.includes(p.coorientador!.email),present&&['email-entrega-repositorio','email-conclusao'].includes(id));
  assert.equal(new Set(emails).size,emails.length);
 }
});
test('terceiro autor usa a mesma regra institucional do primeiro',()=>{
 const rule=registrationInstitutionalEmailRule('ALUNO_3_EMAIL',DEFAULT_INSTALLATION_PROFILE)!;
 assert.equal(rule.accepts('aluno@edu.ufes.br'),true);
 assert.equal(rule.accepts('aluno@example.invalid'),false);
});

test('a ata do trio só avança com as sete assinaturas quando há coorientação presente',()=>{
 const {process:p}=previewProcess({},{TEM_ALUNO_2:'Sim',TEM_ALUNO_3:'Sim',TEM_COORIENTADOR:'Sim'});
 p.avaliacao.coadvisorPresent=true;
 p.avaliacao.documentRevision=1;
 const signers=deriveSignatureSigners(p,'ATA',president);
 const job={processId:p.id,documentType:'ATA',sourceDataRevision:1,status:'ARCHIVED',driveSignedFileId:'teste',ataSignerPolicy:'BOARD_AUTHORS_V1',
  signerPolicySnapshot:captureSignaturePolicySnapshot(p,'ATA',president,signers),signers} as SignatureJob;
 assertSignaturePolicySnapshot('ATA',job);
 for(const s of signers)s.status='SIGNED';
 assert.equal(currentAtaArchived(p,[job]),true);
 signers.find(s=>s.email===p.aluno3!.email)!.status='WAITING';
 assert.equal(currentAtaArchived(p,[job]),false);
});

test('o formulário já publicado recebe as duas perguntas na ordem dos autores',()=>{
 const old=registrationQuestions().filter(q=>!q.fieldKey.includes('ALUNO_3'));
 const questions=registrationQuestions({formTemplates:[{id:'form-reserva-aluno',questions:old}]} as any);
 const start=questions.findIndex(q=>q.fieldKey==='TEM_ALUNO_2');
 assert.deepEqual(questions.slice(start,start+7).map(q=>q.fieldKey),[
  'TEM_ALUNO_2','ALUNO_2_NOME','ALUNO_2_EMAIL','TEM_ALUNO_3','ALUNO_3_NOME','ALUNO_3_EMAIL','AUTORIA_REFERENCIA'
 ]);
 assert.deepEqual(questions.filter(q=>q.label==='Tem mais aluno?').map(q=>q.fieldKey),['TEM_ALUNO_2','TEM_ALUNO_3']);
});

for(const count of [1,2,3])test('os cinco documentos mantêm apenas os nomes cadastrados em ordem, com '+count+' autor(es)',()=>{
 const {process:p}=previewProcess({},{TEM_ALUNO_2:count>1?'Sim':'Não',TEM_ALUNO_3:count===3?'Sim':'Não'});
 const names=['Mariana Alves da Silva','Lucas Pereira Costa','Juliana Rocha Martins'].slice(0,count);
 const expected=['Mariana Alves da Silva','Mariana Alves da Silva e Lucas Pereira Costa','Mariana Alves da Silva, Lucas Pereira Costa e Juliana Rocha Martins'][count-1];
 const legacy='{{SE_UNICO}}Individual{{FIM_UNICO}}{{SE_DUPLA}}Plural{{FIM_DUPLA}}';
 for(const type of ['CONVITE','ATA','TERMO','DECLARACAO']){
  assert.equal(generateOfficialDocumentText(type,p,legacy+' {{AUTORIA_NOMES}}'),(count===1?'Individual ':'Plural ')+expected);
  assert.equal(generateOfficialDocumentText(type,p,legacy+'{{SE_TRIO}}Três{{FIM_TRIO}} {{ALUNOS_NOMES}}'),['Individual ','Plural ','Três '][count-1]+expected);
 }
 p.defesa.departmentResponse={decision:'CONFIRMED',startAt:p.defesa.startAt,endAt:p.defesa.endAt,respondedAt:p.defesa.startAt,receiptBody:names.map(name=>'Autor: '+name).join('\n')} as NonNullable<typeof p.defesa.departmentResponse>;
 assert.equal(reservationReceiptTemplateValues(p).ALUNOS,expected);
});
