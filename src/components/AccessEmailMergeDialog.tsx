import { useMemo, useState } from 'react';
import { Link2 } from 'lucide-react';
import type { AuthorizedStudent } from '../types';
import { apiClient } from '../services/apiClient';
import { accessEntryKey, accessGroupKey, duplicateAccessNames } from '../utils/linkedEmailAccounts';
import { PortalModalShell } from './PortalModalShell';

export function AccessEmailMergeDialog({ groups, onClose, onMerged }: {
  groups: AuthorizedStudent[][];
  onClose: () => void;
  onMerged: () => Promise<void>;
}) {
  const [selected, setSelected] = useState<string[]>([]);
  const [search, setSearch] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const eligible = useMemo(() => groups.filter(group => !group[0].linkedLoginOnly && group.every(entry => entry.active)), [groups]);
  const suggestions = useMemo(() => duplicateAccessNames(eligible), [eligible]);
  const selectedGroups = eligible.filter(group => selected.includes(accessGroupKey(group[0])));
  const term = search.trim().toLocaleLowerCase('pt-BR');
  const matching = eligible.filter(group => group.some(entry => (`${entry.nome} ${entry.email}`).toLocaleLowerCase('pt-BR').includes(term)));

  function select(group: AuthorizedStudent[]) {
    setError('');
    const key = accessGroupKey(group[0]);
    setSelected(previous => previous.includes(key) ? previous.filter(id => id !== key) : [...previous, key]);
  }

  async function merge() {
    if (busy || selectedGroups.length < 2) return;
    setBusy(true);
    setError('');
    try {
      await apiClient.mergeLinkedEmails(selectedGroups.flat().map(entry => entry.id));
      await onMerged();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível vincular os endereços.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalModalShell open title="Vincular e-mails" icon={Link2} onClose={() => { if (!busy) onClose(); }}
      maxWidthClass="max-w-2xl" bodyClassName="p-4" zIndexClass="z-[1000012]"
      footer={<div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="portal-action" disabled={busy} onClick={confirming ? () => setConfirming(false) : onClose}>{confirming ? 'Voltar' : 'Fechar'}</button>
        <button type="button" className="portal-action portal-action-primary" disabled={busy || selectedGroups.length < 2}
          onClick={confirming ? () => void merge() : () => { setError(''); setConfirming(true); }}>
          {busy ? 'Vinculando…' : confirming ? 'Confirmar vínculo' : 'Conferir seleção'}
        </button>
      </div>}>
      {confirming ? <div className="space-y-3 text-sm">
        <p>Confirme que todos os endereços abaixo pertencem à mesma pessoa. Cada um dará acesso aos TCCs vinculados aos demais.</p>
        <ul className="list-disc space-y-1 pl-5">{selectedGroups.flat().map(entry => <li key={accessEntryKey(entry)} className="break-words"><strong>{entry.nome}</strong> · {entry.email}</li>)}</ul>
      </div> : <div className="space-y-4 text-sm">
        {suggestions.length > 0 && <div>
          <h3 className="font-semibold">Sugestões por nome</h3>
          <ul className="mt-1 max-h-40 divide-y overflow-auto">
            {suggestions.map(matches => <li key={accessGroupKey(matches[0][0])}>
              <button type="button" className="block w-full rounded px-2 py-2 text-left hover:bg-slate-100"
                onClick={() => { setSelected(matches.map(group => accessGroupKey(group[0]))); setSearch(matches[0][0].nome.split(' ')[0]); setError(''); }}>
                <span className="block font-semibold">{matches[0][0].nome}</span>
                <span className="break-all text-xs">{matches.flat().map(entry => entry.email).join(' · ')}</span>
              </button>
            </li>)}
          </ul>
        </div>}
        <label className="block font-semibold">Buscar por nome ou e-mail
          <input type="search" className="portal-input mt-1 block w-full" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <fieldset className="max-h-52 divide-y overflow-auto">
          <legend className="font-semibold">{selectedGroups.length} conta(s) selecionada(s)</legend>
          {matching.length === 0 && <p className="py-2 text-slate-600">Nenhum acesso ativo encontrado.</p>}
          {matching.slice(0, 40).map(group => <label key={accessGroupKey(group[0])} className="flex cursor-pointer items-start gap-3 px-2 py-2">
            <input type="checkbox" checked={selected.includes(accessGroupKey(group[0]))} onChange={() => select(group)} />
            <span><strong className="block">{group[0].nome}</strong><span className="break-all text-xs">{group.map(entry => entry.email).join(' · ')}</span></span>
          </label>)}
        </fieldset>
        {matching.length > 40 && <p className="text-xs text-slate-600">Refine a busca para encontrar outros acessos.</p>}
      </div>}
      {error && <p role="alert" className="mt-3 text-sm text-rose-800">{error}</p>}
    </PortalModalShell>
  );
}
