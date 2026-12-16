import {joinAuthorNames} from './personPresentation';
import {isReservationDecisionEmail,operationalEmailVariant,OPERATIONAL_EMAIL_CATALOG} from './studioOperationalCatalog';
import {academicName} from './personPresentation';
import {formatDateNumericWithWeekday,formatTime24h} from './formatters';
import {defenseEndAt} from './defenseSchedule';
import {applyProcessEmailGreeting} from './processEmailGreeting';
import {invitationEmail,invitationParticipantLines} from './invitationEmail';
import {reviewOperationalEmailCopy} from './operationalEmailCopy';
import type {ProcessData} from '../types';
import type {IntegrationStudioSettings} from '../types/integrationStudio';
import {processLink} from './processLink';
import {ADVISOR_DEFENSE_DAY_GUIDANCE,ATA_SIGNATURE_EMAIL_GUIDANCE,PROCESS_EMAIL_GUIDANCE_TITLE,processEmailGuidance,emailProcessSection} from './processEmailGuidance';
import {reservationRequestEmail} from './reservationRequestEmail';
import {PROCESS_CLOSURE_TEMPLATE,finalDocumentsEmail,isFinalDocumentsEmail,type ClosureDates} from './finalDocumentsEmail';
import {operationalEmailLayout} from './operationalEmailLayout';

export function withoutGenericProcessFooter(text:string){return text.replace(/^Acompanhe as etapas e os documentos no processo do TCC, pelo Portal\.[ \t]*$/gm,'').replace(/\n{3,}/g,'\n\n').trim();}

