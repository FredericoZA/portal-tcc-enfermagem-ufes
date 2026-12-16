import test from 'node:test';
import assert from 'node:assert/strict';
import { acceptRegistration } from './registration';
import { MANAGED_DEFENSE_LOCATIONS } from '../../src/utils/reservationLocation';

const validAnswers = () => ({
  ALUNO_1_NOME: '  MARIA   DAS DORES SILVA  ',
  ALUNO_1_MATRICULA: '2026-00123',
  ALUNO_1_EMAIL: '  MARIA@EDU.UFES.BR ',
  TEM_ALUNO_2: 'Não',
  ORIENTADOR_NOME: 'JOÃO DE SOUZA',
  ORIENTADOR_EMAIL: 'JOAO@UFES.BR',
  ORIENTADOR_SIAPE: '1234567',
  TEM_COORIENTADOR: 'Não',
  EXAMINADOR_2_DOCENTE_ATIVO: 'Não',
  EXAMINADOR_2_NOME: 'ANA PAULA LIMA',
  EXAMINADOR_2_EMAIL: 'ANA@UFES.BR',
  EXAMINADOR_2_INSTITUICAO: 'UFES',
  EXAMINADOR_3_DOCENTE_ATIVO: 'Não',
  EXAMINADOR_3_NOME: 'Beatriz Ferreira Mendes',
  EXAMINADOR_3_EMAIL: 'BEATRIZ@FIOCRUZ.BR',
  EXAMINADOR_3_INSTITUICAO: 'Fiocruz',
  TITULO: 'Impacto do cuidado de enfermagem na UTI',
  DEFESA_DATA_HORA: '2026-09-21T14:00',
  DEFESA_LOCAL: 'Auditório do Prédio do Departamento de Enfermagem - CCS/UFES',
  LOCAL_ALTERNATIVO: ''
});

test('cadastro institucional preserva grafia do título e normaliza os campos pessoais e operacionais', () => {
  const result = acceptRegistration({ registrationAnswers: validAnswers() });
  assert.equal(result.aluno1.nome, 'Maria das Dores Silva');
  assert.equal(result.aluno1.email, 'maria@edu.ufes.br');
  assert.equal(result.aluno1.matricula, '');
  assert.equal(result.orientador.nome, 'João de Souza');
  assert.equal(result.orientador.email, 'joao@ufes.br');
  assert.equal(result.orientador.siape, '');
  assert.equal(result.titulo, 'Impacto do cuidado de enfermagem na UTI');
  assert.equal(result.banca[1].email, 'beatriz@fiocruz.br');
});

test('cadastro aceita nomes internacionais sem exigir sobrenome ou alfabeto latino', () => {
  for(const nome of ['李','محمد','Nguyễn','Jean-Luc O’Neill','D’ÁVILA','Nana 2']){
    const answers = validAnswers(); answers.ALUNO_1_NOME=nome;
    const result=acceptRegistration({registrationAnswers:answers});
    assert.equal(result.aluno1.nome,nome==='D’ÁVILA'?'D’Ávila':nome);
  }
});

test('cadastros novos descartam registros recebidos de formulários antigos', () => {
  for(const registro of ['1','00001','123456','0'.repeat(600)+'123','ABC123']){
    const answers=validAnswers();answers.ALUNO_1_MATRICULA=registro;answers.ORIENTADOR_SIAPE=registro;
    const legacyStudio={formTemplates:[{id:'form-reserva-aluno',questions:[{fieldKey:'ALUNO_1_MATRICULA',validation:{maxLength:20,minLength:5,pattern:'^\\d{5,20}$'}},{fieldKey:'ORIENTADOR_SIAPE',validation:{maxLength:7,minLength:7,pattern:'^\\d{7}$'}}]}]};
    const result=acceptRegistration({registrationAnswers:answers},legacyStudio as any);
    assert.equal(result.aluno1.matricula,'');assert.equal(result.orientador.siape,'');
    assert.equal(result.registrationAnswers.ALUNO_1_MATRICULA,undefined);
    assert.equal(result.registrationAnswers.ORIENTADOR_SIAPE,undefined);
  }
});

test('banca externa continua permitida sem SIAPE quando e-mail e instituição são válidos', () => {
  const result = acceptRegistration({ registrationAnswers: validAnswers() });
  assert.equal(result.banca[1].instituicao, 'Fiocruz');
  assert.equal(result.banca[1].email, 'beatriz@fiocruz.br');
  assert.equal(result.banca[1].siape, '');
});

test('cadastro permite defesa no sábado pelo fluxo normal', () => {
  const answers = validAnswers();
  answers.DEFESA_DATA_HORA = '2026-09-26T09:00';
  const accepted=acceptRegistration({registrationAnswers:answers});
  assert.ok(accepted.defesa.startAt);
  assert.equal(accepted.defesa.local,MANAGED_DEFENSE_LOCATIONS[0]);
});

