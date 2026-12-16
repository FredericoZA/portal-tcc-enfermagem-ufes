import {embargoNotice,validPublicationDate} from './publicationDate';
import type {ProcessData} from '../types';
import {formatDateNumeric,formatTime24h} from './formatters';
import {invitedExaminers} from './invitationEmail';
import {authorNames,orderedAuthors} from './personPresentation';
import {processLink} from './processLink';
import {operationalEmailLayout,sectionItemText,type EmailSectionItem} from './operationalEmailLayout';
import type {IntegrationStudioSettings} from '../types/integrationStudio';

export type ClosureDates = Partial<Record<'ATA'|'TERMO'|'DECLARACAO',string>>;
export const FINAL_PROCESS_EMAIL_ID='email-conclusao';
export const isFinalDocumentsEmail=(eventCode='',templateId='')=>templateId===FINAL_PROCESS_EMAIL_ID||(!templateId&&eventCode==='PROCESS_COMPLETED');
export const PROCESS_CLOSURE_TEMPLATE=[
 FINAL_PROCESS_EMAIL_ID,'Encerramento do processo de TCC','{{ALUNO_1_EMAIL}}, {{ALUNO_2_EMAIL}}, {{ALUNO_3_EMAIL}}',
 '[Portal TCC] Processo concluído · <<PROTOCOLO>>',
 'Prezados participantes do TCC,\n\nA Comissão de Trabalho de Conclusão de Curso comunica o encerramento do processo <<PROTOCOLO>>.'
] as const;

function repositorySection(a:ProcessData['acervo']){
 if(!a || a.publicationState==='WITHDRAWN' || a.publicationWithdrawnAt)return;
 const {publishFullWork:full,publishExpandedAbstract:abstract,publicationNotBefore:date}=a;
 if(!full&&!abstract)return;
 const files=full ? (abstract?'do TCC e do resumo expandido':'do TCC') : 'do resumo expandido';
 const header='Repositório acadêmico\nFoi autorizada a publicação '+files+'.';
 const immediate='Acesso público autorizado sem embargo.';
 const items:EmailSectionItem[]=[];
 if(full){
  const access=date===undefined ? immediate : validPublicationDate(date)
   ? embargoNotice(date)
   : 'Acesso restrito até que a Comissão confira a data de liberação.';
  items.push({title:'TCC',detail:access,warning:date!==undefined});
 }
 if(abstract)items.push({title:'Resumo expandido',detail:immediate});
 return {header,items,label:full?'Consultar TCC':'Consultar resumo expandido'};
}

/** Only include facts recorded in the process. Never expose the opinion, addresses or private file links. */
function processClosureSummary(p:ProcessData,dates:ClosureDates={}){
 const {defesa:d,avaliacao:review,acervo}=p;
 const creator=orderedAuthors(p).find(a=>a.email.trim().toLowerCase()===p.createdByEmail?.trim().toLowerCase());
 const response=d.departmentResponse;
 const confirmedAt=d.localConfirmedAt||(response?.decision==='CONFIRMED'&&response.revision===(d.reservationRevision||0)?response.respondedAt:undefined);
 const examiners=invitedExaminers(p).map(person=>person.nome);
 const time=formatTime24h(d.startAt);
 const participants=[
  'Autoria: '+authorNames(p),
  'Orientação: '+p.orientador.nome,
  p.coorientador?.nome&&'Coorientação: '+p.coorientador.nome,
  examiners.length>0&&'Banca examinadora: '+examiners.join(' e '),
 ].filter(Boolean).join('\n');
 const dated=(at:string|undefined,event:string)=>(at?formatDateNumeric(at)+' — ':'')+event;
 const history=[
  p.createdAt&&formatDateNumeric(p.createdAt)+' — '+(creator?creator.nome+' cadastrou o trabalho.':'Cadastro do trabalho.'),
  confirmedAt&&formatDateNumeric(confirmedAt)+' — Reserva do local confirmada.',
  d.invitationSentAt&&formatDateNumeric(d.invitationSentAt)+' — Convite encaminhado à banca.',
  d.startAt&&formatDateNumeric(d.startAt)+' — Defesa do trabalho'+(time?' às '+time:'')+(d.local?' · '+d.local:'')+'.',
  review?.resultadoLabel&&dated(review.submittedAt,'Resultado registrado pela banca: '+review.resultadoLabel+'.'),
  dates.ATA&&dated(dates.ATA,'Ata assinada.'),
  acervo?.submittedAt&&formatDateNumeric(acervo.submittedAt)+' — Entrega da versão final do trabalho.',
  dates.TERMO&&(acervo?.publishFullWork||acervo?.publishExpandedAbstract)&&dated(dates.TERMO,'Termo de autorização e publicação assinado.'),
  dated(dates.DECLARACAO,'Declaração de participação na banca assinada pela presidência da Comissão.'),
  dated(p.completedAt,'Documentação conferida e processo encerrado.'),
 ].filter(Boolean).join('\n');
 const repository=repositorySection(acervo);
 const summary=['Trabalho: '+p.titulo,participants,'Histórico do processo\n'+history,repository?.header,...(repository?.items.map(sectionItemText)??[]),
  'Documentos Administrativos\nConsulte a ata, a declaração de participação na banca e os demais documentos disponíveis para o seu perfil.',
  'Para orientadores, examinadores e coorientadores presentes na defesa\nNo cartão “Declaração de participação na banca”, selecione “Baixar PDF”.',
  'Atenciosamente,\nComissão de Trabalho de Conclusão de Curso'].filter(Boolean).join('\n\n');
 return {summary,repository};
}

/** Shared by the Studio preview and the single group delivery. */
export function finalDocumentsEmail(input:{process:ProcessData;closureDates?:ClosureDates;recipient:string;baseUrl:string;courseName:string;color?:string;studio?:Partial<IntegrationStudioSettings>;intro?:string;subject?:string}){
 const p=input.process;
 const subject=input.subject||PROCESS_CLOSURE_TEMPLATE[3].replace('<<PROTOCOLO>>',()=>p.protocolo);
 const intro=input.intro||PROCESS_CLOSURE_TEMPLATE[4].replace('<<PROTOCOLO>>',()=>p.protocolo);
 const {summary,repository}=processClosureSummary(p,input.closureDates);
 const bodyText=intro+'\n\n'+summary;
 const studio=input.studio??{brandKit:{courseName:input.courseName,primaryColor:input.color} as IntegrationStudioSettings['brandKit']};
 const message=operationalEmailLayout({
  text:bodyText,subject,studio,templateId:FINAL_PROCESS_EMAIL_ID,
  sectionAction:repository && {after:repository.header,href:processLink(input.baseUrl,p.id,'acervo'),label:repository.label,items:repository.items},
  href:processLink(input.baseUrl,p.id,'docs'),label:'Consultar Documentos Administrativos',
 });
 return {subject,...message,bodyText};
}
