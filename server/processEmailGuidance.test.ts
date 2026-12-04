import test from 'node:test';
import assert from 'node:assert/strict';
import {processEmailGuidance,withProcessEmailGuidance,PROCESS_EMAIL_GUIDANCE_TITLE} from '../src/utils/processEmailGuidance';
import {upgradeOperationalEmailTemplate} from '../src/utils/operationalEmails';
const process={id:'proc-123',protocolo:'TCC-2026-0042',etapaAtual:'CADASTRO' as const};
const base='https://portal.example/?tcc=outro&secao=geral';
test('cadastro sem local conhecido não presume o departamento responsável',()=>{
 const text=processEmailGuidance(process,base,'TCC_CREATED');
 assert.match(text,/aguardem a resposta do responsável pelo local/);assert.doesNotMatch(text,/departamento|Não é necessário anexar/);assert.doesNotMatch(text,/https?:|E-mail de acesso:|Clique em Entrar|Confirmei o recebimento/);
});
test('cadastro distingue aprovação do orientador e espaços do departamento',()=>{
 const guidance=(local:string,override?:boolean)=>processEmailGuidance({...process,defesa:{local} as any},base,'TCC_CREATED','email-instrucoes-cadastro','',override);
 assert.match(guidance('Sala fictícia de teste'),/resposta do orientador/);
 assert.doesNotMatch(guidance('Sala fictícia de teste'),/departamento/);
 assert.match(guidance('Sala de reuniões do Departamento de Enfermagem - CCS/UFES'),/resposta do departamento/);
 assert.match(guidance('Espaço institucional configurado',false),/resposta do departamento/);
});
test('convite, assinatura e entrega mantêm instruções curtas próprias da etapa',()=>{
 const invitation=processEmailGuidance(process,base,'INVITATION_SENT');
 assert.match(invitation,/Examinadores: usem o botão.*Documentos administrativos.*carta-convite/);
 assert.match(invitation,/Orientador: no dia da defesa, abra o TCC no Portal e acesse a aba Conceito e Ata/);
 assert.doesNotMatch(invitation,/Participantes:|antes ou depois da defesa/);
 const signature=processEmailGuidance(process,base,'SIGNATURE_REQUESTED');assert.match(signature,/a ASTEN envia automaticamente por e-mail/);assert.match(signature,/Se preferir assinar pelo Gov\.br/);assert.doesNotMatch(signature,/Repositório|https?:/);
 const ata=processEmailGuidance(process,base,'EVALUATION_SUBMITTED');assert.match(ata,/Orientador, examinadores e autores: a ata exige a assinatura/);assert.match(ata,/A ASTEN envia automaticamente os links de assinatura por e-mail/);assert.match(ata,/Gov\.br: se preferirem/);assert.match(ata,/Todos os signatários indicados assinam o mesmo PDF/);assert.match(ata,/aguardem todas as assinaturas e o arquivamento/);assert.doesNotMatch(ata,/Somente o orientador.*assina a ata|e-mail automático/);
 const next=processEmailGuidance({...process,etapaAtual:'REPOSITORIO'},base,'SIGNATURE_COMPLETED');assert.match(next,/ata assinada foi arquivada/);assert.match(next,/Repositório/);
});
test('texto e HTML recebem orientações uma vez e escapam conteúdo',()=>{
 const guidance=processEmailGuidance(process,base,'TCC_CREATED')+'\n\n<script>alert(1)</script>';
 const once=withProcessEmailGuidance({text:'Corpo original',html:'<p>Corpo original</p>'},guidance);
 assert.equal(once.text.split(PROCESS_EMAIL_GUIDANCE_TITLE).length,2);assert.match(once.html!,/&lt;script&gt;/);assert.doesNotMatch(once.html!,/<script>/);assert.deepEqual(withProcessEmailGuidance(once,guidance),once);
});
test('departamento recebe confirmação por formulário e não instrução para responder ou anexar PDF',()=>{
 const text=processEmailGuidance(process,base,'TCC_CREATED','email-reserva');
 assert.match(text,/Responsável pelo local: aceite ou recuse/);assert.match(text,/agendamento apresentado/);assert.doesNotMatch(text,/Não é necessário anexar/);assert.doesNotMatch(text,/https?:|responda a este e-mail|anexem.*PDF/);
});
test('confirmações orientam o professor a registrar conceito e ata no dia da defesa',()=>{
 const confirmation=processEmailGuidance(process,base,'LOCATION_CONFIRMED','email-confirmacao');
 assert.match(confirmation,/confiram a data, o horário e o local em Dados do processo/);
 const notice=processEmailGuidance(process,base,'LOCATION_CONFIRMED');
 for(const text of [confirmation,notice]){
  assert.match(text,/Orientador: no dia da defesa, abra o TCC no Portal e acesse a aba Conceito e Ata/);
  assert.match(text,/Preencha o conceito e o parecer da banca, confira a prévia e clique em Registrar conceito e ata e ir para documentos/);
  assert.match(text,/Lance a nota e a frequência no Portal do Professor\./);
  assert.match(text,/ASTEN envia por e-mail o link individual de assinatura.*Como alternativa, use Gov\.br/);
  assert.doesNotMatch(text,/antes ou depois da defesa/);
 }
});
test('modelos personalizados e HTML que já possui corpo recebem a variável de orientações sem duplicação',()=>{
 const original={id:'personalizado',body:'Texto mantido',htmlBody:'<p>Texto mantido</p>',recipient:'pessoa@example.org',attachments:['doc']};
 const result=upgradeOperationalEmailTemplate(original);
 assert.ok(result.body.includes('<<ORIENTACOES_ACESSO>>'));assert.ok(result.htmlBody.includes('<<ORIENTACOES_ACESSO>>'));
 assert.deepEqual(upgradeOperationalEmailTemplate(result),result);assert.equal(original.body,'Texto mantido');assert.deepEqual(result.attachments,[]);
});
test('old reservation sentence is upgraded without changing a custom paragraph',()=>{
 const old={id:'email-reserva',body:'Texto personalizado.\nPor favor, confirmem o agendamento ao aluno: <<ALUNO_1_EMAIL>>.',htmlBody:'<p>Texto personalizado.</p><p>Por favor, confirmem o agendamento ao aluno: <<ALUNO_1_EMAIL>>.</p>'};
 const upgraded=upgradeOperationalEmailTemplate(old);
 assert.match(upgraded.body,/Texto personalizado/);assert.match(upgraded.body,/respondam a este e-mail/);assert.doesNotMatch(upgraded.body,/confirmem o agendamento ao aluno/);assert.deepEqual(upgradeOperationalEmailTemplate(upgraded),upgraded);
});
