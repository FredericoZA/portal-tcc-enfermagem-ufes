import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read=(path:string)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('detalhes do TCC mostram o fluxo uma única vez após o conteúdo das abas',()=>{
  const page=read('src/pages/ProcessoDetailPage.tsx');
  assert.match(page,/id="tcc-detail-workspace"/);
  assert.doesNotMatch(page,/aria-label="Identificação do TCC"/);
  assert.match(page,/<ProcessSummaryCard process=\{process\}/);
  assert.match(read('src/components/ProcessSummaryCard.tsx'),/portal-tcc-record-title/);
  assert.match(page,/portal-tcc-workspace-tabs/);
  assert.match(page,/portal-tcc-workspace-content/);
  const panelContent = page.indexOf('className="portal-tcc-workspace-content');
  const flow = page.indexOf('<EtapaProgressBar');
  assert.ok(panelContent < page.indexOf('id="acervo-digital-section"') && page.indexOf('id="acervo-digital-section"') < flow);
  assert.equal(page.match(/<EtapaProgressBar\b/g)?.length,1);
});

test('cabeçalho do detalhe mantém somente ações operacionais solicitadas',()=>{
  const page=read('src/pages/ProcessoDetailPage.tsx');
  const header=page.slice(page.indexOf('<header className="portal-modal-header'),page.indexOf('</header>',page.indexOf('<header className="portal-modal-header')));
  assert.doesNotMatch(header,/showHeaderRoleBadge|Admin Master|Reabrir avaliação|RotateCcw/);
  assert.doesNotMatch(page,/Copiar link do trabalho|copyProcessLink/);
  assert.match(header,/Escolher documentos para baixar/);
  assert.equal(page.match(/aria-label="Escolher documentos para baixar"/g)?.length,1);
  assert.match(header,/<Download [^>]+\/>\s*<\/button>\s*<span id="available-download-count" hidden>\{downloadLabel\}<\/span>/);
  assert.match(header,/portal-toolbar-group-divider" role="separator" aria-orientation="vertical"[\s\S]+Abrir histórico de auditoria/);
  assert.match(header,/Excluir trabalho/);
});

test('subcaixas do detalhe não herdam cabeçalho verde estrutural',()=>{
  const css=read('src/styles/portal-components.css');
  assert.match(css,/\.portal-tcc-workspace-content \.portal-section-header\s*\{/);
  assert.match(css,/background:\s*var\(--portal-surface-card\)/);
  assert.match(css,/color:\s*var\(--portal-text-dark\)/);
});
