import type { SignatureJob } from '../../src/types';
import { AstenAuthorizationRejectedError, assertAstenEnvelopeDestination, extractAstenEnvelopeIdentity, inferAstenJobStatus } from '../integrations/asten';

export function ataSignatureCompleted(job: SignatureJob): boolean {
  return ['SIGNED', 'ARCHIVED', 'DRIVE_SYNC_PENDING'].includes(job.status) || Boolean(job.driveSignedFileId);
}

export function assertAtaSignatureReadyToReopen(job: SignatureJob): void {
  if (job.provider !== 'ASTEN' || ataSignatureCompleted(job)) return;
  if (job.status === 'SENDING' || job.providerDispatchState === 'SENDING' || job.providerCreationState === 'CREATING') {
    throw new Error('A Asten está processando o envio desta ata. Aguarde e tente reabrir novamente.');
  }
  if (!job.providerEnvelopeId && (job.providerCreationState === 'UNCERTAIN' ||
    job.providerDispatchState === 'UNCERTAIN' || ['SENT', 'PARTIALLY_SIGNED'].includes(job.status))) {
    throw new Error('A Asten ainda precisa confirmar qual envelope pertence a esta ata. Solicite à comissão a conferência do envio.');
  }
}

type AstenAtaReopenPorts = {
  read: (id: string) => Promise<unknown>;
  cancel: (id: string) => Promise<unknown>;
  recordAttempt: () => Promise<void>;
  clearRejectedAttempt: () => Promise<void>;
};

// Allow the provider to settle, then recover if the request never reached it.
const cancellationRetryDelayMs = 60_000;
export async function settleAstenAtaForReopen(job: SignatureJob, ports: AstenAtaReopenPorts): Promise<'SIGNED' | 'ARCHIVED' | 'CANCELED' | 'EXPIRED'> {
  const envelopeId = job.providerEnvelopeId!;
  const read = async () => {
    const response = await ports.read(envelopeId);
    if (extractAstenEnvelopeIdentity(response).id !== envelopeId) {
      throw new Error('A Asten não confirmou o envelope desta ata.');
    }
    if (job.providerRepositoryId && job.providerFolderId) {
      assertAstenEnvelopeDestination(response, { envelopeId, repositoryId: job.providerRepositoryId, folderId: job.providerFolderId });
    }
    const result = response as { data?: unknown };
    const data = (result.data ?? result) as { Envelope?: { status?: unknown }; envelope?: { status?: unknown }; status?: unknown; statusEnvelope?: unknown };
    const status = Number(data.Envelope?.status ?? data.envelope?.status ?? data.statusEnvelope ?? data.status);
    if (status === 3 || status === 4) {
      return inferAstenJobStatus(response, job.status, envelopeId) === 'SIGNED' ? 'SIGNED' : 'ARCHIVED';
    }
    if (status === 5) return 'CANCELED';
    if (status === 6) return 'EXPIRED';
    if (status === 1 || status === 2) return 'OPEN';
    throw new Error('A Asten ainda não confirmou a situação da ata anterior.');
  };
  const initialStatus = await read();
  if (initialStatus !== 'OPEN') return initialStatus;
  const attemptedAt = Date.parse(job.ataReopenCancellationRequestedAt ?? '');
  if (!Number.isFinite(attemptedAt) || Date.now() - attemptedAt >= cancellationRetryDelayMs) {
    await ports.recordAttempt();
    // The provider may accept the cancel even if its response is interrupted.
    try {
      await ports.cancel(envelopeId);
    } catch (error) {
      if (error instanceof AstenAuthorizationRejectedError) {
        await ports.clearRejectedAttempt();
        throw error;
      }
    }
    const status = await read();
    if (status !== 'OPEN') return status;
  }
  throw new Error('A Asten ainda está confirmando o cancelamento da ata anterior. Tente reabrir novamente para atualizar a situação.');
}
