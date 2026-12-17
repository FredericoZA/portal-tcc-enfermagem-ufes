import type { ProcessData, SignatureJob } from '../src/types';

import {reconcileDeletedAstenEnvelope, type AstenDeletionPorts, type DeletionEnvelope} from './workflow/astenDeletion';

type RemovalPorts = {
  connect: () => Promise<Omit<AstenDeletionPorts,'persist'>>;
  persist: () => Promise<void>;
  assertCurrent: (job:SignatureJob) => void;
};

/** Remove only authorization PDFs pinned by the server-side consent request.
 * Keep job metadata for auditing and rejecting callbacks from obsolete envelopes. */
export async function destroyPreviousPublicationTerms(
  p: ProcessData,
  jobs: SignatureJob[],
  remove: (ids: string[]) => Promise<void>,
  ports?: RemovalPorts,
): Promise<void> {
  const request = p.acervo?.publicationChange;
  if (!request || request.status !== 'REVOKING_DRIVE' || request.revision !== p.dataRevision)
    throw Error('A exclusão do termo exige uma alteração confirmada de publicação.');
  const terms = jobs.filter(j => j.processId === p.id && j.documentType === 'TERMO'
    && request.previousTermJobIds.includes(j.id));
  const allowed = new Set([
    ...terms.flatMap(j => [j.driveSignedFileId, j.driveUnsignedFileId, j.govbrReview?.fileId]),
    ...(p.acervo.publicationAuthorizationFileIds || []),
  ].filter((id): id is string => Boolean(id)));
  const ids = [...new Set(request.previousTermFileIds || [...allowed])];
  const protectedIds = new Set([
    p.acervo.trabalhoCompletoFileId, p.acervo.resumoExpandidoFileId,
    ...jobs.filter(j => j.processId !== p.id || j.documentType !== 'TERMO')
      .flatMap(j => [j.driveSignedFileId, j.driveUnsignedFileId, j.govbrReview?.fileId]),
  ].filter(Boolean));
  if (ids.some(id => !allowed.has(id) || protectedIds.has(id)))
    throw Error('Há referências conflitantes no termo anterior. Nenhum arquivo foi excluído.');
  if (terms.length !== new Set(request.previousTermJobIds).size ||
      jobs.some(j => j.processId===p.id && j.documentType==='TERMO' && !terms.includes(j)))
    throw Error('A lista dos termos mudou durante a solicitação.');

  const outstanding = terms.filter(job => {
    if (job.provider !== 'ASTEN' || job.embargoReplacement?.purgedAt) return false;
    const id = job.providerEnvelopeId;
    const checkpoint = job.publicationTermRemoval;
    if (checkpoint && checkpoint.envelopeId !== id) throw Error('O envelope do termo mudou.');
    if (checkpoint?.purgedAt) return false;
    if (!id) {
      if (job.sentAt || job.providerDispatchState || (job.providerCreationState && job.providerCreationState !== 'PENDING')
          || ['SENDING','SENT','PARTIALLY_SIGNED','SIGNED','ARCHIVED','DRIVE_SYNC_PENDING'].includes(job.status))
        throw Error('A Asten precisa confirmar o identificador do termo anterior.');
      return false;
    }
    if (jobs.some(other => other !== job && other.providerEnvelopeId === id))
      throw Error('O envelope está vinculado a outro documento.');
    return true;
  });
  if (outstanding.length) {
    if (!ports) throw Error('A exclusão do termo aguarda a conexão com a Asten.');
    const provider = await ports.connect();
    for (const job of outstanding) {
      ports.assertCurrent(job);
      const envelope:DeletionEnvelope = {
        id:job.providerEnvelopeId!, repositoryId:job.providerRepositoryId, folderId:job.providerFolderId,
        hash:job.providerEnvelopeHash, state:'PENDING', purgeRequired:true,
        cancelRequestedAt:job.publicationTermRemoval?.cancelRequestedAt,
        purgeRequestedAt:job.publicationTermRemoval?.purgeRequestedAt,
      };
      await reconcileDeletedAstenEnvelope(envelope, {...provider, persist:async()=>{
        ports.assertCurrent(job);
        job.publicationTermRemoval = {
          envelopeId:envelope.id, cancelRequestedAt:envelope.cancelRequestedAt,
          purgeRequestedAt:envelope.purgeRequestedAt,
          ...(envelope.state==='PURGED' ? {purgedAt:new Date().toISOString()} : {}),
        };
        await ports.persist();
        ports.assertCurrent(job);
      }});
      if (envelope.state !== 'PURGED') throw Error(envelope.reason || 'Exclusão pendente na Asten.');
    }
  }
  for (const job of terms) ports?.assertCurrent(job);
  await remove(ids);
  for (const job of terms) {
    job.status = 'CANCELED';
    job.postArchivePending = false;
    job.driveSignedFileId = undefined;
    job.driveUnsignedFileId = undefined;
    job.govbrReview = undefined;
    job.driveSignedWebViewLink = undefined;
    job.artifactBase64 = undefined;
    job.updatedAt = new Date().toISOString();
    job.lastError = 'Termo excluído após alteração da autorização de publicação.';
  }
  p.acervo.publicationAuthorizationFileIds = [];
  request.previousTermsDestroyedAt = new Date().toISOString();
}
