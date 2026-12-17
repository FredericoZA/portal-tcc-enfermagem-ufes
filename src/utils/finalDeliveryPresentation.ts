import type {ReservationReceiptSummary} from '../types/workflowOperations';
import type {DocumentType,ProcessData,ProcessDocument} from '../types';

export const administrativeDocumentLabels: Record<DocumentType, {title:string; signer:string; pending:string; generated:string}> = {
 CONVITE: {title:'Carta-convite da banca',signer:'Não necessária',pending:'Ainda não gerada',generated:'Carta-convite gerada'},
 ATA: {title:'Ata',signer:'Orientador, examinadores, autores e coorientador presente',pending:'Ainda não gerada',generated:'Ata gerada'},
 TERMO: {title:'Termo de autorização e publicação',signer:'Orientador e autores',pending:'Ainda não gerado',generated:'Termo gerado'},
 DECLARACAO: {title:'Declaração de participação na banca',signer:'Presidência da comissão',pending:'Ainda não gerada',generated:'Declaração gerada'},
};

export function publicationDeclined(process:Pick<ProcessData,'acervo'>):boolean{
 const delivery=process.acervo;
 const choice=delivery?.publicationChange;
 if(choice)return choice.status==='COMPLETED' && !choice.publishFullWork && !choice.publishExpandedAbstract
   && Boolean(choice.previousTermsDestroyedAt) && !delivery.publishFullWork && !delivery.publishExpandedAbstract;
 return Boolean(delivery?.submittedAt && !delivery.publishFullWork && !delivery.publishExpandedAbstract
   && !delivery.publicationWithdrawnAt && delivery.publicationState !== 'WITHDRAWN');
}
export function administrativeDocumentAvailability(process:Pick<ProcessData,'acervo'|'publicationDeclined'>,document:Pick<ProcessDocument,'type'|'status'|'driveDownloadUrl'|'versions'>,publicReadOnly=false):{publicationDeclined:boolean;available:boolean}{
 // Public file flags describe current access, not the author's consent (e.g. embargo).
 const declined=document.type==='TERMO' && document.status!=='ASSINADO'
   && (publicReadOnly ? process.publicationDeclined===true : publicationDeclined(process));
 const version=document.versions?.find(item=>item.isCurrent)||document.versions?.[0];
 return {publicationDeclined:declined,available:!declined&&Boolean(document.driveDownloadUrl||version?.driveDownloadUrl)&&(document.status==='DISPONIVEL'||document.status==='ASSINADO')};
}
export function documentCountLabel(count:number) {
  return count === 1 ? '1 documento' : `${count} documentos`;
}

export type AdministrativeDownloadOption = {type:string;title:string;detail:string} & (
  {receiptId:string} | {documentId:string}
);

export function administrativeDownloadOptions(
  process:Pick<ProcessData,'acervo'|'publicationDeclined'>,
  documents:readonly ProcessDocument[],
  receipts:readonly ReservationReceiptSummary[] = [],
  publicReadOnly=false,
) {
  const options:AdministrativeDownloadOption[] = receipts.map((receipt,index) => ({
    type:`RECEIPT:${receipt.id}`,receiptId:receipt.id,
    title:receipts.length === 1 ? 'Comprovante de reserva' : `Comprovante de reserva (${index+1}) · ${receipt.local}`,
    detail:receipt.decision === 'CONFIRMED' ? 'Reserva aceita' : 'Reserva indisponível',
  }));
  for (const type of Object.keys(administrativeDocumentLabels) as DocumentType[]) {
    const doc = documents.find(item => item.type === type);
    if (!doc || !administrativeDocumentAvailability(process,doc,publicReadOnly).available) continue;
    options.push({type,documentId:doc.id,title:administrativeDocumentLabels[type].title,detail:doc.status === 'ASSINADO' ? 'Assinado' : 'Disponível'});
  }
  return options;
}

export function finalDeliveryMessage(process:Pick<ProcessData,'status'|'acervo'|'signatureProviderPreferences'|'astenSignatureIntent'> & {workflowPending?:boolean},_automaticAsten=false):string{
 if(process.status==='CONCLUIDO')return 'Toda a documentação necessária foi entregue e o processo está concluído. Os documentos finais estão disponíveis em Documentos administrativos.';
 const requested=Boolean(process.acervo?.publishFullWork||process.acervo?.publishExpandedAbstract);
 if(process.workflowPending||process.astenSignatureIntent?.lastErrorCode)return 'Entrega salva. A geração ou o encaminhamento dos documentos está pendente; a comissão precisa resolver essa etapa. Acompanhe em Documentos administrativos.';
 if(!requested)return 'Entrega salva, sem necessidade de assinatura do Termo de Autorização. Acompanhe a declaração em Documentos administrativos.';
 return process.signatureProviderPreferences?.TERMO==='GOV_BR'
  ? 'Entrega salva. Em Documentos administrativos, abra Gov.br no Termo de Autorização para baixar o PDF. O orientador deve devolver o mesmo arquivo com todas as assinaturas.'
  : 'Entrega salva. Após a geração do termo, a ASTEN enviará por e-mail os links individuais de assinatura aos autores e ao orientador. Acompanhe em Documentos administrativos. Use o Gov.br apenas se a Asten falhar.';
}
