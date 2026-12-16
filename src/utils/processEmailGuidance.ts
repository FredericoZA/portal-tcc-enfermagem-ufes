import {reservationEmailInstructions} from './reservationRequestEmail';
import {isManagedDefenseLocation} from './reservationLocation';
import type {ProcessData} from '../types';
import {type ProcessSection} from './processLink';

export const PROCESS_EMAIL_GUIDANCE_TITLE='ORIENTAÇÕES DO PROCESSO';
export const ADVISOR_DEFENSE_DAY_GUIDANCE='Orientador: no dia da defesa, abra o TCC no Portal e acesse a aba Conceito e Ata. Preencha o conceito e o parecer da banca, confira a prévia e clique em Registrar conceito e ata e ir para documentos. Lance a nota e a frequência no Portal do Professor.';
export const ATA_SIGNATURE_EMAIL_GUIDANCE='Assinatura da ata: a ASTEN envia por e-mail o link individual de assinatura. Como alternativa, use Gov.br em Documentos administrativos.';
export function emailProcessSection(eventCode:string,templateId:string,advisor=false):ProcessSection{
 const event=eventCode.toUpperCase();
 if(templateId==='email-entrega-repositorio')return 'acervo';
 if(templateId==='email-reserva'||templateId==='email-instrucoes-cadastro'||templateId==='email-confirmacao'||event==='TCC_CREATED')return 'cadastral';
 if(['LOCATION_CONFIRMED','INVITATION_SENT','PROCESS_COMPLETED','PUBLICATION_CLEARED','EVALUATION_SUBMITTED','SIGNATURE_REQUESTED','SIGNATURE_COMPLETED','REPOSITORY_SUBMITTED'].includes(event)||['email-convite','email-conclusao','email-encerramento'].includes(templateId))return 'docs';
 return advisor?'avaliacao':'docs';
}

