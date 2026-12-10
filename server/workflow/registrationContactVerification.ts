import {createHash, randomBytes} from 'node:crypto';
import {REGISTRATION_CONTACT_FIELDS, type RegistrationContactAddresses, type RegistrationContactChecks} from '../../src/utils/registrationContactVerification';

export const CONTACT_CONFIRMATION_PATH = '/api/registration/confirm-contact/';
export const CONTACT_RESEND_INTERVAL_MS = 5 * 60_000;
const CONTACT_LINK_TTL_MS = 24 * 60 * 60_000;
const digest = (token: string) => createHash('sha256').update(token).digest('hex');

export function prepareContactCheck(email: string, now = Date.now()) {
  const token = randomBytes(32).toString('base64url');
  return {token, check: {
    email, tokenDigest: digest(token), requestedAt: new Date(now).toISOString(),
    expiresAt: new Date(now + CONTACT_LINK_TTL_MS).toISOString(),
  }};
}

export function contactConfirmationDigest(token: string): string | undefined {
  return /^[A-Za-z0-9_-]{43}$/.test(token) ? digest(token) : undefined;
}

export function findContactCheck(checks: RegistrationContactChecks | undefined, addresses: RegistrationContactAddresses, tokenDigest: string, now = Date.now()) {
  for (const field of REGISTRATION_CONTACT_FIELDS) {
    const check = checks?.[field];
    if (check?.tokenDigest === tokenDigest && addresses[field] === check.email && Date.parse(check.expiresAt) > now) {
      return {field, check};
    }
  }
}

const confirmationMessages = {
  'already-confirmed': 'O e-mail já está confirmado.',
  confirmed: 'E-mail confirmado no Portal TCC.',
  expired: 'Este link expirou ou o endereço foi atualizado. Solicite um novo link a quem fez o cadastro.',
  'try-again': 'Não foi possível registrar a confirmação. Reabra o link e tente novamente.',
} as const;

export function contactConfirmationPage(result?: keyof typeof confirmationMessages) {
  const content = result ? `<p>${confirmationMessages[result]}</p>`
    : '<p>Confirme se este é o e-mail que você usa como participante de um TCC. Se você não reconhece o cadastro, pode fechar esta página.</p><form method="post"><button type="submit">Confirmar meu e-mail</button></form>';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Confirmação de e-mail | Portal TCC</title></head><body><main><h1>Confirmação de e-mail</h1>${content}</main></body></html>`;
}
