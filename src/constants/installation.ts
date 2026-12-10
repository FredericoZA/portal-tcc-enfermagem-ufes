import type { InstallationProfile, PortalFeatureFlag } from '../types';

/**
 * Instalação oficial do Portal TCC da Enfermagem/UFES.
 * A identidade institucional é fixa nesta implantação; outras instituições que
 * reutilizem o código devem substituir estes valores na própria instalação.
 */
export const DEFAULT_INSTALLATION_PROFILE: InstallationProfile = {
  installationId: 'ufes-enfermagem',
  portalName: 'Portal TCC Enfermagem UFES',
  institutionName: 'Universidade Federal do Espírito Santo',
  institutionAcronym: 'UFES',
  courseName: 'Curso de Graduação em Enfermagem e Obstetrícia',
  courseAcronym: 'ENF',
  departmentName: 'Departamento de Enfermagem / Centro de Ciências da Saúde',
  campusName: 'Campus de Maruípe',
  city: 'Vitória/ES',
  countryCode: 'BR',
  locale: 'pt-BR',
  studentEmailDomains: ['edu.ufes.br'],
  internalEmailDomains: ['ufes.br'],
  protocolPrefix: 'TCC',
  driveRootFolderName: 'Portal de TCC',
  defaultInstitutionName: 'Universidade Federal do Espírito Santo',
  // Este valor é apenas fallback técnico. A escolha real ocorre no formulário
  // entre os locais publicados pelo Master.
  defaultDefenseLocation: 'Auditório do Prédio do Departamento de Enfermagem - CCS/UFES'
};

export const DEFENSE_LOCATION_CATALOG = [
  {
    label: 'Auditório do Prédio do Departamento de Enfermagem - CCS UFES',
    department: true,
    aliases: ['Auditório', 'Auditório do CCS UFES', 'Auditório do Departamento de Enfermagem', 'Auditório do Departamento de Enfermagem CCS UFES', 'Auditório do Prédio do Departamento de Enfermagem'],
  },
  {
    label: 'Sala de Reuniões do Prédio do Departamento de Enfermagem - CCS UFES',
    department: true,
    aliases: ['Sala de reuniões', 'Sala de reuniões do Departamento de Enfermagem', 'Sala de reuniões do Departamento de Enfermagem CCS UFES', 'Sala de reuniões do Prédio do Departamento de Enfermagem'],
  },
  {
    label: 'Sala de Aula 2 do Prédio do Departamento de Enfermagem - CCS UFES',
    department: false,
    aliases: ['Sala 2', 'Sala de aula 2', 'Sala 2 do Departamento de Enfermagem', 'Sala 2 do Prédio do Departamento de Enfermagem CCS UFES'],
  },
  {
    label: 'LabEP do Programa de Pós-Graduação em Saúde Coletiva - PPGASC CCS UFES',
    department: false,
    aliases: ['LabEP', 'Labepi', 'LabEP - Departamento de Enfermagem', 'Labepi - Departamento de Enfermagem'],
  },
  {
    label: 'Auditório do Programa de Pós-Graduação em Saúde Coletiva - PPGASC CCS UFES',
    department: false,
    aliases: ['Auditório PPGSC', 'Auditório PPGASC', 'Auditório Pepe Gasque', 'Auditório Pepe Gasque CCS UFES', 'Auditório do Pepe Gasque'],
  },
  {
    label: 'Laboratório de Informática',
    department: false,
    aliases: [],
  },
];

/**
 * Não existe implantação gradual nesta instalação. Mantemos somente chaves
 * internas que ainda protegem comportamentos úteis do fluxo; módulos fora do
 * escopo permanecem desligados e não são expostos na interface administrativa.
 */
export const DEFAULT_FEATURE_FLAGS: PortalFeatureFlag[] = [
  ['ACADEMIC_CYCLES', 'Períodos e editais de submissão', false],
  ['STUDENT_BULK_IMPORT', 'Importação assistida de alunos', true],

  ['DEFENSE_CONFLICTS', 'Detecção de conflitos de defesa', true],
  ['INSTITUTIONAL_DOSSIER', 'Dossiê institucional verificável', false],
  ['PUBLIC_AUTHENTICITY', 'Consulta pública de autenticidade', false],
  ['ADMIN_TRANSFER', 'Transferência segura de administração', true],
  ['OPERATIONS_KPIS', 'Indicadores operacionais sem dados pessoais', true]
].map(([key, description, enabled]) => ({
  key: key as PortalFeatureFlag['key'],
  enabled: Boolean(enabled),
  audience: key === 'PUBLIC_AUTHENTICITY' ? 'ALL' : 'ADMIN_ONLY',
  description: String(description),
  updatedAt: new Date().toISOString(),
  updatedBy: 'system'
}));
