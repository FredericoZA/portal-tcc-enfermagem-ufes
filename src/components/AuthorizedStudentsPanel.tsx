import React, { useEffect, useMemo, useRef, useState } from 'react';
import { PortalModalShell } from './PortalModalShell';
import {
  ClipboardPaste,
  Download,
  FileSpreadsheet,
  Loader2,
  Link2,
  Plus,
  Upload,
  UserCheck,
} from 'lucide-react';
import { apiClient, ApiRequestError } from '../services/apiClient';
import type { AuthorizedStudent, ProcessRole } from '../types';
import {
  parseStudentImportFile,
  parseStudentImportText,
  type StudentImportRow,
} from '../utils/studentImport';
import { accessImportIssues } from '../utils/accessImportValidation';
import { ACCESS_EMAIL_LINKED_MESSAGE, canEditAccessListEmail } from '../utils/accessListEdit';
import { portalConfirm, portalNotice } from '../services/portalDialogs';
import { SearchPopover } from './SearchPopover';
import { HeaderSettingsPopover } from './HeaderSettingsPopover';
import { TableScrollWrapper } from './TableScrollWrapper';
import { SPREADSHEET_STATUS, SpreadsheetRowAction, SpreadsheetStatus } from './SpreadsheetRowControls';
import { loadTableConfig, type ColumnDef } from './TableColumnSelectorPanel';
import { loadGlobalTableConfig, type TableTextFormat } from '../utils/tableFormatters';
import { SettingsWorkspaceHeaderPortal } from './SettingsWorkspaceModal';
import { AccessEmailMergeDialog } from './AccessEmailMergeDialog';
import { accessEntryKey, accessGroupKey, groupAccessEntries } from '../utils/linkedEmailAccounts';

const whiteButton = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full border border-slate-300 bg-white px-3 py-1 text-[9px] font-black tracking-wide text-slate-900 shadow-none transition hover:bg-slate-50 disabled:opacity-50';
const popupActionButton = 'portal-button-primary inline-flex min-h-8 items-center justify-center gap-1.5 rounded-full border border-[var(--portal-brand-header)] bg-[var(--portal-brand-header)] px-3 py-1 text-[10px] font-black text-white shadow-none transition';
const inputClass = 'w-full min-h-8 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs text-slate-900 outline-none focus:border-slate-400';

const roleLabels: Record<ProcessRole, string> = {
  STUDENT: 'Aluno',
  ADVISOR: 'Orientador',
  CO_ADVISOR: 'Coorientador',
  EXAMINER: 'Examinador',
};
const roles: ProcessRole[] = ['STUDENT', 'ADVISOR', 'CO_ADVISOR', 'EXAMINER'];
function administrativeRole(entry: AuthorizedStudent): ProcessRole { return (entry.accessType || entry.roles?.[0] || 'STUDENT') as ProcessRole; }

const ACCESS_COLUMNS: ColumnDef[] = [
  { key: 'nome', label: 'Nome', isFixed: true },
  { key: 'email', label: 'E-mail' },
  { key: 'origin', label: 'Origem' },
  { key: 'active', label: 'Acesso' },
  { key: 'actions', label: 'Atividades' },
];
const MOBILE_CELLS: Record<string, string> = { nome: 'summary', active: 'status', actions: 'actions' };
const DEFAULT_ORDER = ACCESS_COLUMNS.map((column) => column.key);
const DEFAULT_VISIBLE = Object.fromEntries(ACCESS_COLUMNS.map((column) => [column.key, true]));

function CompactModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  if (typeof document === 'undefined') return null;
  return <PortalModalShell
    open
    title={title}
    onClose={onClose}
    icon={title === 'Envio de lista' ? FileSpreadsheet : UserCheck}
    maxWidthClass="max-w-3xl"
    bodyClassName="max-h-[78vh] p-3"
    zIndexClass="z-[1000012]"
  >{children}</PortalModalShell>;
}

