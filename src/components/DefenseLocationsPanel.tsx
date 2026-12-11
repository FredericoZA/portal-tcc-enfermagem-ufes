import { useEffect, useState, type FormEvent } from 'react';
import { Link2, MapPin, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient, ApiRequestError } from '../services/apiClient';
import { portalConfirm } from '../services/portalDialogs';
import { defenseLocationNameKey, type DefenseLocationCatalog, type DefenseVenue, type DefenseVenueChange } from '../utils/reservationLocation';
import { DefenseLocationMergeDialog } from './DefenseLocationMergeDialog';
import { PortalModalShell } from './PortalModalShell';
import { SearchPopover } from './SearchPopover';
import { SettingsWorkspaceHeaderPortal } from './SettingsWorkspaceModal';
import { SpreadsheetRowAction, SpreadsheetStatus } from './SpreadsheetRowControls';
import { TableScrollWrapper } from './TableScrollWrapper';

type LocationEditor =
  | { action: 'add' }
  | { action: 'edit'; venue: DefenseVenue }
  | { action: 'merge'; sources: DefenseVenue[] };

export function DefenseLocationsPanel() {
  const { refreshAuth } = useAuth();
  const [catalog, setCatalog] = useState<DefenseLocationCatalog>();
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [feedback, setFeedback] = useState('');
  const [editor, setEditor] = useState<LocationEditor>();
  const [suggestionsOpen, setSuggestionsOpen] = useState(false);
  const [name, setName] = useState('');
  const [targetId, setTargetId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    apiClient.getDefenseLocations()
      .then(result => { if (active) setCatalog(result); })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : 'Falha ao carregar os locais.'); });
    return () => { active = false; };
  }, [attempt]);

  const query = defenseLocationNameKey(search);
  const entries = [...(catalog?.entries ?? [])].sort((a, b) => Number(b.active) - Number(a.active) || a.label.localeCompare(b.label, 'pt-BR'));
  const rows = entries.filter(venue => [venue.label, ...venue.aliases].some(label => defenseLocationNameKey(label).includes(query)));
  const selectedVenues = entries.filter(venue => selectedIds.includes(venue.id));
  const destinations = editor?.action === 'merge'
    ? entries.filter(venue => !editor.sources.some(source => source.id === venue.id))
    : [];
  const target = destinations.find(venue => venue.id === targetId);

  function toggleSelection(id: string) {
    setFeedback('');
    setSelectedIds(ids => ids.includes(id) ? ids.filter(selected => selected !== id) : [...ids, id]);
  }

  function openEditor(next: LocationEditor) {
    setName(next.action === 'edit' ? next.venue.label : '');
    setTargetId('');
    setError('');
    setFeedback('');
    setEditor(next);
  }

  async function save(change: DefenseVenueChange) {
    if (!catalog || busy) return;
    setBusy(true);
    setError('');
    setFeedback('');
    try {
      setCatalog(await apiClient.changeDefenseLocations(catalog.revision, change));
      if (editor?.action === 'merge' && target) {
        const sources = editor.sources;
        setSelectedIds(ids => ids.filter(id => !sources.some(source => source.id === id)));
        setFeedback(sources.length === 1
          ? `1 local vinculado a ${target.label}.`
          : `${sources.length} locais vinculados a ${target.label}.`);
      }
      if (change.action === 'merge-batch') {
        const mergedIds = new Set(change.groups.flatMap(group => group.sourceIds));
        setSelectedIds(ids => ids.filter(id => !mergedIds.has(id)));
        setFeedback(change.groups.length === 1 ? '1 grupo de locais mesclado.' : `${change.groups.length} grupos de locais mesclados.`);
        setSuggestionsOpen(false);
      }
      if (change.action === 'delete') {
        const removed = entries.find(venue => venue.id === change.id);
        setSelectedIds(ids => ids.filter(id => id !== change.id));
        if (removed) setFeedback(`Local “${removed.label}” excluído.`);
      }
      setEditor(undefined);
      await refreshAuth().catch(() => undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao salvar o local.');
      if (reason instanceof ApiRequestError && reason.status === 409) {
        setEditor(undefined);
        setSuggestionsOpen(false);
        setSelectedIds([]);
        setAttempt(previous => previous + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  async function remove(venue: DefenseVenue) {
    const confirmed = await portalConfirm(`Excluir “${venue.label}” do catálogo de locais?`, {
      title: 'Excluir local', confirmLabel: 'Excluir', tone: 'warning',
    });
    if (confirmed) await save({action:'delete', id:venue.id});
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    if (editor.action === 'merge') {
      if (!target) return;
      void save({action:'merge', sourceIds:editor.sources.map(venue => venue.id), targetId:target.id});
    } else if (editor.action === 'edit') void save({action:'edit', id:editor.venue.id, label:name});
    else void save({action:'add', label:name});
  }

  return <section id="defense-locations-panel" aria-label="Catálogo de locais" data-settings-sheet="true" className="flex min-h-0 flex-col">
    <SettingsWorkspaceHeaderPortal>
      <button type="button" className="portal-toolbar-icon-button" title="Adicionar local" aria-label="Adicionar local"
        disabled={!catalog || busy} onClick={() => openEditor({action:'add'})}><Plus className="h-4 w-4" aria-hidden /></button>
      <button type="button" className="portal-toolbar-icon-button" title="Sugestões de mescla de locais" aria-label="Sugestões de mescla de locais"
        disabled={!catalog || busy} onClick={() => {setError('');setSuggestionsOpen(true);}}><Link2 className="h-4 w-4" aria-hidden /></button>
      <SearchPopover value={search} onChange={setSearch} placeholder="Buscar por nome ou nome vinculado" />
    </SettingsWorkspaceHeaderPortal>
    {selectedVenues.length > 0 && <div className="flex flex-wrap items-center gap-2 px-3 py-2">
      <span role="status" className="text-xs text-slate-600">{selectedVenues.length === 1 ? '1 local selecionado' : `${selectedVenues.length} locais selecionados`}</span>
      <button type="button" className="portal-action portal-action-primary" disabled={busy || selectedVenues.length === entries.length}
        onClick={() => openEditor({action:'merge',sources:selectedVenues})}><Link2 className="h-4 w-4" aria-hidden />Vincular selecionados</button>
      <button type="button" className="portal-action" disabled={busy} onClick={() => setSelectedIds([])}>Limpar seleção</button>
    </div>}
    {feedback && <p role="status" className="px-3 py-2 text-sm text-emerald-800">{feedback}</p>}
    {!editor && !suggestionsOpen && error && <div className="px-3 py-2">
      <p role="alert" className="text-sm text-rose-800">{error}</p>
      {!catalog && <button type="button" className="portal-action mt-2" onClick={() => {setError('');setAttempt(value => value + 1);}}>Tentar novamente</button>}
    </div>}
    <TableScrollWrapper fillHeight>
      <table className="portal-spreadsheet-table w-full min-w-[650px] border-collapse text-xs">
        <thead><tr>
          <th scope="col" className="w-12 px-2"><span className="sr-only">Selecionar local</span></th>
          <th scope="col" className="px-3 py-2 text-left">Local</th>
          <th scope="col" className="px-3 py-2 text-left">Nomes vinculados</th>
          <th scope="col" className="px-3 py-2 text-center">Reserva</th>
          <th scope="col" className="px-3 py-2 text-center">Status</th>
          <th scope="col" className="px-3 py-2 text-center">Atividades</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-200">
          {!rows.length && <tr><td colSpan={6} className="portal-sheet-empty-cell" role="status">
            {catalog ? 'Nenhum local encontrado.' : error ? 'Lista indisponível.' : 'Carregando locais…'}
          </td></tr>}
          {rows.map(venue => <tr key={venue.id}>
            <td className="px-2 text-center">
              <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={selectedIds.includes(venue.id)}
                aria-label={`Selecionar ${venue.label}`} onChange={() => toggleSelection(venue.id)} disabled={busy} />
            </td>
            <th scope="row" className="max-w-[19rem] px-3 py-2 text-left font-semibold">{venue.label}</th>
            <td className="max-w-[22rem] px-3 py-2 text-left">
              {venue.aliases.length ? <details><summary className="cursor-pointer">{venue.aliases.length} {venue.aliases.length === 1 ? 'nome vinculado' : 'nomes vinculados'}</summary>
                <ul className="mt-1 space-y-1">{venue.aliases.map(alias => <li key={alias}>{alias}</li>)}</ul>
              </details> : '—'}
            </td>
            <td className="px-3 py-2 text-center">{venue.department ? 'Secretaria' : 'Orientador'}</td>
            <td className="px-3 py-2 text-center">
              <SpreadsheetStatus active={venue.active} accessibleLabel={`${venue.label} ativo no cadastro`}
                disabled={busy} onClick={() => void save({action:'toggle',id:venue.id,active:!venue.active})} />
            </td>
            <td className="px-3 py-2">
              <div className="portal-record-actions flex items-center justify-center gap-1.5">
                <SpreadsheetRowAction action="edit" label={`Editar ${venue.label}`} disabled={busy}
                  onClick={() => openEditor({action:'edit',venue})} />
                <SpreadsheetRowAction action="link" label={`Mesclar ${venue.label}`} disabled={busy}
                  onClick={() => openEditor({action:'merge',sources:[venue]})} />
                <SpreadsheetRowAction action="delete" label={`Excluir ${venue.label}`} disabled={busy}
                  onClick={() => void remove(venue)} />
              </div>
            </td>
          </tr>)}
        </tbody>
      </table>
    </TableScrollWrapper>

    {suggestionsOpen && catalog && <DefenseLocationMergeDialog venues={catalog.entries} busy={busy} error={error}
      onClose={() => {setError('');setSuggestionsOpen(false);}}
      onMerge={groups => void save({action:'merge-batch',groups})} />}

    {editor && <PortalModalShell open title={editor.action === 'merge' ? 'Mesclar locais' : editor.action === 'edit' ? 'Editar local' : 'Adicionar local'}
      icon={editor.action === 'merge' ? Link2 : MapPin} maxWidthClass="max-w-lg" zIndexClass="z-[1000012]"
      closeOnEscape={!busy} onClose={() => { if (!busy) setEditor(undefined); }}>
      <form onSubmit={submit} className="space-y-4">
        {editor.action === 'merge' ? <>
          <div className="space-y-2 text-sm">
            <p>Estes nomes e suas grafias vinculadas passarão a apontar para o local de destino.</p>
            <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 font-semibold">
              {editor.sources.map(source => <li key={source.id}>{source.label}</li>)}
            </ul>
          </div>
          <label className="block text-sm font-semibold">Local de destino
            <select className="portal-input mt-1" value={targetId} onChange={event => setTargetId(event.target.value)} required disabled={busy}>
              <option value="">Selecione…</option>
              {destinations.map(venue => <option key={venue.id} value={venue.id}>{venue.label}{venue.active ? '' : ' (inativo)'}</option>)}
            </select>
          </label>
          {target && <p className="text-sm">O cadastro seguirá o status do destino. O pedido de reserva será enviado {target.department ? 'à secretaria' : 'ao orientador'}.</p>}
        </> : <label className="block text-sm font-semibold">Nome do local
          <input className="portal-input mt-1" value={name} onChange={event => setName(event.target.value)} required maxLength={250} disabled={busy} />
        </label>}
        {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="portal-action" disabled={busy} onClick={() => setEditor(undefined)}>Fechar</button>
          <button type="submit" className="portal-action portal-action-primary" disabled={busy || (editor.action === 'merge' && !target)}>
            {busy ? 'Salvando…' : editor.action === 'merge' ? 'Confirmar mescla' : 'Salvar local'}
          </button>
        </div>
      </form>
    </PortalModalShell>}
  </section>;
}
