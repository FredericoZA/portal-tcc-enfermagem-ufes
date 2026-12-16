import { displayParticipantInstitution, matchesParticipantInstitution } from '../utils/institutionName';
import {ASTEN_AUTOMATIC_GUIDANCE, ASTEN_SIGNATURE_GUIDANCE, GOV_BR_FALLBACK_LABEL} from '../utils/signatureGuidance';
import {documentSignatureCompleted} from '../utils/documentSignatureState';
import React, { useState, useEffect, useRef } from 'react';
import { PORTAL_LIVE_UPDATE_EVENT } from '../components/PortalLiveSync';
import { useAuth } from '../context/AuthContext';
import { apiClient } from '../services/apiClient';
import { useSignatureUpdates } from '../hooks/useSignatureUpdates';
import { ProcessData, SignatureJob, AstenIntegrationStatus } from '../types';
import { TableScrollWrapper } from '../components/TableScrollWrapper';
import { cleanPersonName, formatProfessorName, formatDateNumericWithWeekday, formatTime24h } from '../utils/formatters';
import {correctUppercaseTitlePassages} from '../utils/reviewedTccTitle';
import {academicName} from '../utils/personPresentation';
import { loadTableConfig, ColumnDef } from '../components/TableColumnSelectorPanel';
import { HeaderSettingsPopover } from '../components/HeaderSettingsPopover';
import { SearchPopover } from '../components/SearchPopover';
import { TccAbstractPopover } from '../components/TccAbstractPopover';
import { ColorfulHeaderIcon } from '../components/ColorfulHeaderIcon';
import { 
  TableTextFormat, 
  DEFAULT_TABLE_TEXT_FORMAT, 
  GLOBAL_TABLE_EVENT, 
  loadGlobalTableConfig,
  getTableStyles, 
  getFilterChipProps,
  formatColumnLabel, 
  formatCellText, 
  getColWidthClass,
  getEditableTableText,
  getColumnWeightClass
  ,inheritsGlobalTableAppearance
} from '../utils/tableFormatters';
import { TABLE_LAYOUTS_EVENT } from '../utils/portalAppearanceLinks';
import {
  Award,
  Download,
  CheckCircle2,
  Shield,
  CheckSquare,
  Square,
  Search,
  Clock,
  ArrowRight,
  FileText,
  Filter,
  List,
  FileSpreadsheet,
  AlertCircle,
  RotateCcw,
  FileSignature
} from 'lucide-react';
import { resolveInstallationProfile } from '../utils/installationProfile';
import { PORTAL_SEMANTIC_COLORS } from '../utils/portalSemanticTokens';
import { formatProcessLabel } from '../components/PortalProcessPill';
import {
  canSendDeclarationToAsten,
  hasArchivedDeclaration,
  canReviewDeclarationWithGovbr,
  createSignatureActionLock,
  dispatchDeclarationBatch,
  dispatchDeclarationToAsten,
  latestDeclarationJob,
  remainingSelectedDeclarations,
  type PresidencyProcess,
  type PresidencyQueueItem
} from '../utils/coordinatorSignatureActions';
import {GovbrSignatureModal} from '../components/GovbrSignatureModal';
import {PortalModalShell} from '../components/PortalModalShell';
import {AstenDeclarationBatchModal} from '../components/AstenDeclarationBatchModal';

const ALL_COORDINATOR_COLUMNS: ColumnDef[] = [
  { key: 'protocolo', label: 'Processo', isFixed: true },
  { key: 'envioStatus', label: 'Envio', isFixed: true },
  { key: 'defesaDataHora', label: 'Data' },
  { key: 'titulo', label: 'Título do Trabalho' },
  { key: 'aluno1', label: 'Aluno 1' },
  { key: 'aluno2', label: 'Aluno 2' },
  { key: 'orientador', label: 'Orientador(a)' },
  { key: 'membro1', label: 'Examinador 1' },
  { key: 'membro2', label: 'Examinador 2' },
  { key: 'coorientador', label: 'Coorientador(a)' },
  { key: 'resumo', label: 'Resumo' },
  { key: 'palavrasChave', label: 'Palavras-Chave' },
  { key: 'defesaLocal', label: 'Local' }
];

const DEFAULT_COORDINATOR_ORDER = ALL_COORDINATOR_COLUMNS.map((c) => c.key);

const DEFAULT_COORDINATOR_VISIBLE: Record<string, boolean> = {
  protocolo: true,
  envioStatus: true,
  defesaDataHora: true,
  titulo: true,
  aluno1: true,
  aluno2: true,
  orientador: true,
  membro1: false,
  membro2: false,
  coorientador: false,
  resumo: false,
  palavrasChave: false,
  defesaLocal: false,
};

interface CoordenadorPageProps {
  onSelectProcess: (processId: string) => void;
}

type CoordinatorRow = {
  process: PresidencyProcess;
  pending: boolean;
};

const COORDINATOR_DEFAULT_COLUMN_WIDTHS: Record<string, string> = {
  protocolo: 'w-[118px] min-w-[118px] max-w-[118px]',
  envioStatus: 'w-[138px] min-w-[138px] max-w-[138px]',
  defesaDataHora: 'w-[112px] min-w-[112px] max-w-[112px]',
  titulo: 'w-[320px] min-w-[320px]',
  aluno1: 'w-[170px] min-w-[170px]',
  aluno2: 'w-[170px] min-w-[170px]',
  orientador: 'w-[190px] min-w-[190px]',
  membro1: 'w-[190px] min-w-[190px]',
  membro2: 'w-[190px] min-w-[190px]',
  coorientador: 'w-[190px] min-w-[190px]',
  resumo: 'w-[100px] min-w-[88px]',
  palavrasChave: 'w-[180px] min-w-[180px]',
  defesaLocal: 'w-[160px] min-w-[160px]',
};

