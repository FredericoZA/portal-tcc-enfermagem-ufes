import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { readPortalCss } from './testUtils/portalCss';
const source=(path:string)=>readFile(path,'utf8');

test('login público usa orientação única e exemplo de e-mail neutro',async()=>{
  const home=await source('src/pages/HomePage.tsx');
  assert.ok(home.includes('placeholder="nome@exemplo.com"'));
  assert.ok(home.includes('Quem pode entrar:'));
  assert.ok(home.includes('Pedir um código não cria um cadastro.'));
  assert.ok(home.includes('Qual e-mail usar'));
  assert.match(home,/orientadores devem usar o e-mail institucional de docente\s*\(<strong>\{installationProfile\.internalEmailDomains/);
  assert.match(home,/Para novos TCCs, alunos devem usar o e-mail institucional de estudante\s*\(<strong>\{installationProfile\.studentEmailDomains/);
  assert.ok(home.includes('Entre com o endereço cadastrado no Portal.'));
  assert.match(home,/Para coorientadores e examinadores em atividade na [^\n]+prefira o e-mail institucional/);
  assert.ok(!home.includes('Discentes:</strong> utilize seu e-mail institucional'));
  assert.ok(!home.includes('Master, Presidência'));
  assert.ok(!home.includes('>Acesso sem senha<'));
});

test('redirecionamento pós-login diferencia Master, Presidente e usuário comum',async()=>{
  const redirect=await source('src/components/PortalAccessRedirect.tsx');
  assert.ok(redirect.includes("globalRoles.includes('MASTER_ADMIN')"));
  assert.ok(redirect.includes("globalRoles.includes('COMMISSION_PRESIDENT')"));
  assert.ok(redirect.includes("? 'configuracoes'"));
  assert.ok(redirect.includes("? 'coordenador'"));
  assert.ok(redirect.includes(": 'meus-processos'"));
  assert.ok(!redirect.includes('MutationObserver'));
  assert.ok(!redirect.includes('querySelector'));
});

test('engrenagem permite colunas para usuário comum e persiste por e-mail e planilha',async()=>{
  const settings=await source('src/components/HeaderSettingsPopover.tsx');
  assert.ok((await source('src/utils/tablePreferences.ts')).includes('portal_user_table_config_'));
  assert.ok(settings.includes("const isMaster=globalRoles.includes('MASTER_ADMIN')"));
  assert.ok(settings.includes('const canManageColumns=Boolean(storageKey'));
  assert.ok(settings.includes('Colunas e ordem'));
  assert.ok(settings.includes('localStorage.setItem(currentPreferenceKey'));
  assert.ok(settings.includes('localStorage.removeItem(currentPreferenceKey)'));
  assert.ok(settings.includes('Definir padrão'));
});

test('acabamento visual usa identidade canônica sem overrides globais',async()=>{
  const css=await readPortalCss();
  assert.match(css,/--portal-sidebar-active:\s*#154d41/);
  assert.match(css,/--portal-danger:\s*#991b1b/);
  assert.doesNotMatch(css,/!important/);
});
