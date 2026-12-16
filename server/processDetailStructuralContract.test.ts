import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

import { readPortalCss } from './testUtils/portalCss';
const source = (path: string) => readFile(path, 'utf8');

test('modal de TCC renderiza o cabeçalho institucional do próprio detalhe', async () => {
  const app = await source('src/App.tsx');
  assert.match(app, /ProcessoDetailPage[\s\S]*isModal=\{true\}/);
  assert.match(app, /portal-process-dialog/);
});

test('título real do TCC usa o contrato verde canônico do detalhe', async () => {
  const css = await readPortalCss();
  const detail = await source('src/pages/ProcessoDetailPage.tsx');
  assert.match(css, /--portal-brand-header:\s*#005830/);
  assert.match(css, /\.portal-section-header,[\s\S]*background:\s*var\(--portal-brand-header\)/);
  assert.match(detail, /Histórico de Auditoria/);
  assert.match(detail, /<History className="h-4 w-4"/);
});

test('andamento duplicado deixa de existir sem remover confirmação operacional', async () => {
  const panel = await source('src/components/ProcessFlowPanel.tsx');
  assert.doesNotMatch(panel, /Andamento do TCC/);
  assert.doesNotMatch(panel, /const steps\s*=/);
  assert.match(panel, /Reserva do local da defesa/);
  assert.match(panel, /Aguardando o aceite ou a recusa/);
  assert.match(panel, /downloadLocationProof/);assert.doesNotMatch(panel,/uploadLocationProof|confirmDefenseLocation/);
});

test('fluxo principal oferece contexto por hover nas etapas', async () => {
  const progress = await source('src/components/EtapaProgressBar.tsx');
  assert.match(progress, /title=\{skipped \? .* : `\$\{step\.label\}: \$\{step\.description\}`\}/);
  assert.match(progress, /Fluxo do Processo/);
});

test('as etapas permanecem em uma única faixa com identificação da etapa e do termo dispensado', async () => {
  const css = await readPortalCss();
  const progress = await source('src/components/EtapaProgressBar.tsx');
  assert.match(css, /\.portal-process-progress-list\s*\{[^}]*display: flex;[^}]*flex-wrap: nowrap;/);
  assert.doesNotMatch(css, /\.portal-process-progress-list\s*\{[^}]*(grid-template-columns|flex-wrap: wrap)/);
  assert.match(progress, /aria-current=\{isCurrent \? 'step'/);
  assert.match(progress, /step.code === 'TERM' \|\| step.code === 'TERM_SIGN'/);
  assert.doesNotMatch(progress, /portal-process-progress-status/);
});

test('histórico do TCC mantém a retomada fora das linhas paginadas e ajusta a tabela ao fichário', async () => {
  const logs = await source('src/pages/AuditLogsPage.tsx');
  const css = await readPortalCss();
  assert.match(logs, /portal-audit-toolbar[^>]*>\s*\{processRecovery\}/);
  assert.doesNotMatch(logs.slice(logs.indexOf('<TableScrollWrapper'), logs.indexOf('<\/TableScrollWrapper>')), /processRecovery/);
  assert.match(logs, /view\.showCount && <p role="status" className=\{processId \? 'sr-only'/);
  assert.match(css, /\[data-process-audit\] \.portal-audit-table\s*\{\s*table-layout: fixed/);
});
