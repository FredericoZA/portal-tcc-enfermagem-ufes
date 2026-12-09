import { DEFAULT_INSTALLATION_PROFILE } from '../constants/installation';
import type { InstallationProfile } from '../types';
import { isEmailAddress } from './emailAddress';

export function advisorRegistrationEmailRule(profile: Pick<InstallationProfile, 'internalEmailDomains'>) {
  const domains = profile.internalEmailDomains.length
    ? profile.internalEmailDomains
    : DEFAULT_INSTALLATION_PROFILE.internalEmailDomains;
  const addresses = domains.map(domain => '@' + domain).join(' ou ');
  return {
    hint: `Use o e-mail institucional de docente (${addresses}). O orientador usará esse endereço para entrar no Portal.`,
    accepts(value: string) {
      const email = value.trim().toLowerCase();
      return isEmailAddress(email) && domains.includes(email.split('@')[1]);
    },
  };
}
