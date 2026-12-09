import type { AuthorizedStudent } from '../types';

export const ACCESS_EMAIL_LINKED_MESSAGE = 'Para alterar um e-mail vinculado a um TCC, corrija os dados do processo.';

export function canEditAccessListEmail(entry: Pick<AuthorizedStudent, 'origin' | 'processIds'>): boolean {
  return entry.origin !== 'TCC_FORM' && !entry.processIds?.length;
}
