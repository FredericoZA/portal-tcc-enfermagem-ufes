import { DEFAULT_INSTALLATION_PROFILE } from '../constants/installation';
import type { InstallationProfile } from '../types';
import type { RegistrationAnswers } from '../types/operationalConfig';
import { advisorRegistrationEmailRule } from './advisorRegistrationEmail';
import { studentRegistrationEmailAllowed } from './studentRegistrationEmail';

export const ACTIVE_FACULTY_PREFIXES = ['COORIENTADOR', 'EXAMINADOR_2', 'EXAMINADOR_3'] as const;
type ActiveFacultyPrefix = typeof ACTIVE_FACULTY_PREFIXES[number];
export const activeFacultyField = (prefix: ActiveFacultyPrefix) => `${prefix}_DOCENTE_ATIVO` as const;
export const isActiveFacultyField = (fieldKey: string) => ACTIVE_FACULTY_PREFIXES.some(prefix => activeFacultyField(prefix) === fieldKey);

export function registrationInstitutionalEmailRule(fieldKey: string, profile: InstallationProfile) {
  if (fieldKey === 'ALUNO_1_EMAIL' || fieldKey === 'ALUNO_2_EMAIL' || fieldKey === 'ALUNO_3_EMAIL') {
    const domains = profile.studentEmailDomains.length ? profile.studentEmailDomains : DEFAULT_INSTALLATION_PROFILE.studentEmailDomains;
    return {
      code: 'STUDENT_EMAIL_NOT_ALLOWED',
      hint: `Informe o e-mail institucional de estudante (${domains.map(domain => '@' + domain).join(' ou ')}).`,
      accepts(value: string) {
        return studentRegistrationEmailAllowed(value) && domains.includes(value.trim().toLowerCase().split('@')[1]);
      },
    };
  }
  if (fieldKey === 'ORIENTADOR_EMAIL') return { ...advisorRegistrationEmailRule(profile), code: 'ADVISOR_EMAIL_NOT_ALLOWED' };
}

export function registrationFacultyEmailHint(fieldKey: string, answers: RegistrationAnswers, profile: InstallationProfile) {
  const faculty = ACTIVE_FACULTY_PREFIXES.find(prefix => `${prefix}_EMAIL` === fieldKey);
  if (!faculty || answers[activeFacultyField(faculty)] === 'Não') return;

  const domains = profile.internalEmailDomains.length ? profile.internalEmailDomains : DEFAULT_INSTALLATION_PROFILE.internalEmailDomains;
  const addresses = domains.map(domain => '@' + domain).join(' ou ');
  return `Se for docente em atividade na ${profile.institutionAcronym}, prefira o e-mail institucional (${addresses}).`;
}
