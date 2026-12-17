import {publicationDateError,publicationDue} from '../../src/utils/publicationDate';
import type { ProcessData, SignatureJob } from '../../src/types';
import type { PublicationChoice, PublicationChoiceView } from '../../src/types/publicationChoice';
import { publicFileAuthorized } from './publicationAccess';
import { signatureDocumentRevision } from '../../src/utils/documentSignatureState';

// Capture the synchronized Drive publication before editing clears its references.
// A choice or an unsigned term alone is not evidence of prior public access.
function previouslyPublic(p: ProcessData, jobs: SignatureJob[]) {
  const a = p.acervo;
  const change = a?.publicationChange;
  if (change && change.status !== 'COMPLETED') return change.previouslyPublic;
  const fullWork = publicFileAuthorized(p,jobs,'trabalho-completo');
  const expandedAbstract = publicFileAuthorized(p,jobs,'resumo-expandido');
  if (fullWork || expandedAbstract) return { fullWork, expandedAbstract };
}

export function publicationChoiceView(process: ProcessData, viewerEmail?: string, administrative = false, jobs: SignatureJob[] = []): PublicationChoiceView {
  const a = process.acervo,
    request = a?.publicationChange;
  return {
    revision: process.dataRevision,
    previouslyPublic: previouslyPublic(process,jobs),
    ...(request?.publicationNotBefore||a?.publicationNotBefore?{publicationNotBefore:request?.publicationNotBefore??a?.publicationNotBefore}:{}),
    availableFullWork: Boolean(a?.trabalhoCompletoFileId),
    availableExpandedAbstract: Boolean(a?.resumoExpandidoFileId),
    publishFullWork: request?.publishFullWork ?? a?.publishFullWork ?? false,
    publishExpandedAbstract: request?.publishExpandedAbstract ?? a?.publishExpandedAbstract ?? false,
    ...(request
      ? {
          request: {
            id: request.id,
            status: request.status,
            requestedAt: request.requestedAt,
            completedAt: request.completedAt,
            lastError: request.lastError,
            canRetry: (request.requestedBy === viewerEmail || administrative) && request.status !== 'COMPLETED',
          },
        }
      : {}),
  };
}
export function authorMayChangePublication(
  p: ProcessData,
  email: string,
  hasAccess: boolean,
  master = false,
): boolean {
  const same = (other?: string) =>
    Boolean(other && other.trim().toLowerCase() === email.trim().toLowerCase());
  return (
    hasAccess &&
    p.status === 'CONCLUIDO' &&
    Boolean(p.acervo?.submittedAt) &&
    !p.legacyRecord && !master &&
    (same(p.aluno1.email) || same(p.aluno2?.email) || same(p.aluno3?.email))
  );
}
export function beginPublicationChoice(
  p: ProcessData,
  choice: PublicationChoice,
  jobs: SignatureJob[],
  actor: string,
  id: string,
  now: string,
  editing = false,
  administrative = false,
): ProcessData {
  if (!p.acervo?.submittedAt || p.status !== 'CONCLUIDO')
    throw Error('A alteração da publicação é disponibilizada após a conclusão do processo.');
  if (typeof choice.publishFullWork !== 'boolean' || typeof choice.publishExpandedAbstract !== 'boolean')
    throw Error('Informe a escolha de publicação de cada arquivo.');
  if (
    (choice.publishFullWork && !p.acervo.trabalhoCompletoFileId) ||
    (choice.publishExpandedAbstract && !p.acervo.resumoExpandidoFileId)
  )
    throw Error('O arquivo solicitado não está arquivado no processo.');
  // Opening the file editor only revokes access. The saved date can already
  // have passed. Validate the new authorization when the edited choice is sent.
  const error=editing?undefined:publicationDateError(choice.publicationNotBefore,choice.publishFullWork,new Date(now));
  if(error)throw Error(error);
  if(p.legacyRecord&&choice.publicationNotBefore)throw Error('O agendamento está disponível para TCCs do fluxo atual.');
  const previous = p.acervo.publicationChange;
  const pending = previous && previous.status !== 'COMPLETED' ? previous : undefined;
  // Any author may narrow an outstanding choice, including another author's
  // request. A pending signature must never prevent withdrawal of consent.
  if (
    pending &&
    pending.status !== 'EDITING' &&
    !editing &&
    ((pending.publicationNotBefore&&!publicationDue(pending.publicationNotBefore,new Date(now))&&choice.publishFullWork&&
       (!choice.publicationNotBefore||choice.publicationNotBefore<pending.publicationNotBefore))||
     (choice.publishFullWork && !pending.publishFullWork) ||
      (choice.publishExpandedAbstract && !pending.publishExpandedAbstract))
  )
    throw Error(
      'Aguarde a solicitação em andamento para ampliar a publicação. Você pode restringi-la agora.',
    );
  if (
    !editing &&
    pending?.status !== 'EDITING' &&
    (pending?.publicationNotBefore??p.acervo.publicationNotBefore)===choice.publicationNotBefore &&
    Boolean(pending?.publishFullWork ?? p.acervo.publishFullWork) === choice.publishFullWork &&
    Boolean(pending?.publishExpandedAbstract ?? p.acervo.publishExpandedAbstract) ===
      choice.publishExpandedAbstract
  )
    throw Error('A escolha informada já corresponde à publicação atual.');
  const terms = jobs.filter((j) => j.processId === p.id && j.documentType === 'TERMO');
  const previousTermFileIds = [...new Set([
    ...terms.flatMap((j) => [j.driveSignedFileId, j.driveUnsignedFileId, j.govbrReview?.fileId]),
    ...(p.acervo.publicationAuthorizationFileIds || []),
    ...(!pending?.previousTermsDestroyedAt ? pending?.previousTermFileIds || [] : []),
  ].filter((v): v is string => Boolean(v)))];
  if (previousTermFileIds.some(id => [p.acervo.trabalhoCompletoFileId, p.acervo.resumoExpandidoFileId].includes(id)))
    throw Error('O termo está vinculado a um PDF acadêmico. Confira o arquivo antes de continuar.');
  const revokeFileIds = [
    ...(pending?.revokeFileIds || []),
    p.acervo.trabalhoCompletoFileId,
    p.acervo.resumoExpandidoFileId,
    p.acervo.publicFullWorkFileId,
    p.acervo.publicExpandedAbstractFileId,
    ...terms.flatMap((j) => [j.driveSignedFileId, j.driveUnsignedFileId, j.govbrReview?.fileId]),
    ...(p.acervo.publicationAuthorizationFileIds || []),
  ].filter((v): v is string => Boolean(v));
  return {
    ...p,
    dataRevision: p.dataRevision + 1,
    updatedAt: now,
    acervo: {
      ...p.acervo,
      declarationDataRevision: p.acervo.declarationDataRevision ?? signatureDocumentRevision(p, 'DECLARACAO'),
      publishFullWork: false,
      publishExpandedAbstract: false,
      isPublic: false,
      publicationNotBefore:undefined,
      authorizationConfirmedAt: undefined,
      publicationState: 'WITHDRAWN',
      publicationWithdrawnAt: now,
      publicationWithdrawnBy: actor,
      publicationWithdrawalReason: administrative ? 'Alteração registrada pelo usuário Master.' : 'Alteração solicitada pelo autor autenticado.',
      publicationSyncedAt: undefined,
      publicFullWorkFileId: undefined,
      publicFullWorkFileUrl: undefined,
      publicExpandedAbstractFileId: undefined,
      publicExpandedAbstractFileUrl: undefined,
      publicationChange: {
        id,
        publishFullWork: choice.publishFullWork,
        publishExpandedAbstract: choice.publishExpandedAbstract,
        ...(choice.publicationNotBefore ? {publicationNotBefore: choice.publicationNotBefore} : {}),
        previouslyPublic: previouslyPublic(p,jobs),
        requestedBy: actor,
        requestedAt: now,
        revision: p.dataRevision + 1,
        status: 'REVOKING_DRIVE',
        previousTermJobIds: terms.map((j) => j.id),
        previousTermFileIds,
        revokeFileIds: [...new Set(revokeFileIds)],
      },
    },
  };
}
export function assertRenewedPublicationSigners(p: ProcessData, job: Pick<SignatureJob, 'signers'>): void {
  const required = [p.aluno1.email, p.aluno2?.email,p.aluno3?.email, p.orientador.email]
    .filter((v): v is string => Boolean(v))
    .map((v) => v.trim().toLowerCase());
  if (required.some((email) => !job.signers.some((s) => s.email.trim().toLowerCase() === email)))
    throw Error('O novo termo exige a assinatura de todos os autores e do orientador.');
}
export function finishPublicationRevocation(p: ProcessData, now: string): void {
  const a = p.acervo,
    request = a?.publicationChange;
  if (!a || !request || request.revision !== p.dataRevision || request.status !== 'REVOKING_DRIVE')
    throw Error('Solicitação de publicação desatualizada.');
  const publish = request.publishFullWork || request.publishExpandedAbstract;
  if (publish) p.signatureProviderPreferences = {...p.signatureProviderPreferences, TERMO:'ASTEN'};
  a.publicationNotBefore = request.publishFullWork?request.publicationNotBefore:undefined;
  a.publishFullWork = request.publishFullWork;
  a.publishExpandedAbstract = request.publishExpandedAbstract;
  a.authorizationConfirmedAt = publish ? request.requestedAt : undefined;
  a.publicationRequestedAt = publish ? request.requestedAt : undefined;
  a.publicationWithdrawnAt = publish ? undefined : request.requestedAt;
  a.publicationState = publish ? 'PENDING_SYNC' : 'WITHDRAWN';
  request.status = publish ? 'AWAITING_SIGNATURE' : 'COMPLETED';
  request.lastError = undefined;
  if (!publish) request.completedAt = now;
}