export const CoordenadorPage: React.FC<CoordenadorPageProps> = ({ onSelectProcess }) => {
  const { settings }=useAuth();
  const automaticAsten = settings?.automaticAstenEnabled === true;
  const installationProfile=resolveInstallationProfile(settings);
  const [queue, setQueue] = useState<PresidencyQueueItem[]>([]);
  const [allProcesses, setAllProcesses] = useState<PresidencyProcess[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'todos' | 'pendentes' | 'concluidos'>('pendentes');
  const [searchFilter, setSearchFilter] = useState('');
  const [signatureJobs, setSignatureJobs] = useState<SignatureJob[]>([]);
  const [govbrProcess,setGovbrProcess]=useState<PresidencyProcess|null>(null);
  const [govbrPickerOpen,setGovbrPickerOpen]=useState(false);
  const [astenReviewIds,setAstenReviewIds]=useState<string[]|null>(null);
  const [astenStatus, setAstenStatus] = useState<AstenIntegrationStatus | null>(null);
  const [signingIds, setSigningIds] = useState<string[]>([]);
  const [signingMessage, setSigningMessage] = useState('');
  const [dataLoadFailed, setDataLoadFailed] = useState(false);
  const signatureActionLock = useRef(createSignatureActionLock());
  
  // Selection state for batch operations
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Column visibility state using TableColumnSelectorPanel helper
  const initialCoordinatorConfig = loadTableConfig('coordinator', DEFAULT_COORDINATOR_ORDER, DEFAULT_COORDINATOR_VISIBLE, 25);
  const [columnOrder, setColumnOrder] = useState<string[]>(initialCoordinatorConfig.columnOrder);
  const [visibleColumns, setVisibleColumns] = useState<Record<string, boolean>>(initialCoordinatorConfig.visibleColumns);
  const [customLabels, setCustomLabels] = useState<Record<string, string>>(initialCoordinatorConfig.customLabels || {});
  const [columnWidths, setColumnWidths] = useState<Record<string, string | number>>(initialCoordinatorConfig.columnWidths || {});
  const [recordsLimit, setRecordsLimit] = useState<number | 'all'>(initialCoordinatorConfig.recordsLimit || 25);
  const [startDate, setStartDate] = useState(initialCoordinatorConfig.startDate || '');
  const [endDate, setEndDate] = useState(initialCoordinatorConfig.endDate || '');
  const [coordTextFormat, setCoordTextFormat] = useState<TableTextFormat>(() => ({
    ...loadGlobalTableConfig(),
    ...(initialCoordinatorConfig.textFormat || {})
  }));

  useEffect(() => {
    const handler = (e: any) => {
      const newFormat = (e && e.detail) ? e.detail : loadGlobalTableConfig();
      if (inheritsGlobalTableAppearance('coordinator')) setCoordTextFormat(prev => ({ ...prev, ...newFormat }));
    };
    if (inheritsGlobalTableAppearance('coordinator')) setCoordTextFormat(prev => ({ ...prev, ...loadGlobalTableConfig() }));
    window.addEventListener(GLOBAL_TABLE_EVENT, handler);
    const handlePublishedLayout = () => {
      const loaded = loadTableConfig('coordinator', DEFAULT_COORDINATOR_ORDER, DEFAULT_COORDINATOR_VISIBLE, 25);
      setColumnOrder(loaded.columnOrder);
      setVisibleColumns(loaded.visibleColumns);
      setCustomLabels(loaded.customLabels || {});
      setColumnWidths(loaded.columnWidths || {});
      setRecordsLimit(loaded.recordsLimit ?? 25);
      setStartDate(loaded.startDate || '');
      setEndDate(loaded.endDate || '');
      setCoordTextFormat(loaded.textFormat || loadGlobalTableConfig());
    };
    window.addEventListener(TABLE_LAYOUTS_EVENT, handlePublishedLayout);
    return () => {
      window.removeEventListener(GLOBAL_TABLE_EVENT, handler);
      window.removeEventListener(TABLE_LAYOUTS_EVENT, handlePublishedLayout);
    };
  }, []);

  const styles = getTableStyles(coordTextFormat);
  const isDarkTheme = (coordTextFormat.headerTheme || 'militar') !== 'clean' && (coordTextFormat.headerTheme || 'militar') !== 'slate' && (coordTextFormat.headerTheme || 'militar') !== 'light';

  // A fila nasce em uma ordem estável; interação de ordenação/filtro pertence ao menu canônico da coluna.
  const sortField: string = 'protocolo';

  // Label Map for columns
  const labelMap: Record<string, string> = {
    protocolo: 'Processo',
    envioStatus: 'Envio',
    defesaDataHora: 'Data',
    titulo: 'Título do Trabalho',
    aluno1: 'Aluno 1',
    aluno2: 'Aluno 2',
    orientador: 'Orientador(a)',
    membro1: '1º Membro',
    membro2: '2º Membro',
    coorientador: 'Coorientador(a)',
    resumo: 'Resumo',
    palavrasChave: 'Palavras-Chave',
    defesaLocal: 'Local'
  };


  const loadData = async (background = false) => {
    if (!background) setIsLoading(true);
    try {
      const [entries, integration] = await Promise.all([
        apiClient.getCoordinatorQueue(),
        apiClient.getAstenStatus()
      ]);
      const queueData=entries.filter(({process, jobs}) => process.status !== 'CONCLUIDO' && !hasArchivedDeclaration(process, jobs));
      const jobsData=entries.flatMap(item=>item.jobs);
      setQueue(queueData);
      setAllProcesses(entries.map(item=>item.process));
      setSignatureJobs(jobsData);
      setAstenStatus(integration || null);
      setDataLoadFailed(false);
      return { queue: queueData, jobs: jobsData };
    } catch (err) {
      console.error('Erro ao carregar dados do Presidente:', err);
      setDataLoadFailed(true);
      return null;
    } finally {
      if (!background) setIsLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    const update = () => { void loadData(true); };
    window.addEventListener(PORTAL_LIVE_UPDATE_EVENT,update);
    return () => window.removeEventListener(PORTAL_LIVE_UPDATE_EVENT,update);
  }, []);

  useSignatureUpdates({
    jobs: signatureJobs,
    enabled: !isLoading && !dataLoadFailed && signingIds.length === 0,
    fetchJobs: async () => (await apiClient.getCoordinatorQueue()).flatMap(item=>item.jobs),
    onChange: loadData,
  });

  const matchesFilters = (proc: PresidencyProcess) => {
    const defenseDate = proc.defesa?.startAt?.slice(0, 10) || '';
    if (startDate && (!defenseDate || defenseDate < startDate)) return false;
    if (endDate && (!defenseDate || defenseDate > endDate)) return false;
    const term = searchFilter.toLowerCase();
    return [proc.protocolo, proc.titulo, proc.aluno1?.nome, proc.orientador?.nome]
      .some(value => (value || '').toLowerCase().includes(term)) || matchesParticipantInstitution(proc, term);
  };
  const pendingItems = queue.filter(item => matchesFilters(item.process));
  const pendingIds = new Set(queue.map(item => item.process.id));
  const completedItems = allProcesses.filter(proc => !pendingIds.has(proc.id) && matchesFilters(proc));
  const archivedItems = completedItems.filter(proc => hasArchivedDeclaration(proc, signatureJobs));

  // Seleção em lote é aplicada sobre a visão atualmente exibida.
  const toggleSelectionGroup = (ids: string[]) => {
    setSelectedIds((current) => {
      const allSelected = ids.length > 0 && ids.every((id) => current.includes(id));
      return allSelected ? current.filter((id) => !ids.includes(id)) : Array.from(new Set([...current, ...ids]));
    });
  };

  const toggleSelectItem = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(item => item !== id) : [...prev, id]
    );
  };

  const getLatestDeclarationJob = (processId: string): SignatureJob | undefined => {
    const proc = allProcesses.find(process => process.id === processId);
    const current = latestDeclarationJob(signatureJobs.filter(job => job.sourceDataRevision === proc?.dataRevision), processId);
    return current || (proc?.status === 'CONCLUIDO'
      ? latestDeclarationJob(signatureJobs.filter(job => job.status === 'ARCHIVED' && job.driveSignedFileId), processId)
      : undefined);
  };

  const canSendAsten = (processId: string): boolean =>
    !automaticAsten && !dataLoadFailed && canSendDeclarationToAsten(queue, signatureJobs, processId);

  const canInspectAsten=(processId:string)=>{const proc=allProcesses.find(item=>item.id===processId);return Boolean(proc&&!dataLoadFailed&&!documentSignatureCompleted(signatureJobs,processId,'DECLARACAO',proc.dataRevision));};

  const canOpenGovbr=(proc:PresidencyProcess)=>!dataLoadFailed&&proc.status!=='CONCLUIDO'&&canReviewDeclarationWithGovbr(signatureJobs,proc.id,proc.dataRevision);

   const getDeclarationStatus = (processId: string, processStatus?: ProcessData['status']): { label: string; tone: string } => {
    const job = getLatestDeclarationJob(processId);
    if (!job) {
      return processStatus === 'CONCLUIDO'
        ? { label: 'Sem registro', tone: 'border-slate-300 bg-slate-100 text-slate-700' }
        : { label: 'Pendente', tone: 'border-amber-300 bg-amber-50 text-amber-900' };
    }
    if (job.provider === 'ASTEN' && (job.providerCreationState === 'UNCERTAIN' || job.providerDispatchState === 'UNCERTAIN')) {
      return { label: 'Conferir na Asten', tone: 'border-amber-400 bg-amber-100 text-amber-950' };
    }
    if (job.status === 'READY_FOR_REVIEW') return { label: job.provider==='GOV_BR'?(job.govbrReview?'Conferência ITI pendente':'Assinatura Gov.br pendente'):'Pronta para assinatura', tone: 'border-sky-300 bg-sky-50 text-sky-900' };
    if (job.status === 'APPROVED') return { label: 'Aprovada para envio', tone: 'border-sky-300 bg-sky-50 text-sky-900' };
    if (['WAITING_INTEGRATION', 'QUEUED'].includes(job.status)) return { label: job.provider === 'ASTEN' ? 'Na fila Asten' : 'Na fila', tone: 'border-sky-300 bg-sky-50 text-sky-900' };
    if (job.status === 'SENDING') return { label: 'Enviando', tone: 'border-sky-300 bg-sky-50 text-sky-900' };
    if (job.status === 'SENT') return { label: 'Aguardando assinatura', tone: 'border-blue-300 bg-blue-50 text-blue-900' };
    if (job.status === 'PARTIALLY_SIGNED') return { label: 'Parcialmente assinada', tone: 'border-indigo-300 bg-indigo-50 text-indigo-900' };
    if (job.status === 'SIGNED') return { label: 'Assinatura em conferência', tone: 'border-amber-300 bg-amber-50 text-amber-900' };
    if (job.status === 'DRIVE_SYNC_PENDING') return { label: 'Conferência ou arquivamento pendente', tone: 'border-amber-300 bg-amber-50 text-amber-900' };
    if (job.status === 'ARCHIVED') return { label: 'Assinada · arquivada', tone: 'border-emerald-300 bg-emerald-50 text-emerald-900' };
    if (job.status === 'PROVIDER_ERROR') return { label: 'Falha recuperável', tone: 'border-red-300 bg-red-50 text-red-900' };
    if (job.status === 'DECLINED') return { label: 'Recusada', tone: 'border-red-300 bg-red-50 text-red-900' };
    if (job.status === 'EXPIRED') return { label: 'Expirada', tone: 'border-red-300 bg-red-50 text-red-900' };
    return { label: 'Atenção', tone: 'border-red-300 bg-red-50 text-red-900' };
  };

  const handleSignDeclarations = async (processIds: string[]) => {
    await signatureActionLock.current.run(async () => {
      setSigningMessage('');
      setSigningIds([...new Set(processIds)]);
      try {
        const result = await dispatchDeclarationBatch(processIds, id =>
          dispatchDeclarationToAsten(queue, signatureJobs, id, apiClient)
        );
        // Também recarrega após erro de rede: o servidor pode ter concluído o envio.
        const refreshed = await loadData();
        setSelectedIds(current => remainingSelectedDeclarations(current, result, refreshed));
        const failures = result.failures.map(failure => {
          const process = allProcesses.find(item => item.id === failure.processId) ||
            queue.find(item => item.process?.id === failure.processId)?.process;
          return `${process?.protocolo || failure.processId}: ${failure.message}`;
        });
        const messages = [`${result.completedIds.length} declaração(ões) encaminhada(s) para assinatura pela Asten.`];
        if (failures.length) messages.push(`${failures.length} falha(s): ${failures.join(' | ')}`);
        if (result.unattemptedIds.length) messages.push(`${result.unattemptedIds.length} declaração(ões) não foram tentadas. Entre novamente antes de continuar.`);
        if (!refreshed) messages.push('Não foi possível atualizar a fila. Atualize as declarações antes de continuar.');
        setSigningMessage(messages.join(' '));
      } finally {
        setSigningIds([]);
      }
    });
  };

  const handleSignOne = async (processId: string) => {
    setAstenReviewIds([processId]);
  };

  const handleSignSelected = async () => {
    const ids = selectedIds.filter(id=>canInspectAsten(id));
    if (!ids.length) {
      setSigningMessage('Selecione uma declaração pendente para enviar ou acompanhar na Asten.');
      return;
    }
    setAstenReviewIds(ids);
  };

  const downloadBrowserFile = (blob: Blob, fileName: string) => {
    const url=URL.createObjectURL(blob); const link=document.createElement('a'); link.href=url; link.download=fileName; document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
  };

  const handleDownloadSignedDeclaration = async (proc: PresidencyProcess) => {
    setSigningMessage('');
    try {
      const { blob, fileName } = await apiClient.downloadProcessDocument(proc.id, 'doc-declaracao');
      downloadBrowserFile(blob, fileName);
    } catch (error) {
      setSigningMessage(error instanceof Error ? error.message : 'Não foi possível baixar a declaração assinada.');
    }
  };

  const renderSignatureButtons=(proc:PresidencyProcess)=>{
    if(proc.status==='CONCLUIDO'||documentSignatureCompleted(signatureJobs,proc.id,'DECLARACAO',proc.dataRevision))return null;
    const working=signingIds.length>0||dataLoadFailed;
    return <div className="flex flex-wrap items-center justify-center gap-1">
      {!automaticAsten && <button type="button" onClick={()=>handleSignOne(proc.id)} disabled={working} className="portal-sign-provider-btn portal-signature-provider-action" title="Revisar declaração para assinatura pela Asten"><Shield className="h-3.5 w-3.5"/>Asten</button>}
      {canOpenGovbr(proc) && <button type="button" onClick={()=>setGovbrProcess(proc)} disabled={working}
        className="portal-sign-provider-btn portal-signature-provider-action portal-govbr-fallback-action">
        <FileSignature className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>{GOV_BR_FALLBACK_LABEL}</span>
      </button>}
    </div>;
  };
  const renderSignatureActionCell=(proc:PresidencyProcess)=><td className={`${styles.cellPadClass} ${styles.borderClass} min-w-[210px] text-center align-middle`}>{renderSignatureButtons(proc)}</td>;

  const renderCompletedActionCell = (proc: PresidencyProcess) => {
    const job = getLatestDeclarationJob(proc.id);
    const archived = job?.status === 'ARCHIVED';
    return (
      <td className={`${styles.cellPadClass} ${styles.borderClass} w-[220px] min-w-[220px] text-center align-middle`}>
        {renderSignatureButtons(proc)}
        {archived ? (
          <button
            type="button"
            onClick={() => void handleDownloadSignedDeclaration(proc)}
            className="portal-sign-provider-btn"
            title="Baixar declaração assinada"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Baixar declaração</span>
          </button>
        ) : (
          <span className="text-slate-400">—</span>
        )}
      </td>
    );
  };

  const renderHeaderCell = (colKey: string) => {
    if (!visibleColumns[colKey]) return null;

    const colDef = ALL_COORDINATOR_COLUMNS.find(c => c.key === colKey);
    const rawLabel = colDef?.label || labelMap[colKey] || colKey;
    const formattedLabel = formatColumnLabel(colKey, rawLabel, coordTextFormat, customLabels);
    const defaultWidth = COORDINATOR_DEFAULT_COLUMN_WIDTHS[colKey] || 'min-w-[140px]';
    const widthClass = `${getColWidthClass(colKey, columnWidths, defaultWidth)} ${getColumnWeightClass(colKey, coordTextFormat)}`;

    return (
      <th
        key={colKey}
        data-portal-column-key={colKey}
        className={`${styles.headerThClass} ${styles.cellPadClass} ${widthClass} ${styles.headerWeightClass} ${styles.headerTextColorClass} ${styles.headerFontSizeClass} ${styles.headerCasingClass} ${styles.headerBorderClass} ${styles.headerAlignClass} align-middle select-none transition-colors group`}
      >
        <div className={`flex items-center justify-center ${styles.headerWrapClass}`}>
          <span>{formattedLabel}</span>
        </div>
      </th>
    );
  };

  const renderCell = (row: CoordinatorRow, colKey: string) => {
    if (!visibleColumns[colKey]) return null;

    const proc = row.process;
    const defaultWidth = COORDINATOR_DEFAULT_COLUMN_WIDTHS[colKey] || 'min-w-[140px]';
    const cellClass = `${styles.cellPadClass} ${getColWidthClass(colKey, columnWidths, defaultWidth)} ${getColumnWeightClass(colKey, coordTextFormat)} ${styles.borderClass} align-middle ${styles.cellAlignClass}`;

    switch (colKey) {
      case 'protocolo': {
        const job = getLatestDeclarationJob(proc.id);
        const signed = Boolean(job && ['SIGNED', 'DRIVE_SYNC_PENDING', 'ARCHIVED'].includes(job.status));
        const tone = signed
          ? PORTAL_SEMANTIC_COLORS.signature.signed
          : proc.status === 'CONCLUIDO'
            ? PORTAL_SEMANTIC_COLORS.neutral
            : PORTAL_SEMANTIC_COLORS.signature.pending;
        return (
          <td key={colKey} onClick={(e) => { e.stopPropagation(); onSelectProcess(proc.id); }} className={`${cellClass} cursor-pointer`} title="Abrir TCC">
            <span className="portal-process-pill" style={{ backgroundColor: tone.bg, borderColor: tone.border, color: tone.text }}>
              {formatProcessLabel(proc.protocolo || proc.id)}
            </span>
          </td>
        );
      }

      case 'envioStatus': {
        const signatureStatus = getDeclarationStatus(proc.id, proc.status);
        return (
          <td key={colKey} className={cellClass}>
            <span className="text-[10px] font-semibold text-slate-800">
              {signatureStatus.label}
            </span>
          </td>
        );
      }

      case 'defesaDataHora':
        return (
          <td key={colKey} className={`${cellClass} ${styles.cellWeightClass} ${styles.cellTextColorClass}`}>
            <div className={`flex items-center justify-center ${styles.cellFontSizeClass}`}>
              <span className="font-normal text-black">{proc.defesa?.startAt ? formatDateNumericWithWeekday(proc.defesa.startAt) : 'N/A'}</span>
            </div>
            {proc.defesa?.startAt && (
              <div className="text-[9.5px] font-mono font-normal text-black">{formatTime24h(proc.defesa.startAt)}</div>
            )}
          </td>
        );

      case 'titulo': {
        const displayTitle = correctUppercaseTitlePassages(proc.titulo || '');
        return (
          <td key={colKey} className={`${cellClass} ${styles.cellWeightClass} ${styles.cellTextColorClass}`}>
            <div className={`${styles.cellWrapClass} ${styles.cellFontSizeClass} max-w-sm mx-auto`} title={displayTitle}>
              {formatCellText('titulo', displayTitle, coordTextFormat)}
            </div>
          </td>
        );
      }
      case 'aluno1':
        return (
          <td key={colKey} className={cellClass}>
            <div className="w-full mx-auto">
              <div className={`${styles.cellWeightClass} ${styles.cellTextColorClass} ${styles.cellFontSizeClass} ${styles.cellWrapClass}`}>
                {formatCellText('aluno1', cleanPersonName(proc.aluno1?.nome || '—'), coordTextFormat)}
              </div>
            </div>
          </td>
        );

      case 'aluno2':
        return (
          <td key={colKey} className={cellClass}>
            <div className="w-full mx-auto">
              {proc.aluno2?.nome ? (
                <>
                  <div className={`${styles.cellWeightClass} ${styles.cellTextColorClass} ${styles.cellFontSizeClass} ${styles.cellWrapClass}`}>
                    {formatCellText('aluno2', cleanPersonName(proc.aluno2.nome), coordTextFormat)}
                    {proc.aluno3?.nome && <div className="mt-1"><strong>Aluno 3 · </strong>{formatCellText('aluno2', cleanPersonName(proc.aluno3.nome), coordTextFormat)}</div>}
                  </div>
                </>
              ) : (
                <span className="text-slate-400 font-mono text-[11px]">—</span>
              )}
            </div>
          </td>
        );

      case 'orientador':
        return (
          <td key={colKey} className={cellClass}>
            <div className="w-full mx-auto">
              <div className={`${styles.cellWeightClass} ${styles.cellTextColorClass} ${styles.cellFontSizeClass} ${styles.cellWrapClass}`}>
                {formatCellText('orientador', academicName(proc.orientador, 'abbreviated'), coordTextFormat)}
              </div>
              <div data-portal-institution="" className="text-[9px] text-slate-600 font-mono font-medium mt-0.5 leading-tight break-words">
                {displayParticipantInstitution(proc.orientador?.instituicao || installationProfile.defaultInstitutionName)}
              </div>
            </div>
          </td>
        );

      case 'membro1': {
        const members = (proc.banca || []).filter((b: any) => b.funcao !== 'ORIENTADOR');
        const memb = members[0];
        return (
          <td key={colKey} className={cellClass}>
            <div className="w-full mx-auto">
              {memb?.nome ? (
                <>
                  <div className={`${styles.cellWeightClass} ${styles.cellTextColorClass} ${styles.cellFontSizeClass} ${styles.cellWrapClass}`}>
                    {formatCellText('membro1', academicName(memb, 'abbreviated'), coordTextFormat)}
                  </div>
                  <div data-portal-institution="" className="text-[9px] text-slate-600 font-mono font-medium mt-0.5 leading-tight break-words">
                    {displayParticipantInstitution(memb.instituicao || installationProfile.defaultInstitutionName)}
                  </div>
                </>
              ) : (
                <span className="text-slate-400 font-mono text-[11px]">—</span>
              )}
            </div>
          </td>
        );
      }

      case 'membro2': {
        const members = (proc.banca || []).filter((b: any) => b.funcao !== 'ORIENTADOR');
        const memb = members[1];
        return (
          <td key={colKey} className={cellClass}>
            <div className="w-full mx-auto">
              {memb?.nome ? (
                <>
                  <div className={`${styles.cellWeightClass} ${styles.cellTextColorClass} ${styles.cellFontSizeClass} ${styles.cellWrapClass}`}>
                    {formatCellText('membro2', academicName(memb, 'abbreviated'), coordTextFormat)}
                  </div>
                  <div data-portal-institution="" className="text-[9px] text-slate-600 font-mono font-medium mt-0.5 leading-tight break-words">
                    {displayParticipantInstitution(memb.instituicao || installationProfile.defaultInstitutionName)}
                  </div>
                </>
              ) : (
                <span className="text-slate-400 font-mono text-[11px]">—</span>
              )}
            </div>
          </td>
        );
      }

      case 'coorientador':
        return (
          <td key={colKey} className={cellClass}>
            <div className="w-full mx-auto">
              {proc.coorientador?.nome ? (
                <>
                  <div className={`${styles.cellWeightClass} ${styles.cellTextColorClass} ${styles.cellFontSizeClass} ${styles.cellWrapClass}`}>
                    {formatCellText('coorientador', academicName(proc.coorientador, 'abbreviated'), coordTextFormat)}
                  </div>
                  <div data-portal-institution="" className="text-[9px] text-slate-600 font-mono font-medium mt-0.5 leading-tight break-words">
                    {displayParticipantInstitution(proc.coorientador.instituicao || installationProfile.defaultInstitutionName)}
                  </div>
                </>
              ) : (
                <span className="text-slate-400 font-mono text-[11px]">—</span>
              )}
            </div>
          </td>
        );

      case 'resumo': {
        return (
          <td key={colKey} data-portal-filter-value={proc.acervo?.resumoSintese || ''} className={cellClass}>
            <TccAbstractPopover summary={proc.acervo?.resumoSintese} processLabel={formatProcessLabel(proc.protocolo || proc.id)} />
          </td>
        );
      }

      case 'palavrasChave': {
        const keywords = (proc.acervo?.palavrasChave || []).slice(0, 5).join('; ');
        return (
          <td key={colKey} className={`${cellClass} text-slate-500`}>
            <div className={`${styles.cellWrapClass} ${styles.cellFontSizeClass} line-clamp-2 max-w-[150px] mx-auto`} title={keywords}>
              {formatCellText('palavrasChave', keywords, coordTextFormat)}
            </div>
          </td>
        );
      }

      case 'defesaLocal': {
        const loc = proc.defesa?.local || 'A definir';
        return (
          <td key={colKey} className={`${cellClass} text-slate-500`}>
            <div className={`${styles.cellWrapClass} ${styles.cellFontSizeClass} line-clamp-2 max-w-[150px] mx-auto`}>
              {formatCellText('defesaLocal', loc, coordTextFormat)}
            </div>
          </td>
        );
      }

      default:
        return null;
    }
  };

  const pendingRows: CoordinatorRow[] = pendingItems.map((item) => ({ process: item.process, pending: true }));
  const completedRows: CoordinatorRow[] = completedItems.map((process) => ({ process, pending: false }));

  const getSortedAndFilteredItems = (items: CoordinatorRow[]) => {
    return [...items].sort((itemA, itemB) => {
      const pA = itemA.process;
      const pB = itemB.process;

      let valA: any = '';
      let valB: any = '';

      switch (sortField) {
        case 'protocolo':
          valA = pA.protocolo || pA.id || '';
          valB = pB.protocolo || pB.id || '';
          break;
        case 'envioStatus':
          valA = getDeclarationStatus(pA.id, pA.status).label;
          valB = getDeclarationStatus(pB.id, pB.status).label;
          break;
        case 'defesaDataHora':
          valA = pA.defesa?.startAt || '';
          valB = pB.defesa?.startAt || '';
          break;
        case 'titulo':
          valA = pA.titulo || '';
          valB = pB.titulo || '';
          break;
        case 'aluno1':
          valA = pA.aluno1?.nome || '';
          valB = pB.aluno1?.nome || '';
          break;
        case 'aluno2':
          valA = pA.aluno2?.nome || '';
          valB = pB.aluno2?.nome || '';
          break;
        case 'orientador':
          valA = pA.orientador?.nome || '';
          valB = pB.orientador?.nome || '';
          break;
        case 'membro1': {
          const membersA = (pA.banca || []).filter((b: any) => b.funcao !== 'ORIENTADOR');
          const membersB = (pB.banca || []).filter((b: any) => b.funcao !== 'ORIENTADOR');
          valA = membersA[0]?.nome || '';
          valB = membersB[0]?.nome || '';
          break;
        }
        case 'membro2': {
          const membersA = (pA.banca || []).filter((b: any) => b.funcao !== 'ORIENTADOR');
          const membersB = (pB.banca || []).filter((b: any) => b.funcao !== 'ORIENTADOR');
          valA = membersA[1]?.nome || '';
          valB = membersB[1]?.nome || '';
          break;
        }
        case 'coorientador':
          valA = pA.coorientador?.nome || '';
          valB = pB.coorientador?.nome || '';
          break;
        case 'resumo':
          valA = pA.acervo?.resumoSintese || '';
          valB = pB.acervo?.resumoSintese || '';
          break;
        case 'palavrasChave':
          valA = (pA.acervo?.palavrasChave || []).join(' ');
          valB = (pB.acervo?.palavrasChave || []).join(' ');
          break;
        case 'defesaLocal':
          valA = pA.defesa?.local || '';
          valB = pB.defesa?.local || '';
          break;
        default:
          break;
      }

      if (typeof valA === 'string') valA = valA.toLowerCase();
      if (typeof valB === 'string') valB = valB.toLowerCase();

      if (valA < valB) return 1;
      if (valA > valB) return -1;
      return 0;
    });
  };

  const visibleRows = activeTab === 'pendentes'
    ? pendingRows
    : activeTab === 'concluidos'
      ? archivedItems.map(process => ({process, pending: false}))
      : [...pendingRows, ...completedRows];
  const sortedRows = getSortedAndFilteredItems(visibleRows);
  const visibleRowIds = sortedRows.filter(row => canSendAsten(row.process.id)||canOpenGovbr(row.process)).map((row) => row.process.id);
  const selectedGovbrProcesses=allProcesses.filter(proc=>selectedIds.includes(proc.id)&&canOpenGovbr(proc));
  const openSelectedGovbr=()=>{
    if(selectedGovbrProcesses.length===1)setGovbrProcess(selectedGovbrProcesses[0]);
    else if(selectedGovbrProcesses.length>1)setGovbrPickerOpen(true);
  };
  const allVisibleSelected = visibleRowIds.length > 0 && visibleRowIds.every((id) => selectedIds.includes(id));
  const toggleSelectAllVisible = () => toggleSelectionGroup(visibleRowIds);

  // A paginação é responsabilidade exclusiva do PortalSpreadsheetRuntime.
  // Renderizar a coleção completa evita dupla limitação e páginas incompletas.

  return (
    <div id="coordenador-page-root" className="space-y-3 max-w-7xl mx-auto py-1.5">
      {!automaticAsten&&astenReviewIds&&<AstenDeclarationBatchModal processIds={astenReviewIds} onRefresh={()=>{void loadData();}} onClose={()=>setAstenReviewIds(null)} onSend={ids=>{setAstenReviewIds(null);void handleSignDeclarations(ids);}}/>}
      {govbrPickerOpen&&<PortalModalShell open title="Declarações para assinatura gov.br" icon={FileSignature} onClose={()=>setGovbrPickerOpen(false)} maxWidthClass="max-w-2xl" bodyClassName="max-h-[70dvh] overflow-y-auto p-4" footer={<button type="button" className="portal-action" onClick={()=>setGovbrPickerOpen(false)}>Fechar</button>}><div className="space-y-2">{selectedGovbrProcesses.map(proc=><button type="button" key={proc.id} className="flex w-full flex-col gap-1 rounded-lg border border-slate-300 bg-white p-3 text-left text-xs hover:border-emerald-700" onClick={()=>{setGovbrPickerOpen(false);setGovbrProcess(proc);}}><strong>{proc.protocolo}</strong><span>{proc.titulo}</span></button>)}</div></PortalModalShell>}
      {govbrProcess&&<GovbrSignatureModal key={govbrProcess.id} process={govbrProcess} initialJob={latestDeclarationJob(signatureJobs.filter(job=>job.sourceDataRevision===govbrProcess.dataRevision),govbrProcess.id,'GOV_BR')} onChange={job=>{setSignatureJobs(current=>[...current.filter(item=>item.id!==job.id),job]);if(job.status==='ARCHIVED')setSelectedIds(current=>current.filter(id=>id!==job.processId));}} onClose={()=>{setGovbrProcess(null);void loadData();}}/>}
      {signingMessage && (
        <div role="status" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-800">
          {signingMessage}
        </div>
      )}
      {dataLoadFailed && (
        <div role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          Não foi possível carregar o estado atual das assinaturas. Atualize as declarações para continuar.
        </div>
      )}
      {activeTab !== 'concluidos' && automaticAsten && astenStatus?.dispatchEnabled && <p className="portal-instruction px-3 py-2 text-xs">{ASTEN_AUTOMATIC_GUIDANCE}</p>}
      {activeTab !== 'concluidos' && !automaticAsten && astenStatus?.dispatchEnabled && <p className="portal-instruction px-3 py-2 text-xs">{ASTEN_SIGNATURE_GUIDANCE}</p>}
      {activeTab !== 'concluidos' && astenStatus && !astenStatus.dispatchEnabled && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          {automaticAsten ? 'O envio automático pelo Asten está pendente de configuração. Se necessário, utilize o Gov.br.' : 'Asten ainda requer configuração para despacho. As declarações elegíveis também podem ser assinadas no Gov.br, com conferência manual no VALIDAR/ITI.'}
        </div>
      )}

      {/* CABEÇALHO UNIFICADO DA COORDENAÇÃO */}
      <section className="space-y-3">
        {/* UNIFIED GRAY HEADER + TABLE CARD */}
        <div data-portal-sheet="president" data-portal-has-filter="true" className={`portal-sheet-frame bg-white border border-slate-300 rounded-2xl shadow-sm overflow-hidden ${styles.fontFamilyClass}`} style={styles.rootStyle}>
          {/* Header Banner */}
          <div className={`${styles.bannerHeaderClass} border-b transition-colors`} style={styles.bannerHeaderStyle}>
            {/* Main Title Row */}
            <div data-portal-sheet-title="true" className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 px-3.5 py-3 sm:px-4 sm:py-3.5">
              <div className="flex items-center gap-2">
                <ColorfulHeaderIcon type="coordination" textFormat={coordTextFormat} />
                <h1 className="text-base sm:text-lg font-black normal-case tracking-tight leading-snug">
                  {getEditableTableText(customLabels, '__tableTitle', 'Gestão e Assinatura de Declarações')}
                </h1>
              </div>

              <div className="portal-sheet-toolbar shrink-0">
                <div className="portal-sheet-toolbar-actions">
                  {selectedIds.length>0&&<span role="status" className="rounded-full border border-white/50 px-2 py-1 text-[10px] font-bold text-white">{selectedIds.length} selecionado(s)</span>}
                  {(
                    <>
                      {!automaticAsten && <button type="button" disabled={dataLoadFailed || selectedIds.length===0 || signingIds.length > 0} onClick={handleSignSelected} className="portal-sign-bulk-btn portal-signature-provider-action" title="Assinar selecionados pela Asten"><Shield className="h-3.5 w-3.5"/><span>Asten</span></button>}
                      <button type="button" disabled={dataLoadFailed || selectedGovbrProcesses.length===0 || signingIds.length > 0}
                        onClick={openSelectedGovbr} className="portal-sign-bulk-btn portal-signature-provider-action portal-govbr-fallback-action"
                        title="Assinar selecionados pelo Gov.br" aria-label={`Assinar selecionados pelo ${GOV_BR_FALLBACK_LABEL}`}>
                        <FileSignature className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{GOV_BR_FALLBACK_LABEL}</span>
                      </button>
                    </>
                  )}
                </div>
                <div className="portal-sheet-toolbar-terminal">
                  <SearchPopover
                    value={searchFilter}
                    onChange={setSearchFilter}
                    placeholder="Buscar declarações..."
                    textFormat={coordTextFormat}
                  />
                  <HeaderSettingsPopover
                    recordsLimit={recordsLimit}
                    setRecordsLimit={setRecordsLimit}
                    allowedLimits={[25, 50, 100, 'all']}
                    allColumns={ALL_COORDINATOR_COLUMNS}
                    visibleColumns={visibleColumns}
                    setVisibleColumns={setVisibleColumns}
                    columnOrder={columnOrder}
                    setColumnOrder={setColumnOrder}
                    storageKey="coordinator"
                    customLabels={customLabels}
                    setCustomLabels={setCustomLabels}
                    defaultColumnOrder={DEFAULT_COORDINATOR_ORDER}
                    defaultVisibleColumns={DEFAULT_COORDINATOR_VISIBLE}
                    defaultRecordsLimit={25}
                    columnWidths={columnWidths}
                    setColumnWidths={setColumnWidths}
                    textFormat={coordTextFormat}
                    setTextFormat={setCoordTextFormat}
                    startDate={startDate}
                    setStartDate={setStartDate}
                    endDate={endDate}
                    setEndDate={setEndDate}
                    defaultTableTitle="Gestão e Assinatura de Declarações"
                    defaultFilterTitle="Filtrar declarações"
                  />
                </div>
              </div>
            </div>

            {/* INTEGRATED TOOLBAR BAR (Single clean dividing line) */}
            <div data-portal-sheet-filter="true" className="portal-coordinator-filter-row flex flex-wrap items-center justify-between gap-3 text-xs">
              {/* Filter Row Switcher with FILTRAR prefix following site standard */}
              <div className="flex items-center gap-2 shrink-0">
                <span className="portal-filter-label shrink-0 mr-1 opacity-80">
                  Filtrar:
                </span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {([
                    { key: 'todos', label: 'Todos', count: pendingItems.length + completedItems.length, tab: 'todos' as const },
                    { key: 'pendentes', label: getEditableTableText(customLabels, '__tabPendentes', 'Pendentes'), count: pendingItems.length, tab: 'pendentes' as const },
                    { key: 'assinadas', label: getEditableTableText(customLabels, '__tabConcluidos', 'Assinadas'), count: archivedItems.length, tab: 'concluidos' as const }
                  ]).map((filter) => {
                    const isSelected = activeTab === filter.tab;
                    const chip = getFilterChipProps(filter.key, isSelected, coordTextFormat, filter.label);
                    const semanticTone = filter.key === 'todos'
                      ? PORTAL_SEMANTIC_COLORS.neutral
                      : filter.key === 'assinadas'
                        ? PORTAL_SEMANTIC_COLORS.signature.signed
                        : PORTAL_SEMANTIC_COLORS.signature.pending;
                    return (
                      <button
                        key={filter.key}
                        type="button"
                        onClick={() => { setActiveTab(filter.tab); setSelectedIds([]); }}
                        data-selected={isSelected ? 'true' : 'false'}
                        aria-pressed={isSelected}
                        style={{ backgroundColor: filter.key === 'todos' ? 'var(--portal-surface-inner)' : semanticTone.bg, color: semanticTone.text, borderColor: semanticTone.border, opacity: filter.key === 'todos' || isSelected ? 1 : 0.82 }}
                        className="portal-standard-filter-chip portal-table-filter-chip cursor-pointer transition-colors shrink-0 select-none"
                        title={`Filtrar por declarações ${filter.label.toLowerCase()}`}
                      >
                        <span className="portal-filter-dot w-2 h-2 rounded-full shrink-0 shadow-2xs" style={{ backgroundColor: semanticTone.border }} />
                        <span className="whitespace-nowrap font-extrabold">{chip.label}</span>
                        <span className="text-[9px] px-1.5 py-0.2 rounded-full font-black shadow-2xs" style={{ backgroundColor: semanticTone.border, color: '#ffffff' }}>{filter.count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* CONTEÚDO PRINCIPAL: uma única planilha para Todos, Pendentes e Assinadas */}
          <div className="w-full">
            {isLoading ? (
              <div className="p-12 text-center text-xs font-semibold text-slate-500">
                Carregando declarações...
              </div>
            ) : sortedRows.length === 0 ? (
              <div className="p-12 text-center bg-slate-50 text-slate-600 text-xs font-medium">
                {activeTab === 'pendentes'
                  ? 'Não há declarações pendentes com os filtros atuais.'
                  : activeTab === 'concluidos'
                    ? 'Não há declarações assinadas com os filtros atuais.'
                    : 'Não há declarações com os filtros atuais.'}
              </div>
            ) : (
              <TableScrollWrapper>
                <table className="w-full text-center border-collapse text-xs">
                  <thead className={`${styles.headerTheadClass} ${styles.headerTextColorClass} ${styles.headerFontSizeClass} ${styles.headerWeightClass} ${styles.headerCasingClass} ${styles.headerBorderClass}`} style={styles.theadStyle}>
                    <tr>
                      <th data-portal-selection-column="true" data-portal-column-label="Seleção" className={`${styles.headerThClass} ${styles.cellPadClass} w-10 text-center align-middle ${styles.headerBorderClass}`}>
                        <button
                          type="button"
                          onClick={toggleSelectAllVisible}
                          disabled={signingIds.length > 0 || visibleRowIds.length === 0}
                          className={`cursor-pointer ${isDarkTheme ? 'text-white/80 hover:text-white' : 'text-slate-600 hover:text-emerald-800'} flex justify-center mx-auto`}
                          title="Selecionar/Deselecionar declarações disponíveis"
                          aria-label="Selecionar ou deselecionar declarações disponíveis"
                        >
                          {allVisibleSelected ? (
                            <CheckSquare className={`w-4 h-4 ${isDarkTheme ? 'text-emerald-300' : 'text-emerald-700'}`} />
                          ) : (
                            <Square className={`w-4 h-4 ${isDarkTheme ? 'text-white/60' : 'text-slate-500'}`} />
                          )}
                        </button>
                      </th>
                      {columnOrder.map((colKey) => renderHeaderCell(colKey))}
                      <th className={`${styles.headerThClass} ${styles.cellPadClass} w-[220px] min-w-[220px] text-center align-middle ${styles.headerBorderClass}`}>
                        <span>Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 bg-white">
                    {sortedRows.map((row) => {
                      const proc = row.process;
                      const isSelected = selectedIds.includes(proc.id);
                      return (
                        <tr
                          key={`${row.pending ? 'pending' : 'completed'}-${proc.id}`}
                          className={`transition-colors text-black ${isSelected ? 'bg-emerald-50/40' : 'hover:bg-slate-50'}`}
                        >
                          <td data-portal-selection-column-cell="true" data-portal-filter-value={isSelected ? 'Selecionado' : 'Não selecionado'} className={`${styles.cellPadClass} ${styles.borderClass} text-center align-middle`}>
                            <button
                              type="button"
                              onClick={() => toggleSelectItem(proc.id)}
                              disabled={signingIds.length > 0 || dataLoadFailed}
                              className="cursor-pointer text-slate-400 hover:text-emerald-700 flex justify-center mx-auto disabled:cursor-not-allowed disabled:opacity-30"
                              aria-label={isSelected ? 'Desmarcar item' : 'Selecionar item'}
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4.5 h-4.5 text-emerald-700" />
                              ) : (
                                <Square className="w-4.5 h-4.5 text-slate-500" />
                              )}
                            </button>
                          </td>
                          {columnOrder.map((colKey) => renderCell(row, colKey))}
                          {row.pending
                            ? renderSignatureActionCell(proc)
                            : renderCompletedActionCell(proc)}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </TableScrollWrapper>
            )}
          </div>
        </div>
      </section>

    </div>
  );
};
