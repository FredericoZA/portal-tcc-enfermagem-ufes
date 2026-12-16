import type { ProcessData } from '../types';
import type { RegistrationAnswers } from '../types/operationalConfig';

export const REGISTRATION_CONTACT_FIELDS = [
  'ALUNO_1_EMAIL', 'ALUNO_2_EMAIL', 'ALUNO_3_EMAIL', 'ORIENTADOR_EMAIL', 'COORIENTADOR_EMAIL',
  'EXAMINADOR_2_EMAIL', 'EXAMINADOR_3_EMAIL',
] as const;
export type RegistrationContactField = typeof REGISTRATION_CONTACT_FIELDS[number];
export type RegistrationContactAddresses = Partial<Record<RegistrationContactField, string>>;
export type RegistrationContactChecks = Partial<Record<RegistrationContactField, {
  email: string;
  requestedAt: string;
  expiresAt: string;
  tokenDigest?: string;
  confirmedAt?: string;
  deliveryFailed?: boolean;
}>>;

const address = (value: unknown) => typeof value === 'string' ? value.trim().toLowerCase() : '';

export function draftContactAddresses(answers: RegistrationAnswers): RegistrationContactAddresses {
  return Object.fromEntries(REGISTRATION_CONTACT_FIELDS.filter(field =>
    (field !== 'ALUNO_2_EMAIL' || answers.TEM_ALUNO_2 === 'Sim') &&
    (field !== 'ALUNO_3_EMAIL' || (answers.TEM_ALUNO_2 === 'Sim' && answers.TEM_ALUNO_3 === 'Sim')) &&
    (field !== 'COORIENTADOR_EMAIL' || answers.TEM_COORIENTADOR === 'Sim'),
  ).map(field => [field, address(answers[field])]));
}

type Contacts = Pick<ProcessData, 'aluno1' | 'aluno2' | 'aluno3' | 'orientador' | 'coorientador' | 'banca'>;
export function processContactAddresses(process: Contacts): RegistrationContactAddresses {
  return {
    ALUNO_1_EMAIL: address(process.aluno1.email), ALUNO_2_EMAIL: address(process.aluno2?.email),
    ...(process.aluno3?{ALUNO_3_EMAIL:address(process.aluno3.email)}:{}),
    ORIENTADOR_EMAIL: address(process.orientador.email), COORIENTADOR_EMAIL: address(process.coorientador?.email),
    EXAMINADOR_2_EMAIL: address(process.banca.find(member => member.funcao === 'EXAMINER_2')?.email),
    EXAMINADOR_3_EMAIL: address(process.banca.find(member => member.funcao === 'EXAMINER_3')?.email),
  };
}

export function retainContactChecks(checks: RegistrationContactChecks | undefined, addresses: RegistrationContactAddresses): RegistrationContactChecks | undefined {
  if (!checks) return;
  return Object.fromEntries(REGISTRATION_CONTACT_FIELDS.filter(field =>
    checks[field]?.email && checks[field].email === addresses[field],
  ).map(field => [field, checks[field]]));
}

export function contactCheckLabel(check: RegistrationContactChecks[RegistrationContactField], email: string, now = Date.now()): string {
  if (!check || check.email !== address(email)) return 'Sem confirmação';
  if (check.confirmedAt) return 'E-mail confirmado';
  if (check.deliveryFailed) return 'Envio não confirmado';
  if (Date.parse(check.expiresAt) <= now) return 'Link expirado';
  return 'Aguardando confirmação';
}
