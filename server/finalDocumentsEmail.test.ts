import test from 'node:test';
import assert from 'node:assert/strict';
import {finalDocumentsEmail,isFinalDocumentsEmail} from '../src/utils/finalDocumentsEmail';
import {studioEditableEmail,studioEmailPreview,studioSampleProcess} from '../src/utils/studioRuntimePreview';
import {withOperationalCatalog} from '../src/utils/studioOperationalCatalog';
import {processEmailMessage} from '../src/utils/processEmailMessage';
import {configuredEmailAudience} from '../src/utils/emailRecipientRoles';

const process=studioSampleProcess();
process.id='proc-42';
process.status='CONCLUIDO';
process.createdByEmail=process.aluno2!.email;
process.defesa.localConfirmedAt='2026-11-05T10:00:00Z';
process.defesa.invitationSentAt='2026-11-06T12:00:00Z';
process.avaliacao={status:'CONCLUIDO',resultadoLabel:'Aprovado',parecer:'Parecer confidencial',coadvisorPresent:false};
process.acervo={submittedAt:'2026-11-22T02:00:00Z',trabalhoCompletoFileUrl:'https://private.invalid/document'};
process.completedAt='2026-11-27T11:00:00Z';
const input={process,recipient:process.aluno1.email,baseUrl:'https://portal.example/',courseName:'Enfermagem e Obstetrícia · CCS/UFES'};

test('one closing message contains the recorded history and one link to the declaration',()=>{
 const result=finalDocumentsEmail(input);
 assert.equal((result.html.match(/<a\s/g)||[]).length,1);
 assert.equal((result.text.match(/https?:\/\//g)||[]).length,1);
 assert.match(result.html,/href="https:\/\/portal.example\/\?tcc=proc-42&amp;secao=docs"/);
 assert.doesNotMatch(result.html.replace(/<[^>]+>/g,''),/https?:\/\//);
 assert.ok(result.subject.includes(process.protocolo));
 assert.ok(result.text.startsWith('Prezados participantes do TCC,'));
 for(const body of [result.text,result.html]){
  for(const value of [process.protocolo,process.titulo,process.aluno1.nome,process.aluno2!.nome+' cadastrou',process.orientador.nome,process.coorientador!.nome,...process.banca.map(p=>p.nome),'04/11/2026','05/11/2026','06/11/2026','20/11/2026','14:00',process.defesa.local,'Aprovado','21/11/2026','27/11/2026','Documentos administrativos','Declaração de participação na banca','Baixar PDF'])assert.ok(body.includes(value),value);
  assert.doesNotMatch(body,/Parecer confidencial|private\.invalid|@example\.invalid|próxima pendência|assine|undefined|null/i);
 }
});

test('closing honors all four publication choices, withdrawal and single author without coadvisor',()=>{
 for(const [publishFullWork,publishExpandedAbstract,expected] of [
  [false,false,'não foi autorizada'],[true,false,'apenas do trabalho completo'],[false,true,'apenas do resumo expandido'],[true,true,'do trabalho completo e do resumo expandido']
 ] as const){
  const single={...process,aluno2:null,coorientador:null,acervo:{...process.acervo,publishFullWork,publishExpandedAbstract}};
  const message=processEmailMessage({...input,process:single,templateId:'email-conclusao',eventCode:'PROCESS_COMPLETED',subject:'Legado',text:'Texto antigo'});
  assert.ok(message.text.includes(expected)&&message.html.includes(expected));
  assert.doesNotMatch(message.text,/Coorientação:|cadastrou o trabalho|Legado|Texto antigo|pendências/);
 }
 assert.match(finalDocumentsEmail({...input,process:{...process,acervo:{...process.acervo,publicationState:'WITHDRAWN'}}}).text,/autorização de publicação foi retirada/);
});

test('Studio and delivery share the summary and one deduplicated audience even with a legacy template',()=>{
 const studio=withOperationalCatalog({emailTemplates:[{id:'email-conclusao',recipient:'{{BANCA_EMAILS}}',body:'A declaração de participação na banca foi assinada.',attachments:['tmpl-declaracao']}]} as any);
 const preview=studioEmailPreview(studio,'email-conclusao');
 const editable=studioEditableEmail(studio,'email-conclusao')!;
 assert.doesNotMatch(String(editable.body),/Mariana|Rafael|2026|não foi autorizada/);
 assert.match(String(editable.body),/<<PROTOCOLO>>/);
 assert.match(preview.subject,/Processo concluído/);
 assert.match(preview.text,/Baixar PDF/);
 assert.equal(preview.to?.length,2);
 assert.equal(preview.cc?.length,4);
 const shared={...process,coorientador:{...process.coorientador!,email:process.banca[0].email.toUpperCase()}};
 const audience=configuredEmailAudience({id:'email-conclusao'},shared,'')!;
 assert.equal(new Set([...audience.to!,...audience.cc!]).size,5);
 assert.equal(audience.cc?.length,3);
});
test('message escapes process data and rejects unsafe base URLs',()=>{
 const result=finalDocumentsEmail({...input,process:{...process,titulo:'<script>bad</script>'},recipient:'<img>@example.invalid',color:'red;bad'});
 assert.doesNotMatch(result.html,/<script>|red;bad|<img>@example/);
 assert.match(result.html,/&lt;script&gt;/);
 assert.throws(()=>finalDocumentsEmail({...input,baseUrl:'javascript:alert(1)'}));
 assert.ok(isFinalDocumentsEmail('PROCESS_COMPLETED'));
 assert.ok(isFinalDocumentsEmail('','email-conclusao'));
 assert.equal(isFinalDocumentsEmail('TCC_CREATED','email-reserva'),false);
 assert.equal(isFinalDocumentsEmail('PROCESS_COMPLETED','custom-template'),false);
});