export const AuthorizedStudentsPanel: React.FC<{ canManage: boolean; embedded?: boolean; openEmailMerge?: boolean }> = ({ canManage, embedded = false, openEmailMerge = false }) => {
  const initialConfig = loadTableConfig('authorized_access', DEFAULT_ORDER, DEFAULT_VISIBLE, 25);
  const [entries, setEntries] = useState<AuthorizedStudent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<ProcessRole>('STUDENT');
  const [search, setSearch] = useState('');
  const [recordsLimit, setRecordsLimit] = useState<number | 'all'>(initialConfig.recordsLimit || 25);
  const [columnOrder, setColumnOrder] = useState<string[]>(initialConfig.columnOrder || DEFAULT_ORDER);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>(initialConfig.visibleColumns || DEFAULT_VISIBLE);
  const [textFormat] = useState<TableTextFormat>(() => ({ ...loadGlobalTableConfig(), ...(initialConfig.textFormat || {}) }));
  const [importRows, setImportRows] = useState<StudentImportRow[]>([]);
  const [pasteText, setPasteText] = useState('');
  const [importFile,setImportFile]=useState<File|null>(null);
  const [reading,setReading]=useState(false);
  const [importError,setImportError]=useState('');
  const importRevision=useRef(0);
  const issues=useMemo(()=>accessImportIssues(importRows),[importRows]);
  const sourceChanged=()=>{importRevision.current++;setReading(false);setImportRows([]);setImportError('');};
  const [dragging,setDragging]=useState(false);
  const [modal, setModal] = useState<'add' | 'edit' | 'list' | 'link' | 'linked' | null>(canManage && openEmailMerge ? 'link' : null);
  const [managedLinkGroup, setManagedLinkGroup] = useState('');
  const [editingAccess, setEditingAccess] = useState<AuthorizedStudent | null>(null);
  const [editError, setEditError] = useState('');
  const canEditEmail = !editingAccess || (!editingAccess.linkedEmailGroup && canEditAccessListEmail(editingAccess));

  const openAccessEditor = (entry?: AuthorizedStudent) => {
    setEditingAccess(entry ?? null);
    setNome(entry?.nome ?? '');
    setEmail(entry?.email ?? '');
    setEditError('');
    setModal(entry ? 'edit' : 'add');
  };

  const load = async () => {
    setLoading(true);
    try { setEntries(await apiClient.getAuthorizedStudents()); }
    catch (error) { portalNotice(error instanceof Error ? error.message : 'Falha ao carregar a lista de acesso.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { void load(); }, []);

  const add = async (event: React.FormEvent) => {
    event.preventDefault(); setSaving(true);
    try {
      await apiClient.addAuthorizedStudent({ nome, email, role });
      setNome(''); setEmail(''); setRole('STUDENT'); setModal(null); await load();
    } catch (error) { portalNotice(error instanceof Error ? error.message : 'Falha ao cadastrar acesso.'); }
    finally { setSaving(false); }
  };

  const saveEdit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingAccess || saving) return;
    setSaving(true);
    setEditError('');
    try {
      const updated = await apiClient.updateAuthorizedStudent(editingAccess.id, {
        nome,
        ...(canEditEmail ? { email } : {}),
        expectedUpdatedAt: editingAccess.updatedAt,
      });
      setEntries(current => current.map(entry => entry.id === updated.id ? updated : entry));
      setModal(null);
    } catch (error) {
      setEditError(error instanceof Error ? error.message : 'Falha ao salvar o acesso.');
      if (error instanceof ApiRequestError && error.code === 'STALE_ACCESS') void load();
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (entry: AuthorizedStudent) => {
    try { await apiClient.updateAuthorizedStudent(entry.id, { active: !entry.active }); await load(); }
    catch (error) { portalNotice(error instanceof Error ? error.message : 'Falha ao alterar o acesso.'); }
  };

  const changeRole = async (entry: AuthorizedStudent, nextRole: ProcessRole) => {
    if (administrativeRole(entry) === nextRole) return;
    try { await apiClient.updateAuthorizedStudent(entry.id, { role: nextRole, replaceRole: true }); await load(); }
    catch (error) { portalNotice(error instanceof Error ? error.message : 'Falha ao alterar a qualidade de acesso.'); }
  };

  const remove = async (entry: AuthorizedStudent) => {
    if (!(await portalConfirm(`Excluir “${entry.email}” da lista de acesso? Os dados do TCC serão preservados.`, {
      title: 'Excluir acesso', confirmLabel: 'Excluir', tone: 'warning',
    }))) return;
    try { await apiClient.deleteAuthorizedStudent(entry.id); await load(); }
    catch (error) { portalNotice(error instanceof Error ? error.message : 'Falha ao excluir o acesso.'); }
  };

  const interpretImport = async () => {
    const revision=++importRevision.current;
    setReading(true);setImportError('');setImportRows([]);
    try {
      const rows=importFile?await parseStudentImportFile(importFile):parseStudentImportText(pasteText);
      if(revision!==importRevision.current)return;
      if(!rows.length)throw new Error('Nenhuma pessoa encontrada. Informe nome e e-mail, uma pessoa por linha.');
      setImportRows(rows);
    } catch(error) {
      if(revision===importRevision.current)setImportError(error instanceof Error?error.message:'Não foi possível ler a lista.');
    } finally {if(revision===importRevision.current)setReading(false);}
  };

  const confirmImport = async () => {
    if(reading||saving||!importRows.length||issues.length)return;
    setSaving(true);setImportError('');
    try {
      const result=await apiClient.importAuthorizedStudents(importRows);
      setImportRows([]);setPasteText('');setImportFile(null);setModal(null);await load();
      portalNotice(result.reused?'Esta lista já foi importada.':`${result.created} acesso(s) criado(s) e ${result.updated} atualizado(s).${result.preservedRevocations?' Acessos revogados permaneceram inativos.':''}`);
    } catch (error) {
      const details=error instanceof ApiRequestError&&error.issues?Object.entries(error.issues).map(([row,reason])=>`Linha ${row}: ${reason}`).join(' · '):'';
      setImportError((error instanceof Error?error.message:'Falha ao importar acessos.')+(details?' '+details:''));
    } finally {setSaving(false);}
  };

  const downloadExcelTemplate = () => {
    const link=document.createElement('a');
    link.href='/api/public/templates/access-list.xlsx';link.download='modelo_lista_acesso.xlsx';
    document.body.appendChild(link);link.click();link.remove();
  };

  const [preparingGoogleTemplate,setPreparingGoogleTemplate]=useState(false);
  const [googleTemplateUrl,setGoogleTemplateUrl]=useState('');
  const openGoogleSheetsTemplate = async () => {
    setPreparingGoogleTemplate(true);
    try {
      const result=await apiClient.getAccessListGoogleTemplate();
      if(!/^https:\/\/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]+\/copy$/.test(result.url))throw new Error('O servidor retornou um endereço de planilha inválido.');
      setGoogleTemplateUrl(result.url);
      window.open(result.url,'_blank','noopener,noreferrer');
    } catch (error) {
      if(error instanceof ApiRequestError&&error.code==='GOOGLE_TEMPLATE_UNAVAILABLE'){
        downloadExcelTemplate();
        portalNotice('Use o modelo formatado baixado. No Google Planilhas, use Arquivo > Importar > Fazer upload. Para abrir o modelo diretamente, conecte o Google Drive em Integrações.');
      }else portalNotice(error instanceof Error?error.message:'Não foi possível preparar o modelo.');
    } finally {setPreparingGoogleTemplate(false);}
  };

  const accessGroups = useMemo(() => groupAccessEntries(entries), [entries]);
  const openLinkedEmails = (groupId: string) => {
    setManagedLinkGroup(groupId);
    setModal('linked');
  };
  const managedEntries = accessGroups.find(group => group[0].linkedEmailGroup === managedLinkGroup) ?? [];
  const unlink = async (entry: AuthorizedStudent) => {
    if (!await portalConfirm(`Desvincular ${entry.email} desta conta?`)) return;
    setSaving(true);
    try { await apiClient.unlinkAccessEmail(entry.id); await load(); }
    catch (error) { portalNotice(error instanceof Error ? error.message : 'Falha ao remover o vínculo.'); }
    finally { setSaving(false); }
  };
  const filtered = useMemo(() => {
    const term = search.trim().toLocaleLowerCase('pt-BR');
    return accessGroups
      .filter(group => !term || group.some(entry => `${entry.nome} ${entry.email} ${roleLabels[administrativeRole(entry)] || ''} ${entry.origin || ''}`.toLocaleLowerCase('pt-BR').includes(term)))
      .sort(([first], [second]) => first.nome.localeCompare(second.nome, 'pt-BR', { sensitivity: 'base' }));
  }, [accessGroups, search]);
  const shown = filtered;
  const activeColumns = columnOrder.filter((key) => DEFAULT_ORDER.includes(key) && (visibleColumns[key] !== false || key === 'nome'));

  const addressList = (entries: AuthorizedStudent[]) => entries.map(entry =>
    <span className="block break-all" key={accessEntryKey(entry)}>{entry.email}</span>);
  const renderCell = (group: AuthorizedStudent[], key: string) => {
    const entry = group[0];
    const linked = group.length > 1;
    if (entry.linkedEmailGroup && key === 'actions' && canManage) return (
      <SpreadsheetRowAction action="link" label={`Gerenciar e-mails de ${entry.nome}`} disabled={saving}
        onClick={() => openLinkedEmails(entry.linkedEmailGroup!)} />
    );
    const adminRole = administrativeRole(entry);
    if (key === 'nome') return <>
      <span className="font-bold">{entry.nome}</span>
      <details className="portal-record-summary">
        <summary>Detalhes</summary>
        <dl className="space-y-1">
          <div><dt className="font-semibold">E-mail</dt><dd>{addressList(group)}</dd></div>
          <div><dt className="font-semibold">Origem</dt><dd>{entry.origin === 'MASTER_LIST' ? 'Lista / manual' : 'Processo'}</dd></div>
        </dl>
      </details>
    </>;
    if (key === 'email') return addressList(group);
    if (key === 'origin') return <span className="text-[9px] font-bold">{entry.origin === 'MASTER_LIST' ? 'Lista / manual' : 'Processo'}</span>;
    if (key === 'role') return canManage && entry.origin === 'MASTER_LIST'
      ? <select aria-label={`Qualidade de ${entry.nome}`} value={adminRole} onChange={(event) => void changeRole(entry, event.target.value as ProcessRole)} className="rounded-md border border-slate-300 bg-white px-2 py-1 text-[9px] font-bold">{roles.map((item) => <option key={item} value={item}>{roleLabels[item]}</option>)}</select>
      : <span className="text-[9px] font-bold">{roleLabels[adminRole]}</span>;
    if (key === 'active' && linked) {
      const activeCount = group.filter(member => member.active).length;
      const status = activeCount === group.length ? SPREADSHEET_STATUS.active
        : activeCount === 0 ? SPREADSHEET_STATUS.inactive : `${activeCount} de ${group.length} ativos`;
      return <SpreadsheetStatus active={activeCount === group.length} label={status}
        accessibleLabel={`Gerenciar status de ${entry.nome} (${activeCount} de ${group.length} ativos)`}
        disabled={saving} opensDialog onClick={canManage && entry.linkedEmailGroup ? () => openLinkedEmails(entry.linkedEmailGroup!) : undefined} />;
    }
    if (key === 'active') return <SpreadsheetStatus active={entry.active} accessibleLabel={`Acesso de ${entry.nome} ativo`}
      disabled={saving} onClick={canManage ? () => void toggle(entry) : undefined} />;
    if (key === 'actions') return canManage
      ? <div className="portal-record-actions flex items-center justify-center gap-1.5">
          <SpreadsheetRowAction action="edit" label={`Editar acesso de ${entry.nome}`} disabled={saving} onClick={() => openAccessEditor(entry)} />
          <SpreadsheetRowAction action="delete" label={`Excluir ${entry.nome}`} disabled={saving} onClick={() => void remove(entry)} />
        </div>
      : <span className="text-slate-300">—</span>;
    return '—';
  };

  const toolbar = <div className="flex flex-wrap items-center justify-end gap-1.5">
    {canManage && <>
      <button type="button" onClick={() => openAccessEditor()} className="portal-toolbar-icon-button" title="Adicionar acesso" aria-label="Adicionar acesso"><Plus className="h-3.5 w-3.5" /></button>
      <button type="button" onClick={() => {sourceChanged();setModal('list');}} className="portal-toolbar-icon-button" title="Enviar lista de acessos" aria-label="Enviar lista de acessos"><FileSpreadsheet className="h-3.5 w-3.5" /></button>
      <button type="button" onClick={() => setModal('link')} className="portal-toolbar-icon-button" title="Vincular e-mails" aria-label="Vincular e-mails"><Link2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
    </>}
    {canManage && <span className="portal-toolbar-group-divider" role="separator" aria-orientation="vertical" />}
    <SearchPopover value={search} onChange={setSearch} placeholder="Buscar por nome ou e-mail" textFormat={textFormat}/>
    <HeaderSettingsPopover recordsLimit={recordsLimit} setRecordsLimit={setRecordsLimit} allowedLimits={[25,50,100,'all']} allColumns={ACCESS_COLUMNS} visibleColumns={visibleColumns} setVisibleColumns={setVisibleColumns} columnOrder={columnOrder} setColumnOrder={setColumnOrder} storageKey="authorized_access" defaultColumnOrder={DEFAULT_ORDER} defaultVisibleColumns={DEFAULT_VISIBLE} defaultRecordsLimit={25} defaultTableTitle="Acesso"/>
  </div>;

  return <section id="authorized-access-panel" data-settings-sheet="true" data-embedded={embedded ? 'true' : 'false'} className={embedded ? 'flex min-h-0 flex-col' : 'overflow-hidden rounded-xl border border-slate-300 shadow-sm'} style={{ backgroundColor: embedded ? 'var(--portal-surface-panel)' : 'var(--portal-surface-page)' }}>
    {embedded ? <SettingsWorkspaceHeaderPortal>{toolbar}</SettingsWorkspaceHeaderPortal> : <header className="flex flex-wrap items-center justify-between gap-3 border-b-[16px] border-white px-3 py-2 text-white" style={{ backgroundColor: 'var(--portal-brand-header)' }}><div className="flex items-center gap-2"><UserCheck className="h-4 w-4"/><h3 className="text-xs font-black normal-case tracking-wide">Acesso</h3></div>{toolbar}</header>}

    <div className="portal-access-table-shell flex min-h-0 flex-1 flex-col p-0">
      <TableScrollWrapper fillHeight>
        <table className="portal-spreadsheet-table portal-responsive-records w-full min-w-[900px] border-collapse text-center text-xs">
          <thead><tr>{activeColumns.map((key) => <th key={key} data-portal-column-key={key} data-portal-mobile-cell={MOBILE_CELLS[key]} data-portal-filter-options={key === 'active' ? Object.values(SPREADSHEET_STATUS).join('|') : undefined} className={`px-3 py-1.5 text-[10px] font-black normal-case tracking-wide ${['active','actions'].includes(key) ? 'text-center' : ''}`}>{ACCESS_COLUMNS.find((column) => column.key === key)?.label || key}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-200">{(loading || shown.length === 0) && <tr><td colSpan={activeColumns.length} className="portal-sheet-empty-cell" role="status">{loading ? 'Carregando acessos…' : 'Nenhum acesso encontrado.'}</td></tr>}{shown.map((group) => <tr key={accessGroupKey(group[0])}>{activeColumns.map((key) => <td key={key} data-portal-mobile-cell={MOBILE_CELLS[key]} data-portal-filter-value={key === 'nome' ? group[0].nome : undefined} className={`px-3 py-1 text-slate-950 ${['active','actions'].includes(key) ? 'text-center' : ''}`}>{renderCell(group, key)}</td>)}</tr>)}</tbody>
        </table>
      </TableScrollWrapper>
    </div>

    {canManage && !loading && modal === 'link' && <AccessEmailMergeDialog groups={accessGroups} onClose={() => setModal(null)} onRefresh={load}
      onMerged={async () => { setModal(null); await load(); }} />}
    {modal === 'linked' && <CompactModal title="E-mails vinculados" onClose={() => { if (!saving) setModal(null); }}>
      {managedEntries.length === 0 && <p className="text-sm">Nenhum endereço vinculado.</p>}
      <ul className="divide-y">{managedEntries.map(entry => <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={accessEntryKey(entry)}>
        <strong className="min-w-0 break-words text-xs">{entry.email}</strong>
        <div className="portal-record-actions flex flex-wrap items-center gap-1.5">
          <SpreadsheetStatus active={entry.active} accessibleLabel={`Acesso de ${entry.email} ativo`} disabled={saving}
            onClick={() => void toggle(entry)} />
          <SpreadsheetRowAction action="edit" label={`Editar ${entry.email}`} disabled={saving} onClick={() => openAccessEditor(entry)} />
          <SpreadsheetRowAction action="unlink" label={`Desvincular ${entry.email}`} disabled={saving} onClick={() => void unlink(entry)} />
          <SpreadsheetRowAction action="delete" label={`Excluir ${entry.email}`} disabled={saving} onClick={() => void remove(entry)} />
        </div>
      </li>)}</ul>
      <div className="mt-3 flex justify-end"><button type="button" className={whiteButton} onClick={() => setModal(null)} disabled={saving}>Fechar</button></div>
    </CompactModal>}

    {modal === 'add' && <CompactModal title="Adicionar acesso" onClose={() => setModal(null)}><form onSubmit={add} className="space-y-2"><div className="grid gap-2 sm:grid-cols-2"><label><span className="mb-1 block text-[9px] font-black normal-case text-slate-600">Nome completo</span><input required value={nome} onChange={(event) => setNome(event.target.value)} className={inputClass} /></label><label><span className="mb-1 block text-[9px] font-black normal-case text-slate-600">E-mail</span><input required type="email" value={email} onChange={(event) => setEmail(event.target.value)} className={inputClass} placeholder="usuario@gmail.com" /></label></div><p className="text-[10px] leading-4 text-slate-600">O acesso é definido por esta lista. O e-mail não precisa pertencer a um domínio institucional.</p><div className="flex justify-end pt-1"><button disabled={saving} className={popupActionButton}>{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}Adicionar</button></div></form></CompactModal>}

    {modal === 'edit' && editingAccess && (
      <CompactModal title="Editar acesso" onClose={() => { if (!saving) setModal(null); }}>
        <form onSubmit={saveEdit} className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold">
              Nome completo
              <input required value={nome} onChange={event => setNome(event.target.value)} className={`${inputClass} mt-1`} disabled={saving} />
            </label>
            <label className="text-xs font-semibold">
              E-mail
              <input type="email" required value={email} onChange={event => setEmail(event.target.value)} className={`${inputClass} mt-1 read-only:bg-slate-100`} readOnly={!canEditEmail} disabled={saving} aria-describedby={canEditEmail ? undefined : 'access-email-linked'} />
            </label>
          </div>
          {!canEditEmail && <p id="access-email-linked" className="text-xs text-slate-600">{editingAccess.linkedEmailGroup ? 'Desvincule o endereço antes de alterá-lo.' : ACCESS_EMAIL_LINKED_MESSAGE}</p>}
          {editError && <p role="alert" className="text-xs text-rose-700">{editError}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className={whiteButton} onClick={() => setModal(null)} disabled={saving}>Cancelar</button>
            <button type="submit" className={popupActionButton} disabled={saving || !nome.trim()}>{saving ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </form>
      </CompactModal>
    )}

    {modal === 'list' && <CompactModal title="Envio de lista" onClose={() => {if(!saving){sourceChanged();setModal(null);}}}><div className="space-y-4" data-access-import="true">
      <div className="flex flex-wrap gap-2">
        <span className="text-xs text-slate-700">Modelos</span>
        <button type="button" onClick={() => void downloadExcelTemplate()} className={`${whiteButton} portal-button-secondary`}><Download className="h-3.5 w-3.5"/>Excel</button>
        {googleTemplateUrl?<a href={googleTemplateUrl} target="_blank" rel="noreferrer" className={`${whiteButton} portal-button-secondary`}><FileSpreadsheet className="h-3.5 w-3.5"/>Google Planilha</a>:<button type="button" onClick={() => void openGoogleSheetsTemplate()} disabled={preparingGoogleTemplate} className={`${whiteButton} portal-button-secondary`}>{preparingGoogleTemplate?<Loader2 className="h-3.5 w-3.5 animate-spin"/>:<FileSpreadsheet className="h-3.5 w-3.5"/>}Google Planilha</button>}
      </div>
      <div className={`rounded-xl border-2 border-dashed p-3 ${dragging?'border-[var(--portal-brand-header)]':'border-[var(--portal-border)]'} bg-white`}
        onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)}
        onDrop={event=>{event.preventDefault();setDragging(false);if(saving)return;sourceChanged();const file=event.dataTransfer.files[0];if(file){setImportFile(file);setPasteText('');}else{setPasteText(event.dataTransfer.getData('text/plain'));setImportFile(null);}}}>
        <label htmlFor="access-import-text" className="mb-2 block text-xs font-bold">Dados da lista de acesso</label>
        <div className="relative">
          <textarea id="access-import-text" aria-label="Dados da lista de acesso" aria-describedby="access-import-file-status" value={pasteText} disabled={saving} onChange={event=>{sourceChanged();setPasteText(event.target.value);setImportFile(null);}} rows={6} className={`${inputClass} block min-h-40 resize-y pb-14 font-mono`} placeholder={'Cole uma pessoa por linha: nome e e-mail, em qualquer ordem. Não precisa de cabeçalho.\nMaria Silva\tmaria@example.invalid'}/>
          <label className={`${whiteButton} absolute bottom-3 right-3 cursor-pointer focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-[var(--portal-brand-header)]`}><Upload className="h-3.5 w-3.5"/>Adicionar arquivo<input aria-label="Selecionar planilha ou PDF" disabled={saving} className="sr-only" type="file" accept=".xlsx,.csv,.txt,.pdf" onChange={event=>{const file=event.target.files?.[0];if(file){sourceChanged();setImportFile(file);setPasteText('');}event.currentTarget.value='';}}/></label>
        </div>
        <p id="access-import-file-status" className="mt-2 break-words text-xs text-slate-600" role="status">{importFile?`Arquivo: ${importFile.name}`:'XLSX, CSV, TXT ou PDF com texto selecionável, até 5 MB'}</p>
      </div>
      <div className="flex justify-end"><button type="button" disabled={reading||saving||(!importFile&&!pasteText.trim())} onClick={()=>void interpretImport()} className={popupActionButton}>{reading?<Loader2 className="h-3.5 w-3.5 animate-spin"/>:<ClipboardPaste className="h-3.5 w-3.5"/>}{reading?'Lendo lista…':'Interpretar dados'}</button></div>
      {reading&&<p role="status" className="text-xs">Lendo o arquivo e preparando a conferência…</p>}
      {importError&&<p role="alert" className="portal-instruction p-3 text-xs">{importError}</p>}
      {issues.length>0&&<div role="alert" className="portal-instruction p-3 text-xs"><p className="font-bold">Corrija a lista e clique em Interpretar dados novamente.</p><ul>{issues.slice(0,20).map(issue=><li key={issue.row}>Linha {issue.row}: {issue.reason}.</li>)}</ul>{issues.length>20&&<p>Mais {issues.length-20} linha(s) precisam de correção.</p>}</div>}
      {importRows.length>0&&<div className="overflow-hidden rounded-lg border border-slate-300 bg-white"><div className="border-b border-slate-200 px-3 py-2 text-xs font-bold">{importRows.length} pessoa(s) para conferência{importRows.length>100?' — exibindo as primeiras 100':''}</div><div className="max-h-48 overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-2">Linha</th><th className="p-2">Nome</th><th className="p-2">E-mail</th></tr></thead><tbody>{importRows.slice(0,100).map(row=><tr key={`${row.row}-${row.email}`}><td className="p-2">{row.row}</td><td className="p-2">{row.nome||'—'}</td><td className="p-2">{row.email||'—'}</td></tr>)}</tbody></table></div><div className="flex justify-end border-t p-2"><button type="button" disabled={saving||reading||issues.length>0} onClick={()=>void confirmImport()} className={popupActionButton}>{saving?'Importando…':`Importar ${importRows.length}`}</button></div></div>}
    </div></CompactModal>}
  </section>;
};
