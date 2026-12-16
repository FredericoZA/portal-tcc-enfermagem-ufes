import type {GlobalSettings, ProcessData} from '../../src/types';
import {formatDateWithWeekday, formatDateTimeWithWeekday, formatTime24h} from '../../src/utils/formatters';
import {authorNames,joinAuthorNames} from '../../src/utils/personPresentation';
import {hasReservationReceiptTemplateFields} from '../../src/utils/reservationReceiptTemplateFields';
import {ensurePortalRenderFolder, readReferenceDocumentModelVersion} from '../integrations/googleWorkspace';
import {renderGoogleDriveTemplateToPdf} from '../integrations/googleDocsRenderer';
import {inspectPdfLayout} from '../workflow/documentQuality';
import {createReservationReceiptPdf} from './reservationReceipt';

export interface ReservationReceiptTemplate {
  templateId: string;
  contentSha256: string;
  version: number;
}

export function reservationReceiptTemplate(settings: GlobalSettings): ReservationReceiptTemplate | undefined {
  const model = settings.documentModels?.COMPROVANTES_RESERVA;
  if (!model || !/^[a-zA-Z0-9_-]{10,}$/.test(model.driveFileId)
      || /^(?:local_model_|test_drive_)/.test(model.driveFileId)
      || !model.contentSha256 || !/^[a-f0-9]{64}$/.test(model.contentSha256)
      || !hasReservationReceiptTemplateFields(model.variables)) return;
  return {templateId:model.driveFileId, contentSha256:model.contentSha256, version:model.activeVersion || 1};
}

export function reservationReceiptTemplateValues(process: ProcessData): Record<string, string> {
  const response = process.defesa.departmentResponse;
  if (!response) throw new Error('A decisão da reserva não está registrada.');
  const lines = (response.receiptBody || '').split('\n');
  const value = (label: string) => lines.find(line => line.startsWith(label + ': '))?.slice(label.length + 2);
  const authors = lines.filter(line => line.startsWith('Autor: ')).map(line => line.slice(7));
  return {
    PROTOCOLO: process.protocolo,
    TITULO: value('Título') || process.titulo,
    ALUNOS: joinAuthorNames(authors) || authorNames(process),
    RESERVA_RESULTADO: response.decision === 'CONFIRMED' ? 'Reserva confirmada' : 'Reserva recusada',
    DEFESA_LOCAL: response.local || value('Local') || process.defesa.local,
    DEFESA_DATA: formatDateWithWeekday(response.startAt),
    DEFESA_HORARIO: `${formatTime24h(response.startAt)} às ${formatTime24h(response.endAt)}`,
    RESPOSTA_REGISTRADA_EM: formatDateTimeWithWeekday(response.respondedAt),
    RESPONSAVEL_RESERVA: response.respondedBy,
  };
}

const googleReceiptPorts = {
  read: readReferenceDocumentModelVersion,
  folder: ensurePortalRenderFolder,
  render: renderGoogleDriveTemplateToPdf,
  inspect: inspectPdfLayout,
};

/** Render only an immutable published version, using facts from the answered reservation. */
export async function renderReservationReceiptTemplate(
  process: ProcessData, model: ReservationReceiptTemplate, accessToken: string, rootFolderId: string,
  ports = googleReceiptPorts,
): Promise<Buffer> {
  const replacements = reservationReceiptTemplateValues(process);
  const verifiedDocxBytes = await ports.read({type:'COMPROVANTES_RESERVA',rootFolderId,fileId:model.templateId,contentSha256:model.contentSha256,accessToken});
  const rendered = await ports.render({
    accessToken, templateUrlOrId:model.templateId, verifiedDocxBytes, replacements, reservationReceiptLayout:true,
    temporaryParentId:await ports.folder(accessToken,rootFolderId),
    outputName:`${process.protocolo}-comprovante.pdf`,
  });
  const requiredText = Object.values(replacements);
  if (rendered.unresolvedMarkers.length || rendered.replacementsChanged < requiredText.length
      || requiredText.some(value => !value.trim())) {
    throw new Error('O PDF do modelo não confirmou todas as informações da reserva.');
  }
  if (rendered.pdf.length > 16 * 1024 * 1024) throw new Error('O comprovante do modelo ultrapassa 16 MB.');
  // The Docs text editor does not flatten bodies with images or tables.
  // Verify the required values in the actual PDF, including for those models.
  const quality = await ports.inspect(rendered.pdf,{maximumPages:5,needsSignature:false,requiredText});
  if (!quality.pages || quality.issues.some(issue => issue.severity === 'ERROR' || issue.code === 'TEXT_OUTSIDE_PAGE')) throw new Error('O PDF do modelo não passou na conferência de leitura.');
  return rendered.pdf;
}

export async function renderReservationArchivePdf(
  process: ProcessData, model: ReservationReceiptTemplate, settings: GlobalSettings, accessToken: string, rootFolderId: string,
  render = renderReservationReceiptTemplate,
): Promise<{pdf: Buffer; source:'DOCX'|'CANONICAL';fallbackReason?:string}> {
  try {
    return {pdf:await render(process,model,accessToken,rootFolderId),source:'DOCX'};
  } catch(error) {
    const code=String((error as {code?:string})?.code||'');
    const fallbackReason=/^DOCUMENT_MODEL_(REQUIRED|UNPUBLISHED|CONTENT_CHANGED)$/.test(code)?code:'TEMPLATE_RENDER_FAILED';
    return {pdf:await createReservationReceiptPdf(process,settings),source:'CANONICAL',fallbackReason};
  }
}
