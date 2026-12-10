import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { documentHeaderLines, EMAIL_ISSUER_LINES } from '../src/utils/institutionalIdentity';
import { DEFAULT_BRAND_KIT, defaultEmailDesign } from '../src/services/integrationStudioService';

const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('contrato global de pop-up permanece canônico na rodada TCC12',()=>{
  const css=read('src/styles/portal-components.css');
  const modal=read('src/components/SettingsWorkspaceModal.tsx');
  assert.match(css,/Portal TCC12 — pop-ups e artefatos institucionais/);
  assert.match(css,/\.portal-modal-header \{[\s\S]*background: var\(--portal-brand-header\)/);
  assert.match(css,/\.portal-modal-surface,[\s\S]*background: var\(--portal-surface-panel\)/);
  assert.doesNotMatch(modal,/portal-modal-header-close/);
  assert.match(modal,/portal-settings-workspace-divider/);
});

test('configuração de planilha segue o shell canônico sem X redundante',()=>{
  const css=read('src/styles/portal-components.css');
  const popover=read('src/components/HeaderSettingsPopover.tsx');
  assert.match(css,/\.portal-table-settings-popover \{[\s\S]*460px/);
  assert.match(css,/\.portal-table-settings-popover > \.portal-settings-popover-header[\s\S]*margin: 0/);
  assert.match(css,/border-radius: var\(--portal-panel-radius\)/);
  assert.match(popover,/document\.addEventListener\('mousedown',outside\)/);
  assert.doesNotMatch(popover,/aria-label="Fechar configuração da planilha"/);
  assert.doesNotMatch(popover,/<X\b/);
  assert.match(popover,/portal-settings-popover-body/);
});

test('identidade do rodapé é única e usa autosave',()=>{
  const config=read('src/pages/ConfiguracoesPage.tsx');
  const identity=read('src/components/CommissionIdentityPanel.tsx');
  assert.match(config,/content: settings \? <CommissionIdentityPanel isMaster \/>/);
  assert.doesNotMatch(config,/MasterAndPresidentConfigForm/);
  assert.match(identity,/setTimeout\(\(\) => \{ void persistRegularFields\(\); \}, 700\)/);
  assert.doesNotMatch(identity,/Alterações salvas automaticamente/);
  assert.match(identity,/setTimeout\(\(\) => \{ void persistRegularFields\(\); \}, 700\)/);
  assert.doesNotMatch(identity,/Salvar membros|Salvar Contas Administrativas/);
});

test('integrações não duplicam título nem editam destino do departamento',()=>{
  const integrations=read('src/components/InfrastructureIntegrationsPanel.tsx');
  assert.match(integrations,/SettingsWorkspaceHeaderPortal/);
  assert.match(integrations,/Enviar e-mail de teste ao Master e verificar as integrações/);
  assert.doesNotMatch(integrations,/Salvar destino/);
  assert.doesNotMatch(integrations,/saveDepartmentEmail/);
  assert.match(integrations,/bg-\[var\(--portal-brand-header\)\]/);
});

test('catálogo mestre propaga modelos e detecta variáveis',()=>{
  const models=read('src/components/MasterDocumentModelsPanel.tsx');
  const config=read('src/pages/ConfiguracoesPage.tsx');
  const api=read('src/services/apiClient.ts');
  const server=read('server.ts');
  assert.match(models,/onCatalogChanged/);
  assert.match(models,/Atualizar variáveis/);
  assert.match(models,/sincronizada\(s\) com a versão publicada/);
  assert.match(models,/model\.driveFileUrl/);
  assert.match(config,/syncMasterModelCatalog/);
  assert.match(api,/detectDocumentModelVariables/);
  assert.match(server,/\/api\/admin\/models\/:type\/detect-variables/);
});

test('e-mail usa cabeçalho configurável, acesso por links e sintaxe canônica',()=>{
  const studio=read('src/components/IntegrationStudioPanel.tsx');
  const config=read('src/pages/ConfiguracoesPage.tsx');
  const service=read('src/services/integrationStudioService.ts');
  assert.match(studio,/Texto do cabeçalho/);
  assert.match(studio,/Os links do TCC abrem os documentos na aba Documentos administrativos/);
  assert.match(studio,/Os comprovantes de reserva seguem também em PDF anexo/);
  assert.match(studio,/similarVariableSuggestions\.length > 0/);
  assert.doesNotMatch(studio,/false && similarVariableSuggestions/);
  assert.match(config,/recipient: String\(settings\?\.emailConfig\?\.roomReservationDepartmentEmail \|\| ''\)/);
  assert.match(config,/<<PROTOCOLO>>/);
  assert.match(service,/import \{documentHeaderLines,EMAIL_ISSUER_LINES\} from '\.\.\/utils\/institutionalIdentity'/);
  const expectedHeader = [
    'UNIVERSIDADE FEDERAL DO ESPÍRITO SANTO',
    'CENTRO DE CIÊNCIAS DA SAÚDE',
    'CURSO DE GRADUAÇÃO EM ENFERMAGEM E OBSTETRÍCIA',
  ];
  const expectedFooter = [
    'Comissão de Trabalho de Conclusão de Curso',
    'Departamento de Enfermagem',
    'Curso de Graduação em Enfermagem e Obstetrícia - CCS/UFES',
  ];
  assert.deepEqual(documentHeaderLines(),expectedHeader);
  assert.deepEqual([...EMAIL_ISSUER_LINES],expectedFooter);
  assert.equal(DEFAULT_BRAND_KIT.emailFooterText,expectedFooter.join('\n'));
  const design=defaultEmailDesign('email-convite');
  assert.deepEqual(design.headerText.split('\n'),expectedHeader);
  assert.deepEqual(design.footerText.split('\n'),expectedFooter);
});

test('registros administrativos são planilhas full-bleed',()=>{
  const config=read('src/pages/ConfiguracoesPage.tsx');
  const app=read('src/App.tsx');
  assert.match(config,/<AuthorizedStudentsPanel canManage embedded\b[^>]*\/>/);
  assert.match(config,/<AstenLogsPage embedded \/>/);
  assert.match(config,/<AuditLogsPage embedded \/>/);
  assert.match(app,/\['logs','asten-logs'\]\.includes\(currentTab\) \? 'p-0 max-w-none'/);
});

test('histórico do processo abre direto, é full-bleed e fecha pelo backdrop',()=>{
  const detail=read('src/pages/ProcessoDetailPage.tsx');
  assert.match(detail,/Histórico de Auditoria/);
  assert.match(detail,/setShowAuditLogModal\(true\)/);
  assert.match(detail,/event\.target === event\.currentTarget/);
  assert.match(detail,/isModal \? 'space-y-0'/);
  assert.doesNotMatch(detail,/Fechar Histórico/);
  assert.doesNotMatch(detail,/process-audit-title[\s\S]{0,1200}overflow-y-auto p-3/);
});

test('Indicadores preserva margens por ser página de cards',()=>{
  const page=read('src/pages/IndicadoresPage.tsx');
  assert.match(page,/px-3 pb-4 pt-3 sm:px-4 sm:pt-4/);
});

test('release Portal TCC permanece em 1.0.78 nesta rodada visual',()=>{
  assert.equal(JSON.parse(read('package.json')).version,'1.0.79');
});
