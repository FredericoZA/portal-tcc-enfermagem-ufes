import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeInstitutionInput,renderInstitutionName,institutionSearchText,displayParticipantInstitution,matchesParticipantInstitution} from '../src/utils/institutionName';
import {normalizeRegistrationValue} from '../src/utils/registrationNormalization';

test('instituições usam siglas automáticas e aceitam notação antiga sem emitir marcadores',()=>{
 for(const [input,expected] of [['*faesa*','FAESA'],['*univix*','UNIVIX'],['universidade *ufes* de vitória','Universidade UFES de Vitória'],['  *ucl*  / *faesa* ','UCL / FAESA']]){
  const normalized=normalizeInstitutionInput(input);
  assert.equal(normalizeInstitutionInput(normalized),normalized);
  assert.equal(renderInstitutionName(normalized),expected);
 }
 assert.equal(renderInstitutionName('UNIVERSIDADE FEDERAL DE SÃO PAULO'),'UNIVERSIDADE FEDERAL DE SÃO PAULO');
 for(const prefix of ['ORIENTADOR','COORIENTADOR','EXAMINADOR_2','EXAMINADOR_3'])assert.equal(normalizeRegistrationValue(`${prefix}_INSTITUICAO`,'text','*faesa*'),'FAESA');
 assert.equal(normalizeRegistrationValue('ORIENTADOR_NOME','text','*maria*'),'*maria*');
 assert.equal(normalizeRegistrationValue('ORIENTADOR_EMAIL','email','TESTE@EXAMPLE.INVALID'),'teste@example.invalid');
});

import {formatTccTitle,renderTccTitle} from '../src/utils/formatters';
test('notação antiga é aceita sem exigir nem devolver marcadores',()=>{
 assert.equal(renderInstitutionName('universidade +faesa-'), 'Universidade FAESA');
 const title=formatTccTitle('ESTUDO SOBRE +FAESA- E +XYZ-');
 assert.equal(title,'Estudo Sobre FAESA e XYZ');
 assert.equal(formatTccTitle(title),title);
 assert.equal(renderTccTitle('esse é um teste - *faesa*'),'Esse é Um Teste - FAESA');
 assert.equal(renderTccTitle('esse é um teste - +faesa-'),'Esse é Um Teste - FAESA');
});


test('busca resolve sigla e nome extenso da UFES sem alterar dados ou inferir vínculos externos',()=>{
 const raw='Universidade Federal do Espírito Santo';
 const text=institutionSearchText(raw);
 assert.ok(text.includes('ufes'));assert.ok(text.includes('universidade federal do espirito santo'));
 assert.equal(institutionSearchText('*UFES*'),text);
 assert.equal(renderInstitutionName(raw),raw);
 for(const external of ['Universidade Federal de São Paulo','Universidade Estadual do Espírito Santo','UFES de outra instituição'])assert.notEqual(institutionSearchText(external),text);
});


test('sugestões reconhecem siglas e a grafia escolhida permanece no cadastro e na exibição',()=>{
 const cases=[['ufes','UFES'],['FAESA','FAESA'],['UNIVIX','UNIVIX'],['UCL','UCL'],['ufmg','UFMG'],['UFRGS','UFRGS'],['ifsp','IFSP'],['PUC-SP','PUC-SP'],['UNIVERSIDADE FEDERAL DO ESPÍRITO SANTO','Universidade Federal do Espírito Santo'],['CENTRO UNIVERSITÁRIO DE VITÓRIA - UNIVIX','Centro Universitário de Vitória - UNIVIX'],['HOSPITAL UNIVERSITÁRIO HUCAM/UFES','Hospital Universitário HUCAM/UFES']];
 for(const [input,expected] of cases){
  assert.equal(normalizeInstitutionInput(input),expected);
  assert.equal(renderInstitutionName(input),input);
  assert.equal(normalizeInstitutionInput(expected),expected);
  for(const key of ['COORIENTADOR_INSTITUICAO','EXAMINADOR_2_INSTITUICAO','EXAMINADOR_3_INSTITUICAO'])assert.equal(normalizeRegistrationValue(key,'text',input),input);
 }
 for(const input of ['ESTUDO SOBRE HIV NO SUS E NA UFES','estudo sobre hiv no sus e na ufes','ESTUDO SOBRE *HIV* NO *SUS* E NA *UFES*']){
  assert.equal(formatTccTitle(input),'Estudo Sobre HIV no SUS e na UFES');
  assert.equal(renderTccTitle(input),'Estudo Sobre HIV no SUS e na UFES');
 }
 assert.equal(normalizeInstitutionInput('INSTITUIÇÃO NOVA E DESCONHECIDA'),'Instituição Nova e Desconhecida');
});


test('normalização não descarta um asterisco literal sem par em texto científico',()=>{
 assert.equal(formatTccTitle('cálculo a*b'),'Cálculo a*B');
});


test('marcação antiga combinada ou colada em Markdown desaparece em uma passagem de normalização',()=>{
 for(const raw of ['**UFES**','+*UFES*-','*+UFES-*','***faesa***']){
  const expected=raw.includes('faesa')?'FAESA':'UFES';
  for(const format of [normalizeInstitutionInput,formatTccTitle]){
   assert.equal(format(raw),expected);
   assert.equal(format(format(raw)),expected);
  }
 }
});

test('tabelas abreviam a instituição com ou sem sufixo e preservam nomes desconhecidos', () => {
  for (const [name, acronym] of [
    ['Instituto Federal do Espírito Santo', 'IFES'],
    ['Instituto Federal de Espírito Santo', 'IFES'],
    ['Universidade Federal do Espírito Santo', 'UFES'],
  ]) {
    for (const raw of [name, acronym.toLowerCase(), '(' + acronym + ')', name + ' (' + acronym + ')',
      name + ' (' + acronym, name + ' – ' + acronym, name + ' ( ' + acronym.toLowerCase() + ' )']) {
      assert.equal(displayParticipantInstitution(raw), acronym, raw);
      assert.equal(institutionSearchText(raw), institutionSearchText(acronym), raw);
    }
  }
  assert.equal(displayParticipantInstitution('Hospital Regional (Unidade Norte)'), 'Hospital Regional (Unidade Norte)');
  assert.equal(displayParticipantInstitution('Universidade de Brasília (UnB)'), 'UnB');
  assert.equal(displayParticipantInstitution('HUCAM/UFES'), 'HUCAM');
});

test('busca por vínculo aceita nome ou sigla, sem confundir IFES com UNIFESP', () => {
  const process = {
    orientador: { instituicao: 'UFES' },
    banca: [{ instituicao: 'Instituto Federal do Espírito Santo (IFES)' }],
    coorientador: { instituicao: 'Universidade de Brasília' },
  };
  for (const query of [' IFES ', 'instituto federal de espirito santo', 'UFES', 'universidade federal do espírito santo', 'UnB']) {
    assert.ok(matchesParticipantInstitution(process, query), query);
  }
  assert.equal(matchesParticipantInstitution({ banca: [{ instituicao: 'UNIFESP' }] }, 'IFES'), false);
  assert.equal(matchesParticipantInstitution({ banca: [{ instituicao: 'UFES' }] }, 'IFES'), false);
  assert.equal(matchesParticipantInstitution({ orientador: null }, 'UFES'), false);
  assert.equal(process.banca[0].instituicao, 'Instituto Federal do Espírito Santo (IFES)');
});
