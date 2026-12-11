import { useMemo, useState } from 'react';
import { Link2 } from 'lucide-react';
import { suggestDefenseVenueMerges } from '../utils/defenseVenueSuggestions';
import type { DefenseVenue, DefenseVenueMergeGroup } from '../utils/reservationLocation';
import { PortalModalShell } from './PortalModalShell';

export function DefenseLocationMergeDialog({venues, busy, error, onClose, onMerge}: {
  venues: readonly DefenseVenue[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onMerge: (groups: DefenseVenueMergeGroup[]) => void;
}) {
  const suggestions = useMemo(() => suggestDefenseVenueMerges(venues), [venues]);
  const [selectedTargets, setSelectedTargets] = useState<Record<string, string>>({});
  const [confirming, setConfirming] = useState(false);

  const reviewed = suggestions.flatMap(group => {
    const target = group.venues.find(venue => venue.id === selectedTargets[group.key]);
    return target ? [{key: group.key, target, sources: group.venues.filter(venue => venue.id !== target.id)}] : [];
  });

  function selectTarget(key: string, targetId: string) {
    setSelectedTargets(current => ({...current, [key]: targetId}));
  }

  return <PortalModalShell open title="Sugestões de mescla de locais" icon={Link2} maxWidthClass="max-w-2xl"
    closeOnEscape={!busy} onClose={() => { if (!busy) onClose(); }} zIndexClass="z-[1000012]"
    footer={<div className="flex flex-wrap items-center justify-end gap-2">
      <button type="button" className="portal-action" disabled={busy}
        onClick={confirming ? () => setConfirming(false) : onClose}>{confirming ? 'Voltar' : 'Fechar'}</button>
      {suggestions.length > 0 && <button type="button" className="portal-action portal-action-primary"
        disabled={busy || !reviewed.length} onClick={() => {
          if (!confirming) setConfirming(true);
          else onMerge(reviewed.map(({target, sources}) => ({targetId: target.id, sourceIds: sources.map(venue => venue.id)})));
        }}>{busy ? 'Mesclando…' : confirming ? 'Confirmar mesclas' : 'Conferir seleção'}</button>}
    </div>}>
    {confirming ? <div className="space-y-3 text-sm">
      <h3 className="font-semibold">Conferir mesclas</h3>
      <p>Os nomes abaixo passarão a apontar para o local padrão de cada grupo. O cadastro e a reserva seguirão o status e o responsável do destino.</p>
      <ul className="divide-y rounded-lg border border-[var(--portal-border)]">
        {reviewed.map(({key, target, sources}) => <li key={key} className="space-y-1 p-3 [overflow-wrap:anywhere]">
          <p><strong>{target.label}</strong> ({target.active ? 'ativo' : 'inativo'})</p>
          <p className="text-xs text-slate-600">Reserva por {target.department ? 'secretaria' : 'orientador'}</p>
          <ul className="list-disc space-y-1 pl-5">{sources.map(venue => <li key={venue.id}>{venue.label}</li>)}</ul>
        </li>)}
      </ul>
    </div> : suggestions.length ? <div className="space-y-3 text-sm">
      <p>Marque os grupos que representam o mesmo local e escolha o nome padrão de cada um.</p>
      <ul className="divide-y rounded-lg border border-[var(--portal-border)]">
        {suggestions.map(({key, venues: options, defaultTargetId}) => {
          const targetId = selectedTargets[key];
          return <li key={key} className="space-y-2 p-3">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-1 accent-emerald-700" checked={Boolean(targetId)}
                onChange={event => selectTarget(key, event.target.checked ? defaultTargetId : '')} />
              <span className="min-w-0 [overflow-wrap:anywhere]">
                <strong className="block">{options[0].label}</strong>
                {options.slice(1).map(venue => <span key={venue.id} className="block text-xs">{venue.label}</span>)}
              </span>
            </label>
            {targetId && <label className="block text-xs font-semibold">Nome padrão
              <select className="portal-input mt-1 w-full" aria-label={`Nome padrão de ${options[0].label}`}
                value={targetId} onChange={event => selectTarget(key, event.target.value)}>
                {options.map(venue => <option key={venue.id} value={venue.id}>{venue.label}{venue.active ? '' : ' (inativo)'}</option>)}
              </select>
            </label>}
          </li>;
        })}
      </ul>
    </div> : <p role="status" className="text-sm">Nenhuma sugestão de mescla disponível. Você pode selecionar locais na lista e vinculá-los manualmente.</p>}
    {error && <p role="alert" className="mt-3 text-sm text-rose-800">{error}</p>}
  </PortalModalShell>;
}
