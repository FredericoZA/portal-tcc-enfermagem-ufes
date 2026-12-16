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
process.acervo={publishFullWork:true,submittedAt:'2026-11-22T02:00:00Z',trabalhoCompletoFileUrl:'https://private.invalid/document'};
process.completedAt='2026-11-27T11:00:00Z';
const input={process,recipient:process.aluno1.email,baseUrl:'https://portal.example/',courseName:'Enfermagem e Obstetrícia · CCS/UFES'};

test('closing message links to both process tabs and keeps a single history',()=>{
 const result=finalDocumentsEmail(input);
 assert.equal((result.html.match(/<a\s/g)||[]).length,2);
 assert.equal((result.text.match(/https?:\/\//g)||[]).length,2);
 assert.match(result.html,/href="https:\/\/portal.example\/\?tcc=proc-42&amp;secao=docs"/);
 assert.doesNotMatch(result.html.replace(/<[^>]+>/g,''),/https?:\/\//);
 assert.match(result.html,/href="https:\/\/portal.example\/\?tcc=proc-42&amp;secao=acervo"[^>]*>Consultar TCC<\/a>/);
 assert.match(result.html,/secao=docs"[^>]*>Consultar Documentos Administrativos<\/a>/);
 assert.match(result.text,/Consultar TCC: https:\/\/portal.example\/\?tcc=proc-42&secao=acervo/);
 assert.match(result.text,/Consultar Documentos Administrativos: https:\/\/portal.example\/\?tcc=proc-42&secao=docs/);
 assert.ok(result.subject.includes(process.protocolo));
 assert.ok(result.text.startsWith('Prezados participantes do TCC,'));
 for(const body of [result.text,result.html]){
  for(const value of [process.protocolo,process.titulo,process.aluno1.nome,process.aluno2!.nome+' cadastrou',process.orientador.nome,process.coorientador!.nome,...process.banca.map(p=>p.nome),'04/11/2026','05/11/2026','06/11/2026','20/11/2026','14:00',process.defesa.local,'Aprovado','21/11/2026','27/11/2026','Documentos Administrativos','Declaração de participação na banca','Baixar PDF'])assert.ok(body.includes(value),value);
  assert.doesNotMatch(body,/Parecer confidencial|private\.invalid|@example\.invalid|próxima pendência|assine|undefined|null/i);
 }
});

test('closing honors all four publication choices, withdrawal and single author without coadvisor',()=>{
 for(const [publishFullWork,publishExpandedAbstract,expected] of [
  [false,false,''],[true,false,'do TCC.'],[false,true,'do resumo expandido.'],[true,true,'do TCC e do resumo expandido.']
 ] as const){
  const single={...process,aluno2:null,coorientador:null,acervo:{...process.acervo,publishFullWork,publishExpandedAbstract}};
  const message=processEmailMessage({...input,process:single,templateId:'email-conclusao',eventCode:'PROCESS_COMPLETED',subject:'Legado',text:'Texto antigo'});
  for(const body of [message.text,message.html]){
   if(expected)assert.ok(body.includes('Foi autorizada a publicação '+expected));
   else assert.doesNotMatch(body,/Repositório acadêmico|secao=acervo|Foi autorizada/);
  }
  assert.doesNotMatch(message.text,/Coorientação:|cadastrou o trabalho|Legado|Texto antigo|pendências/);
 }
 for(const acervo of [undefined,{...process.acervo,publicationState:'WITHDRAWN' as const},{...process.acervo,publicationWithdrawnAt:'2026-12-04'}]){
  const result=finalDocumentsEmail({...input,process:{...process,acervo}});
  for(const body of [result.html,result.text,result.bodyText]){
   assert.doesNotMatch(body,/Repositório acadêmico|secao=acervo|Foi autorizada|Consultar TCC|Resumo expandido/);
   assert.match(body,/Documentos Administrativos/);
  }
 }
});

test('Studio and delivery share the summary and one deduplicated audience even with a legacy template',()=>{
 const studio=withOperationalCatalog({emailTemplates:[{id:'email-conclusao',recipient:'{{BANCA_EMAILS}}',body:'A declaração de participação na banca foi assinada.',attachments:['tmpl-declaracao']}]} as any);
 const preview=studioEmailPreview(studio,'email-conclusao');
 const editable=studioEditableEmail(studio,'email-conclusao')!;
 assert.doesNotMatch(String(editable.body),/Mariana|Rafael|2026|não foi autorizada/);
 assert.match(String(editable.body),/<<PROTOCOLO>>/);
 assert.match(preview.subject,/Processo concluído/);
 assert.match(preview.text,/Baixar PDF/);
 assert.match(preview.text,/Embargo de publicação até 31\/12\/2028/);
 assert.match(preview.text,/25\/11\/2026 — Declaração de participação/);
 assert.doesNotMatch(String(editable.body),/2029|2028/);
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

test('only authorized works get an access item and the repository button follows the choice',()=>{
 for(const full of ['private','public','embargo'])for(const abstract of [false,true]){
  const embargo=full==='embargo',tcc=full!=='private',show=tcc||abstract;
  const result=finalDocumentsEmail({...input,process:{...process,acervo:{...process.acervo,
   publishFullWork:tcc,publishExpandedAbstract:abstract,publicationNotBefore:embargo?'2029-01-01':undefined}}});
  for(const body of [result.text,result.html]){
   const sequence=['Histórico do processo',
     ...(show?['Repositório acadêmico',tcc?'Consultar TCC':'Consultar resumo expandido']:[]),
     ...(embargo?['31/12/2028','01/01/2029']:[]),
     'Documentos Administrativos','Baixar PDF','Consultar Documentos Administrativos','Atenciosamente'];
   let pos=-1;
   for(const item of sequence){
    const next=body.indexOf(item,pos+1);
    assert.ok(next>pos,item);
    pos=next;
   }
   assert.doesNotMatch(body,/Documentos Pedagógicos|TCC completo/i);
   assert.equal((body.match(/secao=acervo/g)||[]).length,show?1:0);
   assert.equal(body.includes('Consultar TCC'),tcc);
   assert.equal(body.includes('Consultar resumo expandido'),!tcc&&abstract);
   assert.equal(body.includes('Embargo de publicação'),embargo);
   assert.equal((body.match(/Acesso público autorizado sem embargo/g)||[]).length,Number(full==='public')+Number(abstract));
  }
  assert.equal(result.html.includes('<strong>TCC</strong>'),tcc);
  assert.equal(result.html.includes('<strong>Resumo expandido</strong>'),abstract);
  assert.equal(result.text.includes('• TCC —'),tcc);
  assert.equal(result.text.includes('• Resumo expandido —'),abstract);
  const notes=result.html.match(/<td bgcolor="#fffbeb"[^>]*>.*?<\/td>/gs)||[];
  assert.equal(notes.length,embargo?2:1);
  assert.doesNotMatch(notes.join(''),/Foi autorizada a publicação|Consultar Documentos|Resumo expandido/);
 }
});

test('invalid release date never implies immediate access to the TCC',()=>{
 const result=finalDocumentsEmail({...input,process:{...process,acervo:{...process.acervo,publicationNotBefore:'2029-04-31'}}});
 for(const body of [result.html,result.text]){
  assert.match(body,/Acesso restrito/);
  assert.doesNotMatch(body,/sem embargo|31\/04\/2029/);
 }
});