/** Every participant receives the next actions and authenticated links for this TCC. */
export function processEmailGuidance(process:Pick<ProcessData,'id'|'protocolo'|'etapaAtual'> & Partial<Pick<ProcessData,'defesa'>>,baseUrl:string,eventCode='',templateId='',recipient='',advisorApproval?:boolean):string {
 const event=eventCode.toUpperCase();
 const local=process.defesa?.local?.trim();
 const authority=advisorApproval===true?'orientador':advisorApproval===false?'departamento':local?(isManagedDefenseLocation(local)?'departamento':'orientador'):'responsável pelo local';
 const reservationNotice=templateId!=='email-entrega-repositorio'&&(templateId==='email-reserva'||templateId==='email-instrucoes-cadastro'||(event==='TCC_CREATED'&&!['email-convite','email-confirmacao'].includes(templateId)));
 const termAfterDelivery='Havendo publicação autorizada, a ASTEN enviará por e-mail o link individual para assinatura do Termo de Autorização a cada autor e ao orientador. Se preferirem assinar pelo Gov.br, acessem Documentos administrativos e selecionem Gov.br no cartão do termo.';
 const concise=templateId==='email-conclusao'||event==='PROCESS_COMPLETED'?['Consulte a aba Documentos administrativos. Os membros da banca podem baixar a declaração de participação assinada.']:
 templateId==='email-termo-assinado'?['Abra Documentos administrativos para consultar o Termo de Autorização assinado.']:
 templateId==='email-confirmacao'?['Autores: confiram a data, o horário e o local em Dados do processo.',ADVISOR_DEFENSE_DAY_GUIDANCE,ATA_SIGNATURE_EMAIL_GUIDANCE]:
templateId==='email-reserva'?reservationEmailInstructions():
templateId==='email-entrega-repositorio'?[`Autores:\n• Na aba Repositório acadêmico, preencham o resumo e as palavras-chave, enviem os PDFs finais e escolham quais arquivos autorizam publicar.\n• Confirmem a entrega. ${termAfterDelivery}`,'Observação: a entrega pode ser feita por qualquer um dos autores.','Orientador: acompanhe a entrega. Se optarem pelo Gov.br, reúna as assinaturas dos autores e a sua no mesmo PDF e devolva o arquivo completo pelo Portal.']:
 reservationNotice?[`Autores e orientador: aguardem a resposta do ${authority}, que será encaminhada automaticamente por e-mail.`]:
 event==='EVALUATION_SUBMITTED'?['Orientador, examinadores e autores: a ata exige a assinatura do orientador, dos dois examinadores, de cada aluno autor e do coorientador que participou da sessão. A ASTEN envia automaticamente os links de assinatura por e-mail.','• ASTEN: abram o link individual recebido por e-mail para assinar.\n• Gov.br: se preferirem, acessem a opção Gov.br no cartão da ata em Documentos administrativos. Todos os signatários indicados assinam o mesmo PDF, e o orientador devolve o arquivo completo.','Autores: assinem a ata e aguardem todas as assinaturas e o arquivamento para entregar a versão final.']:
 event==='REPOSITORY_SUBMITTED'||templateId==='email-assinatura-termo'?['Autores e orientador: havendo publicação autorizada, a ASTEN envia automaticamente por e-mail o link de assinatura do Termo de Autorização.','• ASTEN: abram o link individual recebido por e-mail. Cada autor e o orientador assinam no mesmo nível.\n• Gov.br: se preferirem, em Documentos administrativos, abram Gov.br no cartão do termo, baixem o documento e assinem o mesmo PDF. O orientador reúne todas as assinaturas e devolve esse único arquivo completo.']:
 event==='PUBLICATION_CLEARED'||templateId==='email-assinatura-declaracao'?['Presidência: assine a declaração de participação na banca pelo link enviado automaticamente por e-mail pela ASTEN.','Se preferir assinar pelo Gov.br, abra Documentos administrativos, selecione Gov.br no cartão da declaração, baixe o PDF e devolva o arquivo assinado.']:
 event==='SIGNATURE_REQUESTED'?['Responsável pela assinatura: abra o link que a ASTEN envia automaticamente por e-mail. Acompanhe o andamento do documento em Documentos administrativos.','Se preferir assinar pelo Gov.br, selecione Gov.br no cartão do documento, baixe o PDF e assine. O orientador devolve a ata e o termo com todas as assinaturas exigidas. A presidência devolve a declaração.']:
 event==='INVITATION_SENT'||templateId==='email-convite'?['Examinadores: usem o botão acima para abrir a aba Documentos administrativos e consultar a carta-convite. Se o Portal pedir login, usem o código enviado ao e-mail cadastrado. Após o login, a aba abre automaticamente.',ADVISOR_DEFENSE_DAY_GUIDANCE,ATA_SIGNATURE_EMAIL_GUIDANCE]:
 event==='LOCATION_CONFIRMED'?['Autores: confiram o agendamento e a carta-convite em Documentos administrativos.',ADVISOR_DEFENSE_DAY_GUIDANCE,ATA_SIGNATURE_EMAIL_GUIDANCE]:
 event==='SIGNATURE_COMPLETED'&&process.etapaAtual==='REPOSITORIO'?['Autores: a ata assinada foi arquivada. Acessem a aba Repositório acadêmico para enviar os arquivos finais e informar as opções de publicação.',termAfterDelivery,'Orientador: acompanhe os ajustes e a entrega final.']:
 event==='SIGNATURE_COMPLETED'?['A assinatura foi registrada. Consulte os documentos no processo do TCC, pelo Portal.']:
 ['Autores: confiram os dados e as pendências em Dados do processo.','Orientador: acompanhe o trabalho e registre o conceito e o parecer em Conceito e Ata quando a etapa estiver liberada.'];
 return `${PROCESS_EMAIL_GUIDANCE_TITLE}\n\n${concise.join('\n\n')}`;
}

export function withProcessEmailGuidance(message:{text:string;html?:string},guidance:string):{text:string;html?:string}{
 const escape=(value:string)=>value.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
 const html=guidance.split('\n\n').map(part=>escape(part).replace(/https?:\/\/[^\s<)]+/g,url=>`<a href="${url}">${url}</a>`).replaceAll('\n','<br>')).join('<br><br>');
 return {text:message.text.includes(PROCESS_EMAIL_GUIDANCE_TITLE)?message.text:`${message.text}\n\n${guidance}`, ...(message.html?{html:message.html.includes(PROCESS_EMAIL_GUIDANCE_TITLE)?message.html.replace(escape(guidance),html):`${message.html}<section aria-label="Orientações">${html}</section>`}:{})};
}
