import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_LOCATION_FIELD,
  OTHER_DEFENSE_LOCATION,
  getCustomLocationFieldValue,
  isCustomLocationRegistration,
  isOtherDefenseLocation,
  normalizeCustomLocationInput,
  renderCustomLocationName,
  reservationConfirmationRecipient,
} from '../../src/utils/customDefenseLocation';
import { registrationQuestions } from '../../src/utils/operationalConfig';
import { DEFAULT_DEFENSE_LOCATIONS, isManagedDefenseLocation } from '../../src/utils/reservationLocation';
import { acceptRegistration } from './registration';
import { officialInvitationEmail } from './officialInvitation';
import { buildProcessVariables } from './runtime';
import { publicCalendarView } from '../publicViews';
import { DEMO_PROCESSES } from '../../src/services/demoSeed';

const makeRegistration = () => ({
  registrationAnswers: {
    ALUNO_1_NOME: 'Ana Oliveira',
    ALUNO_1_MATRICULA: '202610001',
    ALUNO_1_EMAIL: 'ana@edu.ufes.br',
    TEM_ALUNO_2: 'Não',
    ORIENTADOR_NOME: 'Maria Silva',
    ORIENTADOR_EMAIL: 'orientador@ufes.br',
    ORIENTADOR_SIAPE: '1234567',
    TEM_COORIENTADOR: 'Não',
    EXAMINADOR_2_DOCENTE_ATIVO: 'Não',
    EXAMINADOR_2_NOME: 'Carlos Pereira',
    EXAMINADOR_2_EMAIL: 'carlos@ufes.br',
    EXAMINADOR_2_INSTITUICAO: 'UFES',
    EXAMINADOR_3_DOCENTE_ATIVO: 'Não',
    EXAMINADOR_3_NOME: 'Joana Ferreira',
    EXAMINADOR_3_EMAIL: 'joana@ufes.br',
    EXAMINADOR_3_INSTITUICAO: 'UFES',
    TITULO: 'Estudo sobre o cuidado em enfermagem',
    DEFESA_DATA_HORA: '2026-11-06T13:00',
    DEFESA_LOCAL: OTHER_DEFENSE_LOCATION,
    [CUSTOM_LOCATION_FIELD]: 'AUDITÓRIO CENTRAL DA *UFES*',
  } as Record<string, string>,
});

test('formata iniciais, reconhece siglas sem marcação e mantém entradas antigas compatíveis', () => {
  assert.equal(normalizeCustomLocationInput('AUDITÓRIO CENTRAL DA *UFES*'), 'Auditório Central da *UFES*');
  assert.equal(renderCustomLocationName('AUDITÓRIO CENTRAL DA *UFES*'), 'Auditório Central da UFES');
  assert.equal(renderCustomLocationName('SALA DE REUNIÕES'), 'Sala de Reuniões');
  assert.equal(renderCustomLocationName('AUDITÓRIO DA UFES'), 'Auditório da UFES');
  assert.equal(renderCustomLocationName('auditório do ccs/ufes'), 'Auditório do CCS/UFES');
  assert.equal(renderCustomLocationName('SALA DO SUS NO HUCAM'), 'Sala do SUS no HUCAM');
});

test('reconhece Outro local sem confundir locais fixos', () => {
  assert.equal(isOtherDefenseLocation(OTHER_DEFENSE_LOCATION), true);
  assert.equal(isOtherDefenseLocation('Outro local - informar endereco/nome'), true);
  assert.equal(isOtherDefenseLocation('Sala de reuniões do Departamento de Enfermagem - CCS/UFES'), false);
  assert.equal(isCustomLocationRegistration({DEFESA_LOCAL:OTHER_DEFENSE_LOCATION}), true);
});

test('formulário inclui Outro local e nome condicional obrigatório', () => {
  const questions = registrationQuestions();
  const select = questions.find(q => q.fieldKey === 'DEFESA_LOCAL');
  const field = questions.find(q => q.fieldKey === CUSTOM_LOCATION_FIELD);
  assert.ok(select?.options?.includes(OTHER_DEFENSE_LOCATION));
  assert.equal(field?.required, true);
  assert.equal(field?.visibleWhen?.fieldKey, 'DEFESA_LOCAL');
  assert.equal(field?.visibleWhen?.value, OTHER_DEFENSE_LOCATION);
});

test('nome preenchido em alias anterior pode ser recuperado', () => {
  assert.equal(getCustomLocationFieldValue({ LOCAL_NOME_COMPLETO:'Sala de Reuniões' }), 'Sala de Reuniões');
});

