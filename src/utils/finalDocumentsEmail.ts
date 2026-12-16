import {embargoNotice} from './publicationDate';
import type {ProcessData} from '../types';
import {formatDateNumeric,formatTime24h} from './formatters';
import {invitedExaminers} from './invitationEmail';
import {authorNames,orderedAuthors} from './personPresentation';
import {processLink} from './processLink';
import {operationalEmailLayout} from './operationalEmailLayout';
import type {IntegrationStudioSettings} from '../types/integrationStudio';

export const FINAL_PROCESS_EMAIL_ID='email-conclusao';
export const isFinalDocumentsEmail=(eventCode='',templateId='')=>templateId===FINAL_PROCESS_EMAIL_ID||(!templateId&&eventCode==='PROCESS_COMPLETED');
export const PROCESS_CLOSURE_TEMPLATE=[
 FINAL_PROCESS_EMAIL_ID,'Encerramento do processo de TCC','{{ALUNO_1_EMAIL}}, {{ALUNO_2_EMAIL}}, {{ALUNO_3_EMAIL}}',
 '[Portal TCC] Processo concluído · <<PROTOCOLO>>',
 'Prezados participantes do TCC,\n\nA Comissão de Trabalho de Conclusão de Curso comunica o encerramento do processo <<PROTOCOLO>>.'
] as const;

function publicationDecision(a:ProcessData['acervo']){
 if(a?.publicationState==='WITHDRAWN')return 'A autorização de publicação foi retirada.';
 if(a?.publicationNotBefore&&(a.publishFullWork||a.publishExpandedAbstract)){
  const files=a.publishFullWork?(a.publishExpandedAbstract?'do trabalho completo e do resumo expandido':'do trabalho completo'):'do resumo expandido';
  return 'Publicação autorizada '+files+'. '+embargoNotice(a.publicationNotBefore);
 }
 if(a?.publishFullWork&&a.publishExpandedAbstract)return 'Foi autorizada a publicação do trabalho completo e do resumo expandido.';
 if(a?.publishFullWork)return 'Foi autorizada a publicação apenas do trabalho completo.';
 if(a?.publishExpandedAbstract)return 'Foi autorizada a publicação apenas do resumo expandido.';
 return 'A publicação do trabalho completo e do resumo expandido não foi autorizada.';
}

/** Only include facts recorded in the process. Never expose the opinion, addresses or private file links. */
function processClosureSummary(p:ProcessData){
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
 const history=[
  p.createdAt&&formatDateNumeric(p.createdAt)+' — '+(creator?creator.nome+' cadastrou o trabalho.':'Cadastro do trabalho.'),
  confirmedAt&&formatDateNumeric(confirmedAt)+' — Reserva do local confirmada.',
  d.invitationSentAt&&formatDateNumeric(d.invitationSentAt)+' — Convite encaminhado à banca.',
  d.startAt&&formatDateNumeric(d.startAt)+' — Defesa do trabalho'+(time?' às '+time:'')+(d.local?' · '+d.local:'')+'.',
  review?.resultadoLabel&&'Resultado registrado pela banca: '+review.resultadoLabel+'.',
  acervo?.submittedAt&&formatDateNumeric(acervo.submittedAt)+' — Entrega da versão final do trabalho.',
  (p.completedAt?formatDateNumeric(p.completedAt)+' — ':'')+'Documentação conferida e processo encerrado.',
 ].filter(Boolean).join('\n');
 return ['Trabalho: '+p.titulo,participants,history,publicationDecision(acervo),
  'Todos os documentos do processo estão disponíveis na aba Documentos administrativos do Portal, conforme as permissões de cada participante.',
  'Para orientadores, examinadores e coorientadores presentes na defesa\nA presidência da Comissão já assinou a declaração. No cartão “Declaração de participação na banca”, selecione “Baixar PDF”.',
  'Atenciosamente,\nComissão de Trabalho de Conclusão de Curso'].join('\n\n');
}

/** Shared by the Studio preview and the single group delivery. */
export function finalDocumentsEmail(input:{process:ProcessData;recipient:string;baseUrl:string;courseName:string;color?:string;studio?:Partial<IntegrationStudioSettings>;intro?:string;subject?:string}){
 const p=input.process;
 const subject=input.subject||PROCESS_CLOSURE_TEMPLATE[3].replace('<<PROTOCOLO>>',()=>p.protocolo);
 const intro=input.intro||PROCESS_CLOSURE_TEMPLATE[4].replace('<<PROTOCOLO>>',()=>p.protocolo);
 const bodyText=intro+'\n\n'+processClosureSummary(p);
 const studio=input.studio??{brandKit:{courseName:input.courseName,primaryColor:input.color} as IntegrationStudioSettings['brandKit']};
 const message=operationalEmailLayout({text:bodyText,subject,href:processLink(input.baseUrl,p.id,'docs'),label:'Consultar documentos administrativos',studio,templateId:FINAL_PROCESS_EMAIL_ID});
 return {subject,...message,bodyText};
}
