import type { ProcessData, SignatureJob } from '../types';
import { currentAtaArchived, signatureDocumentRevision } from './documentSignatureState';
import { currentDocumentSignatureJob } from './signatureRecipientPresentation';

export function unsignedAtaPreviewSource(process: ProcessData, jobs: SignatureJob[]) {
  if (process.legacyRecord || process.avaliacao.status !== 'CONCLUIDO'
    || process.status === 'CONCLUIDO' || process.acervo?.submittedAt
    || currentAtaArchived(process, jobs)) return;

  const revision = signatureDocumentRevision(process, 'ATA');
  const prepared = currentDocumentSignatureJob(process.id, 'ATA', revision, undefined,
    jobs.filter(job => job.driveUnsignedFileId && job.contentSha256));
  if (prepared?.driveUnsignedFileId && prepared.contentSha256) {
    return { kind: 'signature-pdf' as const, fileId: prepared.driveUnsignedFileId, sha256: prepared.contentSha256, job: prepared };
  }
  if (process.avaliacao.reviewedAta?.fileId) {
    return { kind: 'reviewed-copy' as const, fileId: process.avaliacao.reviewedAta.fileId };
  }
}