test('cadastro permite defesa no domingo pelo fluxo normal', () => {
  const answers = validAnswers();
  answers.DEFESA_DATA_HORA = '2026-09-27T09:00';
  const accepted=acceptRegistration({registrationAnswers:answers});
  assert.ok(accepted.defesa.startAt);
  assert.equal(accepted.defesa.local,MANAGED_DEFENSE_LOCATIONS[0]);
});
test('instituição interpreta siglas marcadas no servidor e remove asteriscos dos dados persistidos',()=>{
 const result=acceptRegistration({registrationAnswers:{...validAnswers(),EXAMINADOR_2_INSTITUICAO:'*faesa*',EXAMINADOR_3_INSTITUICAO:'Centro de Pesquisa *ucl*'}});
 assert.equal(result.banca[0].instituicao,'FAESA');
 assert.equal(result.banca[1].instituicao,'Centro de Pesquisa UCL');
 assert.equal(result.registrationAnswers.EXAMINADOR_2_INSTITUICAO,'FAESA');
 assert.equal(result.registrationAnswers.EXAMINADOR_3_INSTITUICAO,'Centro de Pesquisa UCL');
});


test('cadastro preserva a grafia escolhida para título e instituições sem exigir marcadores',()=>{
 const result=acceptRegistration({registrationAnswers:{...validAnswers(),TITULO:'Avaliação com WHOQOL-BREF no SUS e na UFES',EXAMINADOR_2_INSTITUICAO:'FAESA',EXAMINADOR_3_INSTITUICAO:'UNIVERSIDADE FEDERAL DO RIO DE JANEIRO'}});
 assert.equal(result.titulo,'Avaliação com WHOQOL-BREF no SUS e na UFES');
 assert.equal(result.banca[0].instituicao,'FAESA');
 assert.equal(result.banca[1].instituicao,'UNIVERSIDADE FEDERAL DO RIO DE JANEIRO');
 assert.equal(result.registrationAnswers.EXAMINADOR_2_INSTITUICAO,'FAESA');
});

test('terceiro autor depende do segundo, exige nome e e-mail próprios e sai ao retornar para dupla',()=>{
  const trio={...validAnswers(),TEM_ALUNO_2:'Sim',TEM_ALUNO_3:'Sim',ALUNO_2_NOME:'Sofia Moura',ALUNO_2_EMAIL:'sofia@edu.ufes.br',ALUNO_3_NOME:'Cecília Gomes',ALUNO_3_EMAIL:'cecilia@edu.ufes.br',AUTORIA_REFERENCIA:'as alunas'};
  const submit=(override={})=>acceptRegistration({registrationAnswers:{...trio,...override}});
  assert.equal(submit().aluno3?.tratamento,'Aluna');
  assert.throws(()=>submit({TEM_ALUNO_2:'Não'}),/segundo autor/);
  assert.throws(()=>submit({ALUNO_3_NOME:''}),/obrigatório/);
  assert.throws(()=>submit({ALUNO_3_EMAIL:''}),/obrigatório/);
  assert.throws(()=>submit({ALUNO_3_EMAIL:'SOFIA@edu.ufes.br'}),/e-mail diferente/);
  const pair=submit({TEM_ALUNO_3:'Não'});
  assert.equal(pair.aluno3,null);
  assert.equal(pair.registrationAnswers.ALUNO_3_EMAIL,undefined);
  assert.equal(pair.registrationAnswers.ALUNO_3_NOME,undefined);
});

test('cadastro exige e guarda justificativa somente fora da semana em período configurado',async()=>{
  const {DEFAULT_OPERATIONAL_CONFIG}=await import('../../src/utils/operationalConfig');
  const {REASON_KEY}=await import('../../src/utils/defenseWeek');
  const period={start:'2027-08-01',end:'2027-12-17',weekStart:'2027-12-13',weekEnd:'2027-12-17',approvedVenueIds:[]};
  const studio={operationalConfig:{...DEFAULT_OPERATIONAL_CONFIG,reservation:{...DEFAULT_OPERATIONAL_CONFIG.reservation,defensePeriods:[period]}}};
  const send=(date:string,reason='')=>acceptRegistration({registrationAnswers:{...validAnswers(),DEFESA_DATA_HORA:date+'T14:00',[REASON_KEY]:reason}},studio);
  assert.throws(()=>send('2027-10-05','  '),/fora da Semana/);
  assert.equal(send('2027-10-05','Banca externa').registrationAnswers[REASON_KEY],'Banca externa');
  assert.equal(send('2027-12-13','Texto de outra data').registrationAnswers[REASON_KEY],undefined);
  assert.equal(send('2026-12-07').registrationAnswers[REASON_KEY],undefined);
});
