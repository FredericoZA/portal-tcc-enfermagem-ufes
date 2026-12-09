import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { readPortalCss } from './testUtils/portalCss';
const source = (path: string) => readFile(path, 'utf8');

test('filtros de Meus TCCs e Presidência usam a geometria canônica', async () => {
  const css = await readPortalCss();
  assert.match(css, /data-portal-sheet-filter="true"/);
  assert.match(css, /--portal-sheet-filter-height:\s*45px/);
  assert.match(css, /--portal-sheet-content-divider:\s*15px/);
});

test('identidade centraliza Master, Presidência, Secretaria e Comissão com autosave seguro', async () => {
  const panel = await source('src/components/CommissionIdentityPanel.tsx');
  assert.ok(panel.includes('Nome da Secretaria / Administrador Master'));
  assert.ok(panel.includes('Nome da Presidente da Comissão'));
  assert.ok(panel.includes('E-mail de contato da Secretaria'));
  assert.ok(panel.includes('Membros da Comissão'));
  assert.ok(panel.includes('if (!isMaster) return null'));
  assert.ok(panel.includes('apiClient.updateSettings'));
  assert.ok(panel.includes('createAdministrationTransfer'));
  assert.ok(panel.includes('setTimeout(() => { void persistRegularFields(); }, 700)'));
  assert.ok(!panel.includes('Alterações salvas automaticamente'));
});

test('Acesso abre cadastro, edição e importação em popups compactos', async () => {
  const panel = await source('src/components/AuthorizedStudentsPanel.tsx');
  assert.match(panel, /<CompactModal title="Adicionar acesso"/);
  assert.match(panel, /<CompactModal title="Editar acesso"/);
  assert.match(panel, /<CompactModal title="Envio de lista"/);
  assert.match(panel, /setModal\(entry \? 'edit' : 'add'\)/);
  assert.ok(panel.includes("setModal('list')"));
  assert.match(panel, /key: 'actions', label: 'Atividades'/);
});

test('integrações mantêm Asten visível e exibem infraestrutura diretamente', async () => {
  const panel = await source('src/components/InfrastructureIntegrationsPanel.tsx');
  assert.ok(panel.includes('Enviar e-mail de teste ao Master e verificar as integrações'));
  assert.ok(panel.includes('Asten'));
  assert.ok(panel.includes('Google Drive'));
  assert.ok(panel.includes('Supabase'));
  assert.ok(panel.includes('Vercel'));
  assert.ok(panel.includes('Testar conexão'));
  assert.ok(panel.includes('bg-white'));
  assert.ok(!panel.includes('>Conexões<'));
});

test('personalização expõe apenas superfícies atuais sem camada corretiva global', async () => {
  const [settings, main, columns] = await Promise.all([
    source('src/pages/ConfiguracoesPage.tsx'),
    source('src/main.tsx'),
    source('src/components/HeaderSettingsPopover.tsx'),
  ]);
  assert.ok(settings.includes('<SettingsWorkspaceModal'));
  assert.ok(settings.includes('<IntegrationStudioPanel'));
  assert.ok(!settings.includes('PortalPersonalizationHubModal'));
  assert.ok(columns.includes('/api/admin/table-defaults/'));
  assert.ok(columns.includes('/api/table-preferences/'));
  assert.ok(!main.includes('PortalUiEnhancer'));
});

test('administração institucional permanece restrita ao Master com reautenticação em trocas sensíveis', async () => {
  const [identity, reauthentication] = await Promise.all([
    source('src/components/CommissionIdentityPanel.tsx'),
    source('src/services/reauthentication.ts'),
  ]);
  assert.ok(identity.includes('if (!isMaster) return null'));
  assert.ok(identity.includes('createAdministrationTransfer'));
  assert.ok(identity.includes('retryAfterPortalReauthentication'));
  assert.ok(reauthentication.includes('REAUTHENTICATION_REQUIRED'));
});
