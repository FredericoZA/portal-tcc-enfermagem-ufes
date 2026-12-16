import type { ProcessData, SignatureJob } from '../../src/types';
import type { EmailDeliveryRecord } from '../../src/types/automation';
import { finalProcessEmailKey } from '../../src/utils/consolidatedEmailNotifications';
import { signatureDocumentRevision } from '../../src/utils/documentSignatureState';
import { FINAL_PROCESS_EMAIL_ID, type ClosureDates } from '../../src/utils/finalDocumentsEmail';
import { latestSignature } from './gates';

// The academic state releases the existing PROCESS_COMPLETED event. Its email is
// still pending until the delivery journal confirms the original group message.
export function beginProcessClosure(process: ProcessData, now: string) {
  if (process.status === 'CONCLUIDO' && process.etapaAtual === 'CONCLUIDO') return;
  process.closureEmailPending = true;
  process.etapaAtual = 'CONCLUIDO';
  process.status = 'CONCLUIDO';
  process.completedAt ||= now;
  process.updatedAt = now;
}

export function confirmClosureEmail(process: ProcessData, record: EmailDeliveryRecord) {
  if (!process.closureEmailPending || process.status !== 'CONCLUIDO' || record.processId !== process.id ||
      record.templateId !== FINAL_PROCESS_EMAIL_ID || record.status !== 'ACCEPTED_BY_GMAIL' ||
      record.communicationCopy || record.idempotencyKey !== finalProcessEmailKey(process) ||
      record.sourceDataRevision !== process.dataRevision) return;
  delete process.closureEmailPending;
  process.updatedAt = new Date().toISOString();
}

// Use only the dates of verified final documents. Never pass envelopes, signer
// addresses or Drive identifiers to the template.
export function closureDates(process: ProcessData, jobs: SignatureJob[]): ClosureDates {
  const dates: ClosureDates = {};
  for (const type of ['ATA','TERMO','DECLARACAO'] as const) {
    const job = latestSignature(process, jobs, type);
    if (job?.status !== 'ARCHIVED' || !job.driveSignedFileId) continue;
    if (type === 'ATA' ? process.avaliacao.documentRevision !== undefined && job.sourceDataRevision !== process.avaliacao.documentRevision
      : job.sourceDataRevision !== signatureDocumentRevision(process, type)) continue;
    const signed = job.signers?.map(s => s.signedAt).filter((at): at is string => !!at && Number.isFinite(Date.parse(at)));
    const date = signed?.length && signed.length === job.signers.length
      ? signed.sort((a,b) => Date.parse(b) - Date.parse(a))[0] : job.signedAt;
    if (date && Number.isFinite(Date.parse(date))) dates[type] = date;
  }
  return dates;
}
