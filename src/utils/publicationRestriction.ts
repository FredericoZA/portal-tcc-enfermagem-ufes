import type { PublicationChoice, PublicationChoiceRequest, PublicFiles } from '../types/publicationChoice';
import { publicationDue, validPublicationDate } from './publicationDate';

export const priorAccessHeading = 'Atenção — acesso público anterior';

export function publicationRestriction(before: PublicFiles | undefined, choice: PublicationChoice, at = new Date()) {
  const work = before?.fullWork && (!choice.publishFullWork ||
    (validPublicationDate(choice.publicationNotBefore) && !publicationDue(choice.publicationNotBefore, at)));
  const abstract = before?.expandedAbstract && !choice.publishExpandedAbstract;
  if (!work && !abstract) return;
  const subject = work && abstract ? 'O TCC e o resumo expandido estavam disponíveis'
    : work ? 'O TCC estava disponível' : 'O resumo expandido estava disponível';
  return {
    heading: priorAccessHeading,
    text: subject + ' para acesso público antes desta alteração. A restrição vale para novos acessos. O Portal não pode verificar se terceiros fizeram cópias nesse período nem recolher cópias já obtidas.',
  };
}

// Keep the notice stable even after a scheduled embargo expires.
export function recordedRestriction(request?: PublicationChoiceRequest) {
  if (!request || request.status === 'REVOKING_DRIVE' || request.status === 'EDITING') return;
  return publicationRestriction(request.previouslyPublic, request, new Date(request.requestedAt));
}
