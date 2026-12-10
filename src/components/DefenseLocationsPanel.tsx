import { useEffect, useState, type FormEvent } from 'react';
import { Link2, MapPin, Pencil, Plus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiClient, ApiRequestError } from '../services/apiClient';
import { defenseLocationNameKey, type DefenseLocationCatalog, type DefenseVenue, type DefenseVenueChange } from '../utils/reservationLocation';
import { PortalModalShell } from './PortalModalShell';
import { SettingsWorkspaceHeaderPortal } from './SettingsWorkspaceModal';
import { TableScrollWrapper } from './TableScrollWrapper';

type LocationEditor =
  | { action: 'add' }
  | { action: 'edit' | 'merge'; venue: DefenseVenue };

export function DefenseLocationsPanel() {
  const { refreshAuth } = useAuth();
  const [catalog, setCatalog] = useState<DefenseLocationCatalog>();
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<LocationEditor>();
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
  const target = entries.find(venue => venue.id === targetId);

  function openEditor(next: LocationEditor) {
    setName(next.action === 'edit' ? next.venue.label : '');
    setTargetId('');
    setError('');
    setEditor(next);
  }

  async function save(change: DefenseVenueChange) {
    if (!catalog || busy) return;
    setBusy(true);
    setError('');
    try {
      setCatalog(await apiClient.changeDefenseLocations(catalog.revision, change));
      setEditor(undefined);
      await refreshAuth().catch(() => undefined);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Falha ao salvar o local.');
      if (reason instanceof ApiRequestError && reason.status === 409) {
        setEditor(undefined);
        setAttempt(previous => previous + 1);
      }
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!editor) return;
    if (editor.action === 'merge') void save({action:'merge', id:editor.venue.id, targetId});
    else if (editor.action === 'edit') void save({action:'edit', id:editor.venue.id, label:name});
    else void save({action:'add', label:name});
  }

  return <section aria-label="Catálogo de locais" data-settings-sheet="true" className="flex min-h-0 flex-col">
    <SettingsWorkspaceHeaderPortal>
      <button type="button" className="portal-toolbar-icon-button" title="Adicionar local" aria-label="Adicionar local"
        disabled={!catalog || busy} onClick={() => openEditor({action:'add'})}><Plus className="h-4 w-4" aria-hidden /></button>
    </SettingsWorkspaceHeaderPortal>
    <div className="flex flex-wrap items-center gap-3 p-3">
      <input type="search" className="portal-input max-w-sm" aria-label="Buscar locais" placeholder="Buscar por nome ou nome vinculado"
        value={search} onChange={event => setSearch(event.target.value)} />
      <p className="text-xs text-slate-600">Os locais ativos aparecem no formulário de cadastro.</p>
    </div>
    {!editor && error && <div className="px-3 pb-3">
      <p role="alert" className="text-sm text-rose-800">{error}</p>
      {!catalog && <button type="button" className="portal-action mt-2" onClick={() => {setError('');setAttempt(value => value + 1);}}>Tentar novamente</button>}
    </div>}
    <TableScrollWrapper fillHeight>
      <table className="portal-spreadsheet-table w-full min-w-[650px] border-collapse text-xs">
        <thead><tr>
          <th scope="col" className="px-3 py-2 text-left">Local</th>
          <th scope="col" className="px-3 py-2 text-left">Nomes vinculados</th>
          <th scope="col" className="px-3 py-2 text-center">Reserva</th>
          <th scope="col" className="px-3 py-2 text-center">Status</th>
          <th scope="col" className="px-3 py-2 text-center">Ações</th>
        </tr></thead>
        <tbody className="divide-y divide-slate-200">
          {!rows.length && <tr><td colSpan={5} className="portal-sheet-empty-cell" role="status">
            {catalog ? 'Nenhum local encontrado.' : error ? 'Lista indisponível.' : 'Carregando locais…'}
          </td></tr>}
          {rows.map(venue => <tr key={venue.id}>
            <th scope="row" className="max-w-[19rem] px-3 py-2 text-left font-semibold">{venue.label}</th>
            <td className="max-w-[22rem] px-3 py-2 text-left">
              {venue.aliases.length ? <details><summary className="cursor-pointer">{venue.aliases.length} {venue.aliases.length === 1 ? 'nome vinculado' : 'nomes vinculados'}</summary>
                <ul className="mt-1 space-y-1">{venue.aliases.map(alias => <li key={alias}>{alias}</li>)}</ul>
              </details> : '—'}
            </td>
            <td className="px-3 py-2 text-center">{venue.department ? 'Secretaria' : 'Orientador'}</td>
            <td className="px-3 py-2 text-center">
              <button type="button" role="switch" aria-checked={venue.active} aria-label={`${venue.label} ativo no cadastro`}
                className={`portal-action ${venue.active ? 'border-emerald-300 text-emerald-800' : 'text-slate-600'}`}
                disabled={busy} onClick={() => void save({action:'toggle',id:venue.id,active:!venue.active})}>
                {venue.active ? 'Ativo' : 'Inativo'}
              </button>
            </td>
            <td className="px-3 py-2">
              <div className="flex justify-center gap-2">
                <button type="button" className="portal-toolbar-icon-button" disabled={busy} title="Editar local"
                  aria-label={`Editar ${venue.label}`} onClick={() => openEditor({action:'edit',venue})}><Pencil className="h-3.5 w-3.5" aria-hidden /></button>
                <button type="button" className="portal-toolbar-icon-button" disabled={busy} title="Mesclar local"
                  aria-label={`Mesclar ${venue.label}`} onClick={() => openEditor({action:'merge',venue})}><Link2 className="h-3.5 w-3.5" aria-hidden /></button>
              </div>
            </td>
          </tr>)}
        </tbody>
      </table>
    </TableScrollWrapper>

    {editor && <PortalModalShell open title={editor.action === 'merge' ? 'Mesclar locais' : editor.action === 'edit' ? 'Editar local' : 'Adicionar local'}
      icon={editor.action === 'merge' ? Link2 : MapPin} maxWidthClass="max-w-lg" zIndexClass="z-[1000012]"
      closeOnEscape={!busy} onClose={() => { if (!busy) setEditor(undefined); }}>
      <form onSubmit={submit} className="space-y-4">
        {editor.action === 'merge' ? <>
          <p className="text-sm">O nome <strong>{editor.venue.label}</strong> e suas grafias vinculadas passarão a apontar para o local escolhido.</p>
          <label className="block text-sm font-semibold">Local de destino
            <select className="portal-input mt-1" value={targetId} onChange={event => setTargetId(event.target.value)} required disabled={busy}>
              <option value="">Selecione…</option>
              {entries.filter(venue => venue.id !== editor.venue.id).map(venue => <option key={venue.id} value={venue.id}>{venue.label}{venue.active ? '' : ' (inativo)'}</option>)}
            </select>
          </label>
          {target && <p className="text-sm">O cadastro seguirá o status do destino. O pedido de reserva será enviado {target.department ? 'à secretaria' : 'ao orientador'}.</p>}
        </> : <label className="block text-sm font-semibold">Nome do local
          <input className="portal-input mt-1" value={name} onChange={event => setName(event.target.value)} required maxLength={250} disabled={busy} />
        </label>}
        {error && <p role="alert" className="text-sm text-rose-800">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="portal-action" disabled={busy} onClick={() => setEditor(undefined)}>Fechar</button>
          <button type="submit" className="portal-action portal-action-primary" disabled={busy}>
            {busy ? 'Salvando…' : editor.action === 'merge' ? 'Confirmar mescla' : 'Salvar local'}
          </button>
        </div>
      </form>
    </PortalModalShell>}
  </section>;
}