/** Shared by tracked delivery and the review gallery, using sample or real process data. */
export function processEmailMessage(input:{process:ProcessData;closureDates?:ClosureDates;recipient:string;subject:string;text:string;templateId?:string;eventCode?:string;baseUrl:string;courseName:string;studio?:Partial<IntegrationStudioSettings>;templateVariables?:Record<string,string>;departmentUrl?:string;advisorApproval?:boolean;reservationReceiptAttached?:boolean}){
 const p=input.process;
 const closure=isFinalDocumentsEmail(input.eventCode,input.templateId);
 const reservationDecision=isReservationDecisionEmail(input.templateId);
 let text=reviewOperationalEmailCopy(input.text,input.templateId),subject=input.subject;
 let href=processLink(input.baseUrl,p.id,emailProcessSection(input.eventCode||'',input.templateId||'')),label=p.protocolo;
 if(input.templateId==='email-reserva'){
  href=input.departmentUrl||href;label=input.departmentUrl?`Confirmar reserva · ${p.protocolo}`:p.protocolo;
  text=reservationRequestEmail({process:p,baseUrl:input.baseUrl,courseName:input.courseName,confirmationUrl:href,audience:input.departmentUrl?'department':'participant',advisorApproval:input.advisorApproval}).text;
 }else if(input.templateId==='email-convite'){
  const invitation=invitationEmail(p);subject=invitation.subject;text=invitation.text+'\n\n'+processEmailGuidance(p,input.baseUrl,input.eventCode||'INVITATION_SENT','email-convite',input.recipient,input.advisorApproval);
 }else if(closure){
  subject=PROCESS_CLOSURE_TEMPLATE[3];
  text=PROCESS_CLOSURE_TEMPLATE[4];
 }else if(reservationDecision){
  href=`${input.baseUrl.replace(/\/$/,'')}/api/public/processes/${encodeURIComponent(p.protocolo)}/reservation-receipt${p.defesa.departmentResponse?`?receipt=revision-${p.defesa.departmentResponse.revision}`:''}`;
  const response=p.defesa.departmentResponse,confirmed=response?.decision==='CONFIRMED';
  label=confirmed?`Comprovante de reserva · ${p.protocolo}`:`Comprovante de indisponibilidade · ${p.protocolo}`;
  if(response){
   subject=`[${p.protocolo}] ${confirmed?'Reserva confirmada':'Agendamento recusado'}`;
   const registered=`${formatDateNumericWithWeekday(response.respondedAt)}, ${formatTime24h(response.respondedAt)}`;
   const greeting='Prezados autores e orientador,';
   const approver=input.advisorApproval?'O orientador':'O departamento';
   const decision=response.attribution==='DEFENSE_WEEK'?'Reserva confirmada pela pré-autorização do departamento na Semana de Defesas de TCC.'
     :confirmed?`${approver} confirmou a reserva para a defesa do TCC.`
     :p.defesa.defenseWeek?'O local foi recusado. Cabe ao orientador escolher outro espaço no mesmo processo.'
     :'O responsável recusou o agendamento solicitado. É necessário solicitar novamente a reserva para realizar a defesa.';
   text=[greeting,decision,[confirmed?`Resultado: reserva confirmada.\nLocal: ${response.local||p.defesa.local}`:`Resultado: reserva recusada.\nLocal solicitado: ${response.local||p.defesa.local}`,`Data: ${formatDateNumericWithWeekday(response.startAt)}\nHorário: ${formatTime24h(response.startAt)} às ${formatTime24h(response.endAt||defenseEndAt(response.startAt))}`,`Resposta registrada em ${registered}.`].join('\n'),...(confirmed?[processEmailGuidance(p,input.baseUrl,'LOCATION_CONFIRMED','email-confirmacao',input.recipient,input.advisorApproval)]:['ORIENTAÇÕES DO PROCESSO',p.defesa.defenseWeek?'Orientador, abra Dados do processo e selecione Refazer reserva. Os alunos não precisam enviar outro pedido.':'Autores: abram o mesmo TCC, entrem em Dados do processo e cliquem em Refazer reserva. Confiram a disponibilidade com o responsável pelo local e enviem uma nova data, horário e local, para evitar retrabalho. O código do TCC será mantido; não criem outro trabalho.'])].join('\n\n');
  }
 }else{
  text=text.split('ORIENTAÇÕES DO PROCESSO')[0].replace(/\n[ \t]*(Local alternativo:)/gi,'\n\n$1').trim()+'\n\n'+processEmailGuidance(p,input.baseUrl,input.eventCode||'',input.templateId||'',input.recipient,input.advisorApproval);
 }
 const variant=operationalEmailVariant(input.templateId,Boolean(input.departmentUrl),p.defesa.departmentResponse?.decision==='UNAVAILABLE');
 const configured=input.studio?.emailTemplates?.find(item=>item.id===variant);
 const stock=OPERATIONAL_EMAIL_CATALOG.find(item=>item[0]===variant);
 // Existing operational messages stay intact; explicit edits to a catalog variant take effect.
 const values:Record<string,string>={...input.templateVariables,PROTOCOLO:p.protocolo,TITULO:p.titulo,ALUNO_1_NOME:p.aluno1.nome,ALUNO_2_NOME:p.aluno2?.nome||'',ALUNO_3_NOME:p.aluno3?.nome||'',COORIENTADOR_NOME_COMPLETO:p.coorientador?academicName(p.coorientador,'abbreviated'):'',BANCA_NOMES:p.banca.map(person=>academicName(person,'abbreviated')).join('\n'),DEFESA_HORA:formatTime24h(p.defesa.startAt),DEFESA_DATA:formatDateNumericWithWeekday(p.defesa.startAt),DEFESA_HORARIO:formatTime24h(p.defesa.startAt)+' às '+formatTime24h(defenseEndAt(p.defesa.startAt)),RESPOSTA_REGISTRADA_EM:p.defesa.departmentResponse?formatDateNumericWithWeekday(p.defesa.departmentResponse.respondedAt)+', '+formatTime24h(p.defesa.departmentResponse.respondedAt):'',ALUNOS:joinAuthorNames([p.aluno1.nome,p.aluno2?.nome,p.aluno3?.nome].filter(Boolean)),ORIENTADOR_NOME_COMPLETO:academicName(p.orientador,'abbreviated'),DEFESA_LOCAL:p.defesa.local,LOCAL_ALTERNATIVO:p.defesa.alternateLocation||'',DEFESA_DATA_HORA:formatDateNumericWithWeekday(p.defesa.startAt)+' às '+formatTime24h(p.defesa.startAt),LINK_PROCESSO:href,ORIENTACOES_ACESSO:processEmailGuidance(p,input.baseUrl,input.eventCode||'',input.templateId||'',input.recipient,input.advisorApproval)};
 if(closure){
  values.DESTINATARIO_NOME='participantes do TCC';
  values.DESTINATARIO_EMAIL='';
 }
 if(input.templateId==='email-convite'){
  const participants=invitationParticipantLines(p);
  values.CONVITE_AUTORES=participants.authors;
  values.CONVITE_EXAMINADORES=participants.examiners;
 }
 const expand=(source:string)=>source.replace(/<<([A-Z0-9_]+)>>|\{\{([A-Z0-9_]+)\}\}/g,(all,a,b)=>values[a||b]??all);
 if(configured&&configured.operationalCatalogEditable===true){
  if((!stock||configured.body!==stock[4])&&!(input.templateId==='email-reserva'&&/LOCAL_ALTERNATIVO|local alternativo/i.test(String(configured.body)))){let body=String(configured.body||'');
   if(input.templateId==='email-convite'){
    body=body.replace(/^Autoria:[ \t]*(?:<<[A-Z0-9_]+>>|\{\{[A-Z0-9_]+\}\})[ \t]*$/gm,'<<CONVITE_AUTORES>>');
    const oldPanel=/^(?:Convidados para a banca|Avaliadores da banca):[ \t]*\r?\n(?:<<BANCA_NOMES>>|\{\{BANCA_NOMES\}\})[ \t]*$/m;
    if(oldPanel.test(body)&&/^Título:/m.test(body)){
     body=body.replace(oldPanel,'').replace(/^Título:/m,'<<CONVITE_EXAMINADORES>>\n\nTítulo:');
    }
   }
   text=expand(body);if(!closure&&!text.includes('ORIENTAÇÕES DO PROCESSO'))text+='\n\n'+values.ORIENTACOES_ACESSO;}
  if(!stock||configured.subject!==stock[3])subject=expand(String(configured.subject||''));
 }
 text=expand(text);subject=expand(subject);
 // The decision email is also used for refusals, which never ask the advisor to register the defense.
 const needsAdvisorLinks=reservationDecision
  ? p.defesa.departmentResponse?.decision==='CONFIRMED'
  : values.ORIENTACOES_ACESSO.includes(ADVISOR_DEFENSE_DAY_GUIDANCE);
 const guidanceLinks=needsAdvisorLinks?{
  after:ADVISOR_DEFENSE_DAY_GUIDANCE,
  links:[
   {label:'Abrir Conceito e Ata',href:processLink(input.baseUrl,p.id,'avaliacao')},
   {label:'Abrir Portal do Professor',href:'https://professor.ufes.br/'}
  ]
 }:undefined;
 if(guidanceLinks&&!text.includes(guidanceLinks.after)){
  // Older editable templates can contain their own guidance block.
  text=text.replace(/^Orientador:[^\r\n]*antes ou depois da defesa[^\r\n]*$/gim,'')
   .replace(PROCESS_EMAIL_GUIDANCE_TITLE,`${PROCESS_EMAIL_GUIDANCE_TITLE}\n\n${guidanceLinks.after}`);
 }
 if(guidanceLinks&&!text.includes(ATA_SIGNATURE_EMAIL_GUIDANCE)){
  text=text.replace(guidanceLinks.after,`${guidanceLinks.after}\n\n${ATA_SIGNATURE_EMAIL_GUIDANCE}`);
 }
 if(reservationDecision&&input.reservationReceiptAttached)text+='\n\nO comprovante segue em PDF anexo.';
 text=text.replace(/^Local alternativo:.*$/gmi,'').replace(/^Coorientador:[ \t]*$/gmi,'');

 text=withoutGenericProcessFooter(reservationDecision?text:applyProcessEmailGreeting(text,input.templateId,input.eventCode,Boolean(input.departmentUrl)));
 if(input.advisorApproval&&input.templateId==='email-reserva'&&input.departmentUrl)text=text.replace(/^Prezado Departamento,/,'Prezado orientador,');
 const actions=input.templateId==='email-reserva'&&input.departmentUrl?[{href:href+'?decision=accept',label:'Aceitar reserva'},{href:href+'?decision=decline',label:'Recusar reserva'}]:reservationDecision&&p.defesa.departmentResponse?.decision==='UNAVAILABLE'?[{href,label},{href:processLink(input.baseUrl,p.id,'cadastral'),label:p.defesa.defenseWeek?'Refazer reserva como orientador':'Refazer reserva',tone:'danger' as const}]:input.templateId==='email-entrega-repositorio'?[{href,label:'Acessar entrega no Repositório'},{href:processLink(input.baseUrl,p.id,'docs'),label:'Ver ata assinada'}]:undefined;
 if(closure)return finalDocumentsEmail({...input,subject,intro:text});
 const message=operationalEmailLayout({text,subject,href,label,studio:input.studio,templateId:variant,actions,guidanceLinks,actionLayout:reservationDecision&&p.defesa.departmentResponse?.decision==='UNAVAILABLE'?'stacked':undefined});
 if(actions&&input.templateId==='email-reserva')message.text=message.text.replace(`${label}: ${href}`,actions.map(action=>`${action.label}: ${action.href}`).join('\n'));
 if(actions&&reservationDecision)message.text+='\n\nRefazer reserva: '+processLink(input.baseUrl,p.id,'cadastral');
 return {subject,...message,bodyText:text};
}
