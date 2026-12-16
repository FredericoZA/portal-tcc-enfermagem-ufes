import {activeEmbargoDate,embargoNotice} from '../utils/publicationDate';
import React, { useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { PortalModalShell } from './PortalModalShell';
import { apiClient } from '../services/apiClient';
import { savePortalDocument } from '../utils/documentDownload';
import { processFiles, type ProcessExportSource } from '../utils/processDownload';
import type { DownloadMode } from '../utils/processDownloadFiles';
import type { ProcessSection } from '../utils/processLink';

interface Props {
  input: ProcessExportSource;
  activeTab: ProcessSection;
  onClose: () => void;
}

export function ProcessDownloadDialog({ input, activeTab, onClose }: Props) {
  const [mode, setMode] = useState<DownloadMode>('tab');
  const [section, setSection] = useState(input.sections.find(tab => tab.id === activeTab)?.id ?? input.sections[0].id);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const live = useRef(true);
  const { process: p, sections, master } = input;
  const release=activeEmbargoDate(p.acervo);
  const hasDocs = sections.some(tab => tab.id === 'docs');
  const needLegacy = hasDocs && p.legacyRecord && (master || input.legacyEvaluation);
  const needReceipts = hasDocs && !p.legacyRecord && !input.receipts;
  const [extra, setExtra] = useState<Pick<ProcessExportSource, 'legacyDocs' | 'receipts'>>({});
  const [loadFailed, setLoadFailed] = useState(false);
  const pending = Boolean((needLegacy && !extra.legacyDocs) || (needReceipts && !extra.receipts));
  useEffect(() => {
    live.current = true;
    let cancelled = false;
    async function load() {
      if (needLegacy) {
        const legacyDocs = await (master ? apiClient.getLegacyAdministrativeDocuments(p.id)
          : apiClient.getLegacyEvaluationDocuments(p.id));
        if (!cancelled) setExtra({ legacyDocs });
      } else if (needReceipts) {
        const { items } = await apiClient.getReservationReceipts(p.protocolo);
        if (!cancelled) setExtra({ receipts: items });
      }
    }
    void load().catch(() => { if (!cancelled) setLoadFailed(true); });
    return () => { cancelled = true; live.current = false; };
  }, [needLegacy, needReceipts, master, p.id, p.protocolo]);

  const source = { ...input, ...extra };
  const files = processFiles(source);
  const selected = files.filter(file => !excluded.includes(file.key));
  const needsList = mode !== 'tab' || section === 'docs';
  const disabled = busy || (needsList && pending) || (mode === 'files' && !selected.length);
  const format = mode === 'tab' ? 'PDF' : 'ZIP';
  async function download() {
    if (disabled) return;
    setBusy(true);
    setError('');
    try {
      const { prepareProcessDownload } = await import('../utils/processDownloadFiles');
      if (!live.current) return;
      const result = await prepareProcessDownload(source, mode, section, mode === 'files' ? selected : files, () => live.current);
      if (!live.current) return;
      savePortalDocument(result);
      onClose();
    } catch (err) {
      if (live.current) setError(err instanceof Error ? err.message : 'Não foi possível preparar o download.');
    } finally {
      if (live.current) setBusy(false);
    }
  }

  const choice = (id: DownloadMode, label: string, detail: string, children?: React.ReactNode) => (
    <div className={`rounded-xl border p-3 ${mode === id ? 'border-[var(--portal-brand-header)] bg-white' : 'border-[var(--portal-border)]'}`}>
      <label className="flex cursor-pointer items-start gap-3">
        <input className="mt-1 accent-[var(--portal-brand-header)]" type="radio" name="process-download-mode"
          checked={mode === id} onChange={() => { setMode(id); setError(''); }} />
        <span className="min-w-0"><strong className="block">{label}</strong>
          <span className="block text-slate-600">{detail}</span>
        </span>
      </label>
      {mode === id && children}
    </div>
  );
  return <PortalModalShell open onClose={onClose} title="Baixar dados e arquivos" icon={Download}
    maxWidthClass="max-w-lg" zIndexClass="z-[1000002]" bodyClassName="p-4"
    footer={<div className="flex justify-end gap-2">
      <button type="button" className="portal-action" onClick={onClose}>{busy ? 'Cancelar' : 'Fechar'}</button>
      <button type="button" className="portal-action disabled:opacity-50" disabled={disabled}
        style={{ backgroundColor:'var(--portal-brand-header)', color:'white' }} onClick={() => void download()}>
        <Download className="h-4 w-4" aria-hidden="true" />{busy ? 'Preparando…' : 'Baixar ' + format}
      </button>
    </div>}>
    {release&&<p className="mb-3 rounded-lg border border-[var(--portal-border)] bg-[var(--portal-surface-panel)] p-3 text-sm"><strong>TCC completo · </strong>{embargoNotice(release)}</p>}
    <p className="mb-3 text-sm"><strong>{p.protocolo}</strong> · Somente dados salvos e arquivos disponíveis para o seu acesso.</p>
    <fieldset disabled={busy} className="min-w-0 space-y-2 text-sm">
      <legend className="sr-only">O que deseja baixar?</legend>
      {choice('tab', 'Dados de uma aba', 'Relatório em PDF da aba selecionada.',
        <select aria-label="Aba do processo" value={section} className="mt-2 w-full rounded-lg border bg-white p-2"
          onChange={event => { setSection(event.target.value as ProcessSection); setError(''); }}>
          {sections.map(tab => <option key={tab.id} value={tab.id}>{tab.label}</option>)}
        </select>)}
      {choice('complete', 'Processo completo', 'Um ZIP com os relatórios de todas as abas e os arquivos disponíveis.')}
      {choice('files', 'Apenas arquivos', loadFailed ? 'Consulta indisponível.' : pending ? 'Consultando arquivos…' : !files.length ? 'Nenhum arquivo disponível.' :
        files.length === 1 ? '1 arquivo disponível para baixar em ZIP.' : `${files.length} arquivos disponíveis para baixar em ZIP.`,
        files.length > 0 && <div className="mt-2 divide-y divide-slate-200">
          <div className="flex justify-between gap-2 py-2"><span aria-live="polite">{selected.length} de {files.length}</span>
            <button type="button" className="font-semibold text-[var(--portal-brand-header)] underline"
              onClick={() => setExcluded(selected.length === files.length ? files.map(f => f.key) : [])}>
              {selected.length === files.length ? 'Desmarcar todos' : 'Marcar todos'}
            </button>
          </div>
          {files.map(file => <label key={file.key} className="flex cursor-pointer items-center gap-3 py-2">
            <input type="checkbox" className="accent-[var(--portal-brand-header)]" checked={!excluded.includes(file.key)}
              onChange={event => setExcluded(event.target.checked ? excluded.filter(key => key !== file.key) : [...excluded, file.key])} />
            <span className="min-w-0 break-words">{file.title}<small className="block text-slate-600">{file.detail}</small></span>
          </label>)}
        </div>)}
    </fieldset>
    {(error || (loadFailed && needsList)) && <p role="alert" className="mt-3 text-sm text-red-800">
      {error || 'Não foi possível conferir todos os arquivos. Feche esta janela e tente novamente.'}
    </p>}
  </PortalModalShell>;
}
