import { useMemo, useState } from 'react';
import { Link2 } from 'lucide-react';
import type { AuthorizedStudent } from '../types';
import { apiClient } from '../services/apiClient';
import { accessEntryKey, suggestedEmailLinks } from '../utils/linkedEmailAccounts';
import { PortalModalShell } from './PortalModalShell';

export function AccessEmailMergeDialog({ groups, onClose, onMerged, onRefresh }: {
  groups: AuthorizedStudent[][];
  onClose: () => void;
  onMerged: () => Promise<void>;
  onRefresh: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const suggestions = useMemo(() => suggestedEmailLinks(groups), [groups]);
  const selectedSuggestions = suggestions.filter(suggestion => selected.includes(suggestion.key));
  const visibleSuggestions = confirming ? selectedSuggestions : suggestions;
  const GroupRow = confirming ? 'div' : 'label';

  function select(key: string) {
    setError('');
    setSelected(previous => previous.includes(key) ? previous.filter(item => item !== key) : [...previous, key]);
  }

  async function merge() {
    if (busy || !selectedSuggestions.length) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.mergeSuggestedEmails(selectedSuggestions.map(suggestion => suggestion.key));
      await onMerged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível confirmar os vínculos.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalModalShell open title="Vincular e-mails" icon={Link2} onClose={() => { if (!busy) onClose(); }}
      maxWidthClass="max-w-2xl" bodyClassName="p-4" zIndexClass="z-[1000012]"
      footer={<div className="flex flex-wrap items-center justify-end gap-2">
        {!confirming && <button type="button" className="portal-action" onClick={() => void onRefresh()}>Atualizar sugestões</button>}
        <button type="button" className="portal-action" disabled={busy} onClick={confirming ? () => setConfirming(false) : onClose}>
          {confirming ? 'Voltar' : 'Fechar'}
        </button>
        <button type="button" className="portal-action portal-action-primary" disabled={busy || !selectedSuggestions.length}
          onClick={confirming ? () => void merge() : () => { setError(''); setConfirming(true); }}>
          {busy ? 'Vinculando…' : confirming ? 'Confirmar vínculos' : 'Conferir seleção'}
        </button>
      </div>}>
      <div className="space-y-3 text-sm">
        <h3 className="font-semibold">{confirming ? 'Conferir vínculos' : 'Sugestões de vinculação'}</h3>
        <p>{confirming
          ? 'Cada grupo será vinculado separadamente. Os e-mails de cada grupo darão acesso aos TCCs dessa pessoa. Funções administrativas continuam no endereço cadastrado para o cargo.'
          : 'Marque os grupos de e-mails que pertencem à mesma pessoa.'}</p>
        {visibleSuggestions.length ? (
          <ul className="divide-y rounded-lg border border-[var(--portal-border)]">
            {visibleSuggestions.map(({ key, name, entries }) => (
              <li key={key}>
                <GroupRow className={`flex items-start gap-3 p-3 ${confirming ? '' : 'cursor-pointer hover:bg-slate-100'}`}>
                  {!confirming && <input type="checkbox" className="mt-1" checked={selected.includes(key)} onChange={() => select(key)} />}
                  <span className="min-w-0">
                    <strong className="block">{name}</strong>
                    {entries.map(entry => <span key={accessEntryKey(entry)} className="block break-all text-xs">{entry.email}</span>)}
                  </span>
                </GroupRow>
              </li>
            ))}
          </ul>
        ) : <p role="status">Nenhuma sugestão de vinculação disponível.</p>}
        {!confirming && suggestions.length > 0 && <p role="status" className="text-xs text-slate-600">
          {selectedSuggestions.length === 1 ? '1 sugestão selecionada' : `${selectedSuggestions.length} sugestões selecionadas`}
        </p>}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-rose-800">{error}</p>}
    </PortalModalShell>
  );
}