test('cadastro de outro local persiste nome formatado e escolha original para roteamento', () => {
  const process = acceptRegistration(makeRegistration());
  assert.equal(process.defesa.local, 'Auditório Central da UFES');
  assert.equal(process.registrationAnswers.DEFESA_LOCAL, OTHER_DEFENSE_LOCATION);
  assert.equal(process.registrationAnswers[CUSTOM_LOCATION_FIELD], 'Auditório Central da *UFES*');
  const unmarked=makeRegistration();unmarked.registrationAnswers[CUSTOM_LOCATION_FIELD]='AUDITÓRIO CENTRAL DA UFES';
  const automatic=acceptRegistration(unmarked);
  assert.equal(automatic.defesa.local,process.defesa.local);
  assert.equal(automatic.registrationAnswers[CUSTOM_LOCATION_FIELD],'Auditório Central da UFES');
});

test('calendário, convite e variáveis dos documentos usam o endereço da defesa', () => {
  const registered = acceptRegistration(makeRegistration());
  const demo = DEMO_PROCESSES[0];
  const process = {...demo, defesa: {...demo.defesa, local: registered.defesa.local}};
  const location = 'Auditório Central da UFES';
  const calendar = publicCalendarView(process);
  const invitation = officialInvitationEmail(process);
  const variables = buildProcessVariables({
    process, eventCode: 'LOCATION_CONFIRMED', actorEmail: 'orientador@ufes.br', actorRoles: [],
    extraVariables: {DEFESA_LOCAL: OTHER_DEFENSE_LOCATION},
  });
  assert.equal(calendar.defesa.local, location);
  assert.match(invitation.text, /Local: Auditório Central da UFES/);
  assert.match(invitation.html, /Local:<\/strong> Auditório Central da UFES/);
  assert.equal(variables.DEFESA_LOCAL, location);
  assert.equal(variables.CAMPO_07_LOCAL, location);
});

test('cadastro de outro local sem nome é bloqueado', () => {
  const input = makeRegistration();
  input.registrationAnswers[CUSTOM_LOCATION_FIELD] = '';
  assert.throws(() => acceptRegistration(input), /Nome completo do local/);
});

test('new registrations offer the standard venues and normalize old names, even when typed manually', () => {
  const studio = {operationalConfig:{
    reservation:{departmentEmail:'',locations:['Auditório do Departamento de Enfermagem','Auditório PPGSC','Sala de Pesquisa']},
    diagnostics:{staleDays:30,minimumCoverage:70,priority:'P2' as const},
    catalogs:[],presentations:{},
  }};
  const venues=registrationQuestions(studio).find(field=>field.fieldKey==='DEFESA_LOCAL')!.options;
  assert.deepEqual(venues,[...DEFAULT_DEFENSE_LOCATIONS,'Sala de Pesquisa',OTHER_DEFENSE_LOCATION]);
  const typed=makeRegistration();
  typed.registrationAnswers[CUSTOM_LOCATION_FIELD]='Labepi - Departamento de Enfermagem';
  const picked=makeRegistration();
  picked.registrationAnswers.DEFESA_LOCAL='Auditório PPGSC';
  assert.equal(acceptRegistration(typed,studio).defesa.local,DEFAULT_DEFENSE_LOCATIONS[3]);
  assert.equal(acceptRegistration(typed,studio).registrationAnswers[CUSTOM_LOCATION_FIELD],undefined);
  assert.equal(acceptRegistration(picked,studio).defesa.local,DEFAULT_DEFENSE_LOCATIONS[4]);
  assert.deepEqual(DEFAULT_DEFENSE_LOCATIONS.filter(label=>isManagedDefenseLocation(label)),DEFAULT_DEFENSE_LOCATIONS.slice(0,2));
  assert.equal(isManagedDefenseLocation('Sala de Pesquisa'),false);
});

test('asteriscos desequilibrados são bloqueados', () => {
  const input = makeRegistration();
  input.registrationAnswers[CUSTOM_LOCATION_FIELD] = 'Auditório da *UFES';
  assert.throws(() => acceptRegistration(input), /asteriscos/);
});

test('outro local endereça somente o orientador; locais fixos continuam no departamento', () => {
  assert.equal(
    reservationConfirmationRecipient({ DEFESA_LOCAL: OTHER_DEFENSE_LOCATION }, 'ORIENTADOR@UFES.BR', 'departamento@ufes.br'),
    'orientador@ufes.br',
  );
  assert.equal(
    reservationConfirmationRecipient({ DEFESA_LOCAL: 'Auditório do Departamento' }, 'orientador@ufes.br', 'DEPARTAMENTO@UFES.BR'),
    'departamento@ufes.br',
  );
  assert.equal(
    reservationConfirmationRecipient({ DEFESA_LOCAL: OTHER_DEFENSE_LOCATION }, '', 'departamento@ufes.br'),
    '',
    'Não deve retornar ao departamento caso o orientador não tenha e-mail válido.',
  );
});
