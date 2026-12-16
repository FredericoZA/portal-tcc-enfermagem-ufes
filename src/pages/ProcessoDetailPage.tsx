import {PublicationDateField} from '../components/PublicationDateField';
import {publicationDateError,embargoNotice,validPublicationDate,publicationDay} from '../utils/publicationDate';
import {contactCheckLabel, type RegistrationContactField} from '../utils/registrationContactVerification';
import {isEmailHeaderAddress} from '../utils/emailAddress';
import { finalDeliveryBlocker } from '../utils/finalDeliveryGate';
import {PublicRepositoryFileActions} from '../components/PublicRepositoryFileActions';
import {openDriveDocument} from '../utils/driveDocumentAccess';
import {normalizeAcademicKeyword} from '../utils/academicTextCase';
import { displayParticipantInstitution } from '../utils/institutionName';
import {hasPendingSigners,signatureSignerNote,currentDocumentSignatureJob,frozenGovbrDownloadJob} from '../utils/signatureRecipientPresentation';
import {repositorySubmissionConfirmed} from '../utils/repositorySubmissionConfirmation';
import {hasPendingAutomaticSignature} from '../utils/pendingAutomaticSignature';
import {documentSignatureProgress,signatureProgressDescription} from '../utils/documentSignatureProgress';
import {unsignedAtaPreviewSource} from '../utils/unsignedAtaPreview';
import {AuditLogsPage} from './AuditLogsPage';
import type {PublicationChoiceView} from '../types/publicationChoice';
import {formatDateTimeWithWeekday} from '../utils/formatters';
import {participantRole} from '../utils/officialParticipants';
import {WorkflowRecoveryPanel} from '../components/WorkflowRecoveryPanel';
import {ProcessSummaryCard} from '../components/ProcessSummaryCard';
import {processDataReviewBlocker} from '../utils/processDataReview';
import {LegacyAdministrativeDocuments} from '../components/LegacyAdministrativeDocuments';
import {ProcessDocumentCard, ProcessDocumentsPanel, ReservationReceiptCard} from '../components/ProcessDocumentCard';
import {publicProcessDetail} from '../utils/publicProcessDetail';
import {currentAtaArchived,documentSignatureCompleted,signatureDocumentRevision} from '../utils/documentSignatureState';
import {defenseEndAt} from '../utils/defenseSchedule';
import {STUDENT_TREATMENTS,FACULTY_TREATMENTS,COMMITTEE_TREATMENTS,ACADEMIC_DEGREES,plainPersonName} from '../utils/personPresentation';
import {downloadPortalDocument} from '../utils/documentDownload';
import {auditChanges} from '../utils/processAudit';
import {selectedDocumentArchive} from '../utils/selectedDocumentArchive';
import {administrativeDocumentAvailability,administrativeDocumentLabels,administrativeDownloadOptions,documentCountLabel,publicationDeclined,finalDeliveryMessage} from '../utils/finalDeliveryPresentation';
import { ASTEN_SIGNATURE_GUIDANCE, automaticAstenDocumentStatus, GOV_BR_FALLBACK_LABEL } from '../utils/signatureGuidance';
import {InlineProcessField} from '../components/InlineProcessField';
import {localDateTimeToIso,isRegistrationIdentifierField} from '../utils/operationalConfig';
import {readProcessLink,setProcessLink,processWorkflowSection,type ProcessSection} from '../utils/processLink';
import { portalConfirm, portalNotice, portalPrompt } from '../services/portalDialogs';
import { withBlockingPortalOperation } from '../services/portalOperations';
import { AdvisorEvaluationPanel } from '../components/AdvisorEvaluationPanel';
import React, { useState, useEffect, useRef } from 'react';
import { ProcessData, ProcessDocument, ProcessRole, SignatureJob } from '../types';
import type { PrivateLegacyAcademicView } from '../types/legacyArchive';
import { TccDetailPopupFormat, DEFAULT_TCC_DETAIL_POPUP_FORMAT, loadTccDetailPopupFormat, TCC_DETAIL_POPUP_CONFIG_EVENT } from '../types/tccDetailFormat';
import { useAuth } from '../context/AuthContext';
import { apiClient, ApiRequestError } from '../services/apiClient';
import { useSignatureUpdates } from '../hooks/useSignatureUpdates';
import { reservationRefreshDue, PORTAL_LIVE_UPDATE_EVENT } from '../utils/portalLiveEvents';
import { formatDatePt, formatDateExtensoTotal, formatTime24h, formatStudentsString, normalizeEmail, formatNameTitleCase } from '../utils/formatters';
import { ProcessFlowPanel } from '../components/ProcessFlowPanel';
import { reservationStatusAlert } from '../utils/reservationStatusAlert';
import { effectiveDefenseReservationStatus } from '../utils/defenseReservationState';
import { GovbrSignatureModal } from '../components/GovbrSignatureModal';
import { PortalModalShell } from '../components/PortalModalShell';
import {ProcessDeletionDialog} from '../components/ProcessDeletionDialog';
import type {DeletionDialogTarget} from '../utils/processDeletionDialog';
import { EtapaProgressBar } from '../components/EtapaProgressBar';
import { StudentNames } from '../components/StudentNames';
import { resolveInstallationProfile } from '../utils/installationProfile';
import { RegistrationFieldPreview } from '../components/RegistrationFieldPreview';
import {
  ArrowLeft,
  Calendar,
  Clock,
  MapPin,
  User,
  Users,
  Award,
  FileText,
  Eye,
  Download,
  Edit,
  Lock,
  AlertCircle,
  FileCheck,
  Send,
  MessageSquare,
  BookOpen,
  Upload,
  Save,
  Tag,
  Trash2,
  HardDrive,
  ExternalLink,
  Settings,
  ChevronDown,
  History,
  Check,
  ShieldCheck,
  Info,
  Building,
  GraduationCap,
  Palette,
  Sliders,
  Sparkles,
  Layers,
  Plus,
  Mail,
  IdCard,
  RefreshCw,
} from 'lucide-react';

interface ProcessoDetailPageProps {
  processId: string;
  onBack: () => void;
  readOnly?: boolean;
  format?: TccDetailPopupFormat;
  onUpdateFormat?: (newFormat: TccDetailPopupFormat) => void;
  isModal?: boolean;
}

interface AuditLogEntry {
  id: string;
  timestamp: string;
  user: string;
  role: string;
  action: string;
  details: string;
}

function withoutRegistrationIdentifiers<T extends object>(person:T):Partial<T> {
  return Object.fromEntries(Object.entries(person).filter(([key])=>!isRegistrationIdentifierField(key)&&!/^(?:registro|ra)$/i.test(key))) as Partial<T>;
}

export const ProcessoDetailPage: React.FC<ProcessoDetailPageProps> = ({
  processId,
  onBack,
  readOnly = false,
  format: externalFormat,
  onUpdateFormat,
  isModal = true
}) => {
  const [defensePeriods,setDefensePeriods]=useState<import('../utils/defenseWeek').DefensePeriod[]>();
  const { isAuthenticated, userEmail, isMasterAdmin, isCommissionPresident, memberships, settings, accountView } = useAuth();
  const installationProfile = resolveInstallationProfile(settings);
  const automaticAsten = settings?.automaticAstenEnabled === true;
  const [recoveryVersion,setRecoveryVersion]=useState(0);
  const [process, setProcess] = useState<ProcessData | null>(null);
  const [documents, setDocuments] = useState<ProcessDocument[]>([]);
  const [receiptItems,setReceiptItems]=useState<import('../types/workflowOperations').ReservationReceiptSummary[]|undefined>(undefined);
  const [signatureJobs,setSignatureJobs]=useState<SignatureJob[]>([]);
  const ataIsArchived=Boolean(process&&currentAtaArchived(process,signatureJobs));
  const [signatureWorking,setSignatureWorking]=useState('');
  const [checkingContact,setCheckingContact]=useState(false);
  const [reopeningEvaluation,setReopeningEvaluation]=useState(false);
  const [signatureNotice,setSignatureNotice]=useState<{ok:boolean;text:string;documentType?:string}|null>(null);
  const [verifications,setVerifications]=useState<Array<{documentType:string;version:number;code:string;url:string;sha256?:string;signedAt?:string}>>([]);
  const [isDownloadingDocuments,setIsDownloadingDocuments]=useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [canRetryLoad, setCanRetryLoad] = useState(false);
  const legacyAccessKey = `${processId}|${userEmail}|${isAuthenticated}|${isMasterAdmin}|${readOnly}`;
  const [signatureAccess, setSignatureAccess] = useState<{ accessKey: string; requiresInstitutionalLogin: boolean }>();
  const signatureAccessConfirmed = signatureAccess?.accessKey === legacyAccessKey;
  const signatureRequiresInstitutionalLogin = signatureAccessConfirmed && signatureAccess.requiresInstitutionalLogin;
  const legacyAccessScope = useRef(legacyAccessKey);
  legacyAccessScope.current = legacyAccessKey;
  useEffect(()=>{legacyAccessScope.current=legacyAccessKey;return()=>{legacyAccessScope.current='';};},[legacyAccessKey]);
  const [privateLegacyAcademic, setPrivateLegacyAcademic] = useState<{accessKey:string;data:PrivateLegacyAcademicView|null;error:string}|null>(null);
  const privateLegacyAccess = isAuthenticated && isMasterAdmin && privateLegacyAcademic?.accessKey === legacyAccessKey ? privateLegacyAcademic : null;
  const privateLegacyData = privateLegacyAccess?.data;
  const [withdrawingLegacy,setWithdrawingLegacy]=useState(false);
  const [legacyAcademicDownload, setLegacyAcademicDownload] = useState<number|null>(null);
  const [legacyAcademicDownloadError, setLegacyAcademicDownloadError] = useState('');

  // Format and Customization State
  const [localFormat, setLocalFormat] = useState<TccDetailPopupFormat>(() => {
    if (externalFormat) return externalFormat;
    return loadTccDetailPopupFormat();
  });

  useEffect(() => {
    if (externalFormat) {
      setLocalFormat(externalFormat);
      return;
    }
    const handleFormatChange = (e: any) => {
      if (e.detail) {
        setLocalFormat(e.detail);
      } else {
        setLocalFormat(loadTccDetailPopupFormat());
      }
    };
    window.addEventListener(TCC_DETAIL_POPUP_CONFIG_EVENT, handleFormatChange);
    return () => window.removeEventListener(TCC_DETAIL_POPUP_CONFIG_EVENT, handleFormatChange);
  }, [externalFormat]);

  const [downloadPicker, setDownloadPicker] = useState(false);
  const [downloadSelection, setDownloadSelection] = useState<string[]>([]);
  const [govbrDocument, setGovbrDocument] = useState<ProcessDocument | null>(null);
  const [govbrDownloadOnly,setGovbrDownloadOnly]=useState(false);
  const [activeTab, setActiveTab] = useState<ProcessSection>(()=>typeof window==='undefined'?'cadastral':readProcessLink(window.location.search)?.section||'cadastral');
  useEffect(()=>{if(activeTab==='andamento'&&(!isMasterAdmin||readOnly)){setActiveTab('cadastral');setProcessLink(processId,'cadastral');}},[activeTab,isMasterAdmin,readOnly,processId]);

  const tabList = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const list = tabList.current;
    const selected = list?.querySelector('button[aria-pressed="true"]');
    if (!list || !selected) return;
    const visible = list.getBoundingClientRect();
    const tab = selected.getBoundingClientRect();
    if (tab.left < visible.left) list.scrollLeft += tab.left - visible.left;
    else if (tab.right > visible.right) list.scrollLeft += tab.right - visible.right;
  }, [activeTab, process?.id, isLoading]);

  const workflowProcessId = process?.id;
  const workflowSection = process ? (process.legacyRecord ? 'cadastral' : processWorkflowSection(process)) : null;
  const isAtaSignatureStage = process?.etapaAtual==='ASSINATURA' && workflowSection==='avaliacao';
  const watchAtaPreview = isAtaSignatureStage && activeTab==='avaliacao' && localFormat.showSectionAvaliacao!==false && !readOnly;
  const workflowDestination = isAtaSignatureStage && localFormat.showSectionAvaliacao===false ? 'docs' : workflowSection;
  const workflowTab = useRef<{id:string;stage:ProcessSection}|null>(null);
  useEffect(()=>{
    if(!workflowProcessId||!workflowDestination)return;
    const previous=workflowTab.current;
    const initial=!previous||previous.id!==workflowProcessId;
    const explicitlyLinked=new URLSearchParams(window.location.search).has('secao');
    if(activeTab!=='andamento'&&((initial&&!explicitlyLinked)||(!initial&&previous.stage!==workflowDestination))){
      setActiveTab(workflowDestination);
      setProcessLink(workflowProcessId,workflowDestination);
    }
    workflowTab.current={id:workflowProcessId,stage:workflowDestination};
  },[workflowProcessId,workflowDestination,activeTab]);

  // Modals & Popovers state
  const [showGearMenu, setShowGearMenu] = useState(false);
  const [showAuditLogModal, setShowAuditLogModal] = useState(false);
  useEffect(() => {
    if (!showAuditLogModal) return;
    const closeHistoryOnEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setShowAuditLogModal(false); };
    window.addEventListener('keydown', closeHistoryOnEscape);
    return () => window.removeEventListener('keydown', closeHistoryOnEscape);
  }, [showAuditLogModal]);
  const [retryingDriveData,setRetryingDriveData]=useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [deletionTarget,setDeletionTarget]=useState<DeletionDialogTarget|null>(null);
  const deletionScopeRef=useRef('');
  const deletionDialogRef=useRef(false);
  const deletionScope=`${processId}|${userEmail}`;
  const deletionDialogActive=Boolean(showDeleteModal&&deletionTarget?.id===processId&&deletionScopeRef.current===deletionScope&&isMasterAdmin&&!readOnly);
  deletionDialogRef.current=deletionDialogActive;
  useEffect(()=>{deletionDialogRef.current=false;deletionScopeRef.current='';setShowDeleteModal(false);setDeletionTarget(null);},[processId,userEmail,isMasterAdmin,readOnly]);

  // Section-specific Edit Mode state
  const [editingSection, setEditingSection] = useState<'cadastral' | 'defesa' | 'banca' | 'avaliacao' | 'acervo' | null>(null);
  const [remoteUpdatePending,setRemoteUpdatePending]=useState(false);
  const [summaryEditing,setSummaryEditingState]=useState(false);
  const editingSectionRef=useRef(editingSection);
  const setSummaryEditing=React.useCallback((editing:boolean)=>{
    if(editing)editingSectionRef.current='cadastral';
    else if(editingSectionRef.current==='cadastral')editingSectionRef.current=null;
    setSummaryEditingState(editing);
  },[]);

  const lastProcessRevision=useRef<{revision:number;updatedAt:string}|null>(null);
  const liveRefreshInFlight=useRef(false);
  const onBackRef=useRef(onBack);
  useEffect(()=>{editingSectionRef.current=editingSection;},[editingSection]);
  useEffect(()=>{onBackRef.current=onBack;},[onBack]);

  // Form states per section
  const [cadastralForm, setCadastralForm] = useState({
    titulo: '',
    cargaHoraria: '60 Horas Aula (TCC II)',
    aluno1Nome: '',
    aluno1Email: '',
    hasAluno2: false,
    aluno2Nome: '',
    aluno2Email: '',
    orientadorNome: '',
    orientadorEmail: '',
    orientadorInstituicao: '',
    hasCoorientador: false,
    coorientadorNome: '',
    coorientadorEmail: '',
    coorientadorInstituicao: ''
  });

  const [bancaForm, setBancaForm] = useState<any[]>([]);

  const [auditHistory, setAuditHistory] = useState<{
    scope: string;
    rows?: AuditLogEntry[];
    failed?: boolean;
  } | null>(null);
  const visibleAuditHistory = auditHistory?.scope === legacyAccessKey ? auditHistory : null;
  const auditProcessId = process?.id;
  useEffect(() => {
    if (!showAuditLogModal || readOnly || !auditProcessId) return;
    const controller = new AbortController();
    apiClient.getProcessAuditLogs(auditProcessId, { signal: controller.signal }).then(logs => {
      if (controller.signal.aborted || legacyAccessScope.current !== legacyAccessKey) return;
      const rows = logs.map(log => ({
        id: log.id, timestamp: formatDateTimeWithWeekday(log.timestamp), user: log.actorEmail,
        role: log.actorRoles.join(', '), action: log.action, details: auditChanges(log),
      }));
      setAuditHistory({ scope: legacyAccessKey, rows });
    }).catch(() => {
      if (!controller.signal.aborted && legacyAccessScope.current === legacyAccessKey)
        setAuditHistory({ scope: legacyAccessKey, failed: true });
    });
    return () => controller.abort();
  }, [showAuditLogModal, readOnly, auditProcessId, legacyAccessKey]);

  // Acervo Digital Form state
  const [acervoKeywords, setAcervoKeywords] = useState('');
  const [acervoResumo, setAcervoResumo] = useState('');
  const [acervoResumoExpandido, setAcervoResumoExpandido] = useState('');
  const [acervoTrabalhoCompleto, setAcervoTrabalhoCompleto] = useState('');
  const termSignatureProvider='ASTEN' as const;
  const [publicationEditing,setPublicationEditing]=useState(false);
  const [publicationView,setPublicationView]=useState<PublicationChoiceView|null>(null);
  const [embargoDraft,setEmbargoDraft]=useState('');
  useEffect(()=>setEmbargoDraft(''),[processId]);
  const [publicationBusy,setPublicationBusy]=useState(false);
  useEffect(()=>{setPublicationEditing(false);setPublicationView(null);},[processId,userEmail]);
  const [acervoIsPublic, setAcervoIsPublic] = useState(false);
  const [acervoExpandedPublic, setAcervoExpandedPublic] = useState(false);
  const [releaseDate,setReleaseDate]=useState<string|undefined>();
  const publicationNotBefore=acervoIsPublic||acervoExpandedPublic?releaseDate:undefined;
  const [isSubmittingAcervo, setIsSubmittingAcervo] = useState(false);
  const repositoryReopenInFlight=useRef(false);
  const repositorySubmitInFlight=useRef(false);
  const [repositoryReopenNotice,setRepositoryReopenNotice]=useState('');
  useEffect(()=>{repositorySubmitInFlight.current=false;setRepositoryReopenNotice('');setIsSubmittingAcervo(false);},[processId,userEmail]);
  const [acervoUploading, setAcervoUploading] = useState<'trabalho-completo'|'resumo-expandido'|''>('');

  const handleSaveFormat = (newFmt: TccDetailPopupFormat) => {
    setLocalFormat(newFmt);
    try {
      localStorage.setItem('tcc_detail_popup_format_v1', JSON.stringify(newFmt));
    } catch (e) {
      console.warn('Error saving tcc format:', e);
    }
    if (onUpdateFormat) onUpdateFormat(newFmt);
  };

  const loadData = async (options: { preserveAcervoDraft?: boolean; quiet?:boolean } | boolean = {}) => {
    if(deletionDialogRef.current)return;
    const requestScope = legacyAccessScope.current;
    const background=options===true;
    if(background&&repositorySubmitInFlight.current)return;
    const {preserveAcervoDraft=false,quiet=background}=typeof options==='boolean'?{}:options;
    if(!quiet)setIsLoading(true);
    if(!quiet){setErrorMsg('');setCanRetryLoad(false);}
    try {
      if (readOnly) {
        const data = await apiClient.getPublicProcess(processId);
        if (isAuthenticated && data.canAccessPrivate) {
          window.dispatchEvent(new CustomEvent('portal:open-process', { detail: { id: data.privateProcessId, readOnly: false } }));
          return;
        }
        const publicDetail = publicProcessDetail(data);
        let academicAccess:typeof privateLegacyAcademic = null;
        if (data.legacyRecord && isAuthenticated && isMasterAdmin) {
          try {
            academicAccess = {accessKey:requestScope,data:await apiClient.getPrivateLegacyAcademicView(data.id),error:''};
          } catch {
            academicAccess = {accessKey:requestScope,data:null,error:'Não foi possível consultar os arquivos restritos. Reabra esta aba para tentar novamente.'};
          }
        }
        // A response started by a previous identity must never populate private content.
        if (requestScope !== legacyAccessScope.current || deletionDialogRef.current) return;
        setPrivateLegacyAcademic(academicAccess);
        setProcess(publicDetail.process); setDocuments(publicDetail.documents);setReceiptItems(data.reservationReceipts);
        setSignatureJobs([]); setVerifications([]);
        return;
      }
      const {process:pData,documents:docsData,signatures:signatureData,verifications:verificationData,
        defensePeriods:periods,reservationReceipts:receiptData,signatureRequiresInstitutionalLogin:institutionalSignatureLogin}
        = await apiClient.getProcessDetail(processId, false);
      if (requestScope !== legacyAccessScope.current || deletionDialogRef.current) return;
      setSignatureAccess({ accessKey: requestScope, requiresInstitutionalLogin: institutionalSignatureLogin });
      if(lastProcessRevision.current&&(pData.dataRevision<lastProcessRevision.current.revision||(pData.dataRevision===lastProcessRevision.current.revision&&Date.parse(pData.updatedAt)<Date.parse(lastProcessRevision.current.updatedAt))))return;
      if(background&&repositorySubmitInFlight.current)return;
      if(background && editingSectionRef.current){
        const latest=lastProcessRevision.current;
        if(latest && (pData.dataRevision>latest.revision || (pData.dataRevision===latest.revision && Date.parse(pData.updatedAt)>Date.parse(latest.updatedAt)))){
          setRemoteUpdatePending(true);
        }
        return;
      }
      lastProcessRevision.current={revision:pData.dataRevision,updatedAt:pData.updatedAt};
      setRemoteUpdatePending(false);
      setErrorMsg('');
      setCanRetryLoad(false);
      setDefensePeriods(periods);
      setProcess(pData);setReceiptItems(receiptData);
      setDocuments(docsData);
      setRepositoryReopenNotice('');
      setSignatureJobs(signatureData);
      setVerifications(verificationData);

      // Populate Cadastral Form
      setCadastralForm({
        titulo: pData.titulo || '',
        cargaHoraria: '60 Horas Aula (TCC II)',
        aluno1Nome: pData.aluno1?.nome || '',
        aluno1Email: pData.aluno1?.email || '',
        hasAluno2: Boolean(pData.aluno2),
        aluno2Nome: pData.aluno2?.nome || '',
        aluno2Email: pData.aluno2?.email || '',
        orientadorNome: pData.orientador?.nome || '',
        orientadorEmail: pData.orientador?.email || '',
        orientadorInstituicao: pData.orientador?.instituicao || installationProfile.defaultInstitutionName,
        hasCoorientador: Boolean(pData.coorientador),
        coorientadorNome: pData.coorientador?.nome || '',
        coorientadorEmail: pData.coorientador?.email || '',
        coorientadorInstituicao: pData.coorientador?.instituicao || installationProfile.defaultInstitutionName
      });

      // Populate Banca Form
      setBancaForm(pData.banca ? JSON.parse(JSON.stringify(pData.banca)) : []);

      // Populate Acervo Form
      if (pData.acervo) {
        setAcervoResumoExpandido(pData.acervo.resumoExpandidoFileName || '');
        setAcervoTrabalhoCompleto(pData.acervo.trabalhoCompletoFileName || '');
        // Upload refreshes persisted file references without replacing unsaved final-data fields.
        if (!preserveAcervoDraft) {
          setAcervoKeywords(pData.acervo.palavrasChave ? pData.acervo.palavrasChave.join(', ') : '');
          setAcervoResumo(pData.acervo.resumoSintese || '');
          setAcervoIsPublic(Boolean(pData.acervo.publishFullWork));
          setAcervoExpandedPublic(Boolean(pData.acervo.publishExpandedAbstract));
          setReleaseDate(pData.acervo.publicationNotBefore);
        }
      }


    } catch (err: any) {
      if (requestScope !== legacyAccessScope.current || deletionDialogRef.current) return;
      if(background && err instanceof ApiRequestError && err.status===404){
        portalNotice('Este TCC não está mais disponível. Ele pode ter sido excluído ou seu acesso foi alterado.');
        onBackRef.current();
        return;
      }
      if(!background && !quiet){
        setErrorMsg(err.message || 'Erro ao carregar o processo.');
        setCanRetryLoad(!(err instanceof ApiRequestError) || err.status === 0 || err.status >= 500);
      }
      if(quiet)throw err;
    } finally {
      if(!quiet && requestScope === legacyAccessScope.current)setIsLoading(false);
    }
  };

  useEffect(() => {
    lastProcessRevision.current=null;
    setRemoteUpdatePending(false);
    setDownloadPicker(false);
    setDownloadSelection([]);
    setSignatureNotice(null);
    setRepositoryReopenNotice('');
    loadData();
  }, [processId, userEmail, readOnly, isAuthenticated, isMasterAdmin]);

  const downloadPrivateLegacyFile = async (index:number) => {
    if (!privateLegacyData || !process?.legacyRecord || legacyAcademicDownload !== null) return;
    const requestScope = legacyAccessScope.current;
    setLegacyAcademicDownload(index); setLegacyAcademicDownloadError('');
    try {
      const {blob,fileName} = await apiClient.downloadPrivateLegacyAcademicFile(process.id,index);
      if (requestScope !== legacyAccessScope.current) return;
      const url = URL.createObjectURL(blob), anchor = document.createElement('a');
      anchor.href = url; anchor.download = fileName; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url),30000);
    } catch {
      if (requestScope === legacyAccessScope.current) setLegacyAcademicDownloadError('Não foi possível conferir e baixar o arquivo. O original permanece preservado.');
    } finally { setLegacyAcademicDownload(null); }
  };

  useSignatureUpdates({
    jobs: signatureJobs,
    processId,
    scopeKey: userEmail,
    watchWithoutJobs: Boolean(process && (hasPendingAutomaticSignature(process,signatureJobs) || (process.avaliacao.status==='CONCLUIDO' && !ataIsArchived
      && process.signatureProviderPreferences?.ATA!=='GOV_BR'
      && !signatureJobs.some(job=>job.documentType==='ATA' && job.sourceDataRevision===signatureDocumentRevision(process,'ATA'))))),
    enabled: (activeTab==='docs' || watchAtaPreview) && !deletionDialogActive && !readOnly && !isLoading && !errorMsg && !editingSection && !summaryEditing && !signatureWorking,
    onChange: async()=>{
      if(liveRefreshInFlight.current)return;
      liveRefreshInFlight.current=true;
      try{await loadData(true);}finally{liveRefreshInFlight.current=false;}
    },
  });

  // Recover a failed document refresh without repeating the confirmed delivery.
  useEffect(() => {
    if (!repositoryReopenNotice || activeTab !== 'docs' || readOnly || deletionDialogActive || editingSection) return;
    const scope = legacyAccessScope.current;
    const timer = window.setTimeout(async () => {
      if (scope !== legacyAccessScope.current || deletionDialogRef.current || editingSectionRef.current ||
          repositoryReopenInFlight.current || liveRefreshInFlight.current || document.visibilityState === 'hidden') return;
      liveRefreshInFlight.current = true;
      try {
        await loadData(true);
      } catch {
        // Keep the manual refresh available if the service is still unavailable.
      } finally {
        liveRefreshInFlight.current = false;
      }
    }, 5_000);
    return () => window.clearTimeout(timer);
  }, [repositoryReopenNotice, activeTab, processId, userEmail, readOnly, deletionDialogActive, editingSection]);

  const waitingForReservation=Boolean(!readOnly&&process&&effectiveDefenseReservationStatus(process)==='PENDENTE');
  useEffect(()=>{
    let active=true;
    const verify=async()=>{
      if(!active||deletionDialogRef.current||repositorySubmitInFlight.current||liveRefreshInFlight.current||document.visibilityState==='hidden')return;
      liveRefreshInFlight.current=true;
      try{
        // Detecta exclusão mesmo quando há campos em edição, sem tocar no rascunho.
        if(editingSectionRef.current){
          const latest=await apiClient.getProcessById(processId);
          if(!active||deletionDialogRef.current||repositorySubmitInFlight.current)return;
          const current=lastProcessRevision.current;
          if(current && (latest.dataRevision>current.revision||(latest.dataRevision===current.revision&&Date.parse(latest.updatedAt)>Date.parse(current.updatedAt)))){
            setRemoteUpdatePending(true);
          }
        }else{
          await loadData(true);
        }
      }catch(err){
        lastRead=0;
        if(active&&!deletionDialogRef.current&&err instanceof ApiRequestError&&err.status===404){
          portalNotice('Este TCC não está mais disponível. Ele pode ter sido excluído ou seu acesso foi alterado.');
          onBackRef.current();
        }
      }finally{
        liveRefreshInFlight.current=false;
      }
    };
    let lastRead=0;
    const onUpdate=()=>{
      // If a notification arrives while busy, retry on the next safety tick.
      lastRead=liveRefreshInFlight.current||repositorySubmitInFlight.current||deletionDialogRef.current?0:Date.now();
      void verify();
    };
    window.addEventListener(PORTAL_LIVE_UPDATE_EVENT,onUpdate);
    const timer=waitingForReservation?window.setInterval(()=>{
      if(document.visibilityState!=='hidden'&&navigator.onLine&&reservationRefreshDue(lastRead))onUpdate();
    },60_000):undefined;
    return()=>{
      active=false;
      window.removeEventListener(PORTAL_LIVE_UPDATE_EVENT,onUpdate);
      if(timer!==undefined)window.clearInterval(timer);
    };
  },[processId,userEmail,readOnly,waitingForReservation]);

  useEffect(()=>{
    if(!editingSectionRef.current && remoteUpdatePending){
      // Cancelar a edição permite reaplicar o estado mais recente com segurança.
      void loadData(true);
    }
  },[editingSection,summaryEditing,remoteUpdatePending]);

  if(deletionDialogActive&&deletionTarget){
    return <ProcessDeletionDialog key={deletionScope} target={deletionTarget} onDismiss={started=>{
      deletionDialogRef.current=false;setShowDeleteModal(false);setDeletionTarget(null);
      if(started)onBackRef.current();
    }}/>;
  }

  if (isLoading) {
    return (
      <div className="bg-white p-12 text-center rounded-2xl border border-slate-200 text-slate-600 font-medium shadow-2xs">
        <div className="inline-block animate-spin rounded-full h-8 w-8 border-4 border-emerald-600 border-t-transparent mb-3"></div>
        <p className="text-xs font-bold normal-case tracking-wider text-emerald-950">Carregando Ficha e Dados do TCC...</p>
      </div>
    );
  }

  if (errorMsg || !process) {
    return (
      <div className="bg-white p-8 rounded-2xl border border-slate-200 space-y-4 shadow-sm">
        <div className="text-rose-600 font-bold flex items-center gap-2">
          <AlertCircle className="w-5 h-5" />
          <span>{errorMsg || 'Processo de TCC não encontrado.'}</span>
        </div>
        {canRetryLoad && <button type="button" onClick={() => void loadData()} className="portal-action mr-2">
          Tentar novamente
        </button>}
        <button onClick={onBack} className="text-xs font-bold text-slate-700 bg-slate-100 hover:bg-slate-200 px-4 py-2 rounded-xl transition-colors cursor-pointer">
          &larr; Voltar para Lista de Processos
        </button>
      </div>
    );
  }

  // Calculate roles of current user for this process
  const authenticatedAddress = normalizeEmail(userEmail);
  const registeredAddresses = [...new Set<string>(memberships.filter(membership => membership.active && membership.processId === process.id)
    .map(membership => normalizeEmail(membership.email)))];
  const normEmail = registeredAddresses.includes(authenticatedAddress) || registeredAddresses.length !== 1
    ? authenticatedAddress : registeredAddresses[0];
  const isStudent = !readOnly && (normalizeEmail(process.aluno1.email) === normEmail || Boolean(process.aluno2 && normalizeEmail(process.aluno2.email) === normEmail) || Boolean(process.aluno3 && normalizeEmail(process.aluno3.email) === normEmail));
  const isAdvisor = !readOnly && normalizeEmail(process.orientador.email) === normEmail;
  const unsignedAtaUrl = isAuthenticated && !readOnly && (isAdvisor||isMasterAdmin) && unsignedAtaPreviewSource(process,signatureJobs)
    ? `/api/processes/${encodeURIComponent(process.id)}/evaluation/unsigned-ata.pdf` : undefined;
  const isCoAdvisor = !readOnly && process.coorientador && normalizeEmail(process.coorientador.email) === normEmail;
  const isExaminer = process.banca.some((b) => (b.funcao === 'EXAMINER_2' || b.funcao === 'EXAMINER_3') && normalizeEmail(b.email) === normEmail);

  const isEvaluationSubmitted = Boolean(process.avaliacao?.submittedAt) || process.avaliacao?.status === 'CONCLUIDO' || process.avaliacao?.notaFinal !== undefined;
  const isAcervoSubmitted = Boolean(process.acervo?.submittedAt);
  const showDownloadPicker = isModal && isMasterAdmin && !readOnly && !process.legacyRecord && localFormat.showSectionDocs !== false && !repositoryReopenNotice;
  const downloadOptions = administrativeDownloadOptions(process,documents,receiptItems,readOnly);
  const selectedDownloads = downloadOptions.filter(option => downloadSelection.includes(option.type));
  const downloadLabel = documentCountLabel(downloadOptions.length);
  const hasReservationReceipt = Boolean(process.defesa.departmentResponse || process.defesa.reservationHistory?.some(item=>item.departmentResponse||item.localConfirmedAt) || (process.defesa as { hasReservationReceipt?: boolean }).hasReservationReceipt);
  const canSubmitAcervo = isAuthenticated && isStudent;
  const canChangePublication=isAuthenticated&&(isMasterAdmin||(!process.legacyRecord&&isStudent))&&(process.legacyRecord||process.status==='CONCLUIDO');
  const deliveryBlocker = finalDeliveryBlocker(process, ataIsArchived);
  const acervoFieldsLocked = publicationEditing ? (!canChangePublication||publicationBusy||isSubmittingAcervo||Boolean(acervoUploading)) : !canSubmitAcervo || isAcervoSubmitted || Boolean(deliveryBlocker) || isSubmittingAcervo || Boolean(acervoUploading);
  const pendingTerm=isMasterAdmin&&!readOnly&&!process.legacyRecord&&process.status==='AGUARDANDO_ASSINATURA'&&process.acervo?.submittedAt?
    signatureJobs.find(j=>j.documentType==='TERMO'&&j.provider==='ASTEN'&&['SENT','PARTIALLY_SIGNED'].includes(j.status)):undefined;
  const replaceTerm=async()=>{
    if(!pendingTerm||publicationBusy||!validPublicationDate(embargoDraft)||embargoDraft<=publicationDay())return;
    if(!await portalConfirm(process.protocolo+' · '+formatStudentsString(process.aluno1,process.aluno2,process.aluno3)+'. '+embargoNotice(embargoDraft)+
      ' A versão anterior do termo será excluída definitivamente da Asten. As assinaturas dessa versão serão anuladas. Autores e orientação receberão o novo termo para assinar.',
      {title:'Substituir o termo de autorização?',tone:'warning',confirmLabel:'Excluir termo anterior e enviar novo',cancelLabel:'Voltar'}))return;
    setPublicationBusy(true);
    try{
      const result=await apiClient.replacePendingTerm(process.id,pendingTerm.id,process.dataRevision,embargoDraft);
      portalNotice(result.sent?'Novo termo enviado à Asten.':'Envio do termo ainda sem confirmação.');
      setEmbargoDraft('');
    }catch(error){portalNotice(error instanceof Error?error.message:'Confira o andamento antes de repetir a operação.');}
    finally{setPublicationBusy(false);await loadData({quiet:true});}
  };
  const openPublicationEditing=async()=>{
    if(!canChangePublication||publicationBusy)return;
    setPublicationBusy(true);
    try{
      const view=await apiClient.getPublicationChoice(processId);setPublicationView(view);
      setAcervoIsPublic(view.publishFullWork);setAcervoExpandedPublic(view.publishExpandedAbstract);setReleaseDate(view.publicationNotBefore);
      if(process.legacyRecord){setAcervoTrabalhoCompleto(privateLegacyData?.files.find(f=>f.kind==='TRABALHO_COMPLETO')?.fileName||'');setAcervoResumoExpandido(privateLegacyData?.files.find(f=>f.kind==='RESUMO_EXPANDIDO')?.fileName||'');setAcervoResumo(privateLegacyData?.resumo||'');setAcervoKeywords(privateLegacyData?.palavrasChave.join(', ')||'');}
      setPublicationEditing(true);editingSectionRef.current='acervo';
    }catch(error){portalNotice(error instanceof Error?error.message:'Não foi possível abrir a edição.');}
    finally{setPublicationBusy(false);}
  };
  const handleReopenRepository=async()=>{
    if(repositoryReopenInFlight.current||!canSubmitAcervo||readOnly)return;
    repositoryReopenInFlight.current=true;
    const scope=legacyAccessScope.current;
    const previousEditing=editingSectionRef.current;
    let reopenedConfirmed=false;
    try{
      const reason=await portalPrompt('Ao editar a entrega final, as solicitações pendentes do termo de autorização e dos documentos finais serão canceladas. A autorização de publicação anterior deixará de valer para a nova entrega: você precisará escolher novamente o que deseja publicar e confirmar a entrega. Se você autorizar a publicação, será gerado um novo termo, que exigirá novas assinaturas dos autores e do orientador. A ata e os documentos já assinados serão preservados no histórico.','',{title:'Atenção: reabrir a entrega final',tone:'warning',confirmLabel:'Sim, editar entrega',cancelLabel:'Manter entrega atual',inputLabel:'Motivo da edição (mínimo de 10 caracteres)',minLength:10,maxLength:1000,multiline:true});
      if(reason===null||scope!==legacyAccessScope.current)return;
      if(reason.trim().length<10||reason.trim().length>1000){portalNotice('Informe o motivo da edição com 10 a 1.000 caracteres.');return;}
      editingSectionRef.current='acervo';
      setIsSubmittingAcervo(true);setRepositoryReopenNotice('');
      await withBlockingPortalOperation('Reabrindo a entrega final…',async()=>{
        const reopened=await apiClient.reopenRepository(process.id,reason.trim());
        if(scope!==legacyAccessScope.current)return;
        if(reopened.id!==process.id||reopened.acervo?.submittedAt)throw new Error('O servidor ainda não confirmou a reabertura da entrega. Confira o andamento antes de tentar novamente.');
        reopenedConfirmed=true;
        setProcess(reopened);
        lastProcessRevision.current={revision:reopened.dataRevision,updatedAt:reopened.updatedAt};
        setAcervoKeywords(reopened.acervo?.palavrasChave?.join(', ')||'');
        setAcervoResumo(reopened.acervo?.resumoSintese||'');
        setAcervoResumoExpandido(reopened.acervo?.resumoExpandidoFileName||'');
        setAcervoTrabalhoCompleto(reopened.acervo?.trabalhoCompletoFileName||'');
        setAcervoIsPublic(Boolean(reopened.acervo?.publishFullWork));
        setAcervoExpandedPublic(Boolean(reopened.acervo?.publishExpandedAbstract));setReleaseDate(reopened.acervo?.publicationNotBefore);
        try{await loadData({quiet:true,preserveAcervoDraft:true});}
        catch{if(scope===legacyAccessScope.current)setRepositoryReopenNotice('Entrega reaberta. Não foi possível atualizar a lista de documentos. Seus campos estão disponíveis; atualize os documentos antes de conferi-los.');}
      });
    }catch(error){if(scope===legacyAccessScope.current)portalNotice(error instanceof Error?error.message:'Não foi possível reabrir a entrega.');}
    finally{repositoryReopenInFlight.current=false;if(scope===legacyAccessScope.current){if(!reopenedConfirmed)editingSectionRef.current=previousEditing;setIsSubmittingAcervo(false);}}
  };
  const retryRepositoryDocuments=async()=>{
    if(repositoryReopenInFlight.current)return;
    repositoryReopenInFlight.current=true;setIsSubmittingAcervo(true);
    const scope=legacyAccessScope.current;
    try{await withBlockingPortalOperation('Atualizando documentos…',()=>loadData({quiet:true,preserveAcervoDraft:true}));if(scope===legacyAccessScope.current)setRepositoryReopenNotice('');}
    catch{if(scope===legacyAccessScope.current)setRepositoryReopenNotice(`${process.acervo?.submittedAt?'Entrega confirmada.':'Entrega reaberta.'} A lista de documentos ainda não pôde ser atualizada. Tente atualizar os documentos novamente.`);}
    finally{repositoryReopenInFlight.current=false;if(scope===legacyAccessScope.current)setIsSubmittingAcervo(false);}
  };

  const canStudentEdit = isStudent && !isEvaluationSubmitted && !isAcervoSubmitted && !readOnly;
  const canAdvisorEdit = (isAdvisor || isCoAdvisor) && !isAcervoSubmitted && !readOnly;
  const hasIssuedInvitation = Boolean(process.defesa.invitationDriveFileId || process.defesa.invitationSentAt);
  const canEditData = isAuthenticated && !readOnly && !process.legacyRecord &&
    !isEvaluationSubmitted && !isAcervoSubmitted && process.status !== 'CONCLUIDO' &&
    (isMasterAdmin || isAdvisor || isStudent) &&
    !signatureJobs.some(job => job.status !== 'CANCELED' && Boolean(job.driveSignedFileId || job.driveUnsignedFileId));
  const confirmInvitationRevalidation = () => portalConfirm(
    'A correção altera dados de uma carta-convite já emitida. Ao salvar, a reserva anterior e o convite ficam no histórico. O responsável pelo local receberá uma nova solicitação de confirmação antes da emissão do convite atualizado.',
    { title: 'Revalidar reserva e carta-convite', confirmLabel: 'Salvar e revalidar', cancelLabel: 'Cancelar', tone: 'warning' },
  );

  const canCheckContacts=isAuthenticated&&!readOnly&&!process.legacyRecord&&process.status!=='CONCLUIDO'&&(isStudent||isAdvisor||isMasterAdmin);
  const requestContactCheck=async(field:RegistrationContactField,email:string)=>{
    setCheckingContact(true);
    try{await apiClient.requestRegistrationContactCheck(field,normalizeEmail(email),process.id);}
    catch(reason){portalNotice(reason instanceof Error?reason.message:'Não foi possível solicitar a confirmação do e-mail.');}
    finally{try{await loadData({quiet:true,preserveAcervoDraft:true});}finally{setCheckingContact(false);}}
  };
  const canEditDefense=isAuthenticated&&(canStudentEdit||(canAdvisorEdit&&isAdvisor)&&!isEvaluationSubmitted&&!isAcervoSubmitted)&&!process.legacyRecord&&process.status!=='CONCLUIDO';
  const defenseDate=new Date(process.defesa.startAt);
  const defenseLocal=Number.isFinite(defenseDate.getTime())?new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(defenseDate).replace(' ','T'):'';
  const inlineField=(label:string,value:string,patch:(value:string)=>Record<string,unknown>,type='text',display=value,editable=canEditData,confirmDefenseChange=false,options?:readonly string[])=><InlineProcessField onEditingChange={setSummaryEditing} options={options} label={label} value={value} display={display} type={type} editable={!readOnly && editable} beforeEdit={confirmDefenseChange?()=>portalConfirm(`Tem certeza de que deseja alterar ${label==='Data da defesa'?'a data da defesa':label==='Horário da defesa'?'o horário da defesa':'o local da defesa'}? ${!process.defesa.invitationDriveFileId&&!process.defesa.invitationSentAt&&process.avaliacao.status!=='CONCLUIDO'?'Ao salvar, a solicitação de reserva será reenviada ao responsável pelo local e a etapa de confirmação será reiniciada. A confirmação e o comprovante anteriores deixarão de valer. O responsável receberá um novo pedido e deverá confirmar o agendamento novamente.':'Essa mudança afeta o calendário da defesa. Confirme o novo agendamento com o departamento e preserve os documentos já emitidos.'} Ao salvar, o histórico registrará quem realizou a alteração, a data e hora do registro e os valores anteriores e novos.`,{title:'Atenção: alterar agendamento da defesa',tone:'warning',confirmLabel:'Sim, quero alterar',cancelLabel:'Manter como está'}):undefined} onSave={async next=>{if(hasIssuedInvitation&&!await confirmInvitationRevalidation())return;const result=await apiClient.updateProcess(process.id,{...patch(next.trim()),expectedDataRevision:process.dataRevision,...(hasIssuedInvitation?{revalidateIssuedInvitation:true as const}:{})});await loadData({quiet:true,preserveAcervoDraft:true});if(result.reservationRestarted)portalNotice(result.workflowPending?`Dados atualizados e confirmação reiniciada. O novo pedido de reserva aguarda envio: ${result.workflowError||'a secretaria deve acompanhar a pendência.'}`:'Dados atualizados e novo pedido enviado ao responsável pelo local. Aguarde a confirmação pelo novo pedido.',{title:'Solicitação de reserva reiniciada'});}}/>;

  const handleSignDocument=async(doc:ProcessDocument)=>{
    setSignatureWorking(doc.type);setSignatureNotice(null);
    try{
      const result=await apiClient.signProcessDocument(process.id,doc.type);
      setSignatureNotice({ok:true,text:result.message});
      await loadData();
    }catch(error){setSignatureNotice({ok:false,documentType:doc.type,text:`${doc.type==='ATA'?'Ata':doc.type==='TERMO'?'Termo de autorização':'Declaração'}: ${error instanceof Error?error.message:'Não foi possível enviar o documento à Asten.'}`});}
    finally{setSignatureWorking('');}
  };

  const handleDownloadDocuments = async () => {
    const scope = legacyAccessScope.current;
    if (!showDownloadPicker || !selectedDownloads.length) return;
    setIsDownloadingDocuments(true);
    try {
      const blob = await selectedDocumentArchive(selectedDownloads, option => {
        if (scope !== legacyAccessScope.current) throw new Error('O processo mudou.');
        return 'receiptId' in option
          ? apiClient.downloadReservationReceipt(process.protocolo, option.receiptId, process.id)
          : apiClient.downloadProcessDocument(process.id, option.documentId);
      });
      if (scope !== legacyAccessScope.current) return;
      const fileName = `${process.protocolo} - Documentos administrativos.zip`;
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setDownloadPicker(false);
    } catch (error) {
      if (scope === legacyAccessScope.current) portalNotice(error instanceof Error?error.message:'Não foi possível baixar os documentos.');
    } finally {
      setIsDownloadingDocuments(false);
    }
  };

  // Handlers for individual subdivision edits
  const handleSaveCadastralEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(remoteUpdatePending){
      portalNotice('Este TCC foi alterado em outra sessão. Cancele a edição e confira os dados atuais antes de salvar.');
      return;
    }
    if (!process) return;
    try {
      const updatedAluno1 = {
        ...withoutRegistrationIdentifiers(process.aluno1),
        nome: cadastralForm.aluno1Nome.trim(),
        email: cadastralForm.aluno1Email.trim()
      };

      const updatedAluno2 = cadastralForm.hasAluno2 && cadastralForm.aluno2Nome.trim() ? {
        ...withoutRegistrationIdentifiers(process.aluno2 || {}),
        nome: cadastralForm.aluno2Nome.trim(),
        email: cadastralForm.aluno2Email.trim()
      } : null;

      const updatedOrientador = {
        ...withoutRegistrationIdentifiers(process.orientador),
        nome: cadastralForm.orientadorNome.trim(),
        email: cadastralForm.orientadorEmail.trim(),
        instituicao: cadastralForm.orientadorInstituicao.trim() || installationProfile.defaultInstitutionName
      };

      const updatedCoorientador = cadastralForm.hasCoorientador && cadastralForm.coorientadorNome.trim() ? {
        nome: cadastralForm.coorientadorNome.trim(),
        email: cadastralForm.coorientadorEmail.trim(),
        instituicao: cadastralForm.coorientadorInstituicao.trim() || installationProfile.defaultInstitutionName
      } : null;

      const result=await apiClient.updateProcess(process.id, {
        titulo: cadastralForm.titulo.trim(),
        aluno1: updatedAluno1,
        aluno2: updatedAluno2,
        orientador: updatedOrientador,
        coorientador: updatedCoorientador,
        expectedDataRevision: process.dataRevision
      });


      setEditingSection(null);
      await loadData();
      portalNotice(result.reservationRestarted?(result.workflowPending?'Agendamento atualizado. A confirmação foi reiniciada, mas o novo pedido aguarda envio. A secretaria deve acompanhar a pendência.':'Dados atualizados e novo pedido enviado ao responsável pelo local. Aguarde a confirmação pelo novo pedido.'):'Ficha cadastral atualizada.');
    } catch (err: any) {
      portalNotice(err.message || 'Erro ao salvar alterações da ficha cadastral.');
    }
  };

  const handleAddExaminer = () => {
    const newExaminer = {
      id: `examiner-${Date.now()}`,
      nome: '',
      email: '',
      funcao: 'EXAMINER_2',
      membroTipo: 'INTERNO',
      instituicao: installationProfile.defaultInstitutionName,
      titulacao: 'Prof. Dr.'
    };
    setBancaForm(prev => [...prev, newExaminer]);
  };

  const handleRemoveExaminer = (index: number) => {
    if (bancaForm.length <= 2) {
      portalNotice('A banca examinadora deve possuir dois examinadores além do orientador.');
      return;
    }
    setBancaForm(prev => prev.filter((_, idx) => idx !== index));
  };

  const handleUpdateExaminer = (index: number, field: string, value: string) => {
    setBancaForm(prev => prev.map((membro, idx) => {
      if (idx === index) {
        return { ...membro, [field]: value };
      }
      return membro;
    }));
  };

  const handleSaveBancaEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if(remoteUpdatePending){
      portalNotice('A banca foi alterada em outra sessão. Cancele a edição e confira os dados atuais antes de salvar.');
      return;
    }
    if (!process) return;
    try {
      await apiClient.updateProcess(process.id, {
        banca: bancaForm,
        expectedDataRevision: process.dataRevision
      });


      setEditingSection(null);
      await loadData();
      portalNotice('Composição da banca examinadora atualizada com sucesso!');
    } catch (err: any) {
      portalNotice(err.message || 'Erro ao salvar alterações da banca.');
    }
  };

  const withdrawHistoricalPublication=async()=>{
    if(!process?.legacyRecord||!isMasterAdmin||withdrawingLegacy)return;
    const reason=await portalPrompt('Os PDFs deixarão de ser públicos no Portal e no Google Drive. Os originais privados serão preservados. Informe o motivo da retirada.','',{title:'Retirar publicação histórica',tone:'warning',confirmLabel:'Retirar publicação',inputLabel:'Motivo (mínimo de 10 caracteres)',minLength:10,maxLength:1000,multiline:true});
    if(!reason)return;setWithdrawingLegacy(true);
    try{await apiClient.withdrawLegacyPublication(process.id,reason);portalNotice('Publicação histórica retirada do Portal e do Drive.');}
    catch(error){portalNotice(error instanceof Error?error.message:'Não foi possível concluir a retirada.');}
    finally{await loadData();setWithdrawingLegacy(false);}
  };

  const handleDocumentAccess = async (doc:ProcessDocument,mode:'view'|'download') => {
    if(mode==='download'){handleDirectDownload(doc);return;}
    const scope=legacyAccessScope.current;
    try{await openDriveDocument(()=>readOnly?apiClient.getPublicDocumentDriveLinks(`/api/public/processes/${encodeURIComponent(processId)}/documents/${encodeURIComponent(doc.id)}/download`):apiClient.getDocumentDriveLinks(processId,doc.id),()=>scope===legacyAccessScope.current);}
    catch(error){if(scope===legacyAccessScope.current)portalNotice(error instanceof Error?error.message:'Não foi possível abrir o documento no Google Drive.');}
  };

  const openAcademicDocument=async(kind:'trabalho-completo'|'resumo-expandido',legacyIndex?:number)=>{
    const scope=legacyAccessScope.current;
    try{await openDriveDocument(()=>legacyIndex===undefined?apiClient.getProcessAcademicDriveLinks(processId,kind):apiClient.getLegacyAcademicDriveLinks(processId,legacyIndex),()=>scope===legacyAccessScope.current);}
    catch(error){if(scope===legacyAccessScope.current)portalNotice(error instanceof Error?error.message:'Não foi possível abrir o arquivo no Google Drive.');}
  };

  const renderRepositoryAttachment = (kind: 'trabalho-completo' | 'resumo-expandido', fileName: string) => {
    const isFullWork = kind === 'trabalho-completo';
    const fileId = isFullWork ? process.acervo?.trabalhoCompletoFileId : process.acervo?.resumoExpandidoFileId;
    if (!fileName && !fileId) return null;

    const documentLabel = isFullWork ? 'trabalho completo' : 'resumo expandido';
    const downloadUrl = `/api/processes/${encodeURIComponent(process.id)}/files/${kind}/download`;
    return (
      <div className="portal-repository-file-attachment flex items-center gap-2">
        <p className="m-0 min-w-0 text-[11px] font-semibold text-[var(--portal-brand-header)] [overflow-wrap:anywhere]">
          {fileName || (isFullWork ? 'Trabalho completo (PDF)' : 'Resumo expandido (PDF)')}
        </p>
        {fileId && (
          <div className="flex shrink-0 gap-2">
            <a className="portal-toolbar-icon-button hover:bg-[var(--portal-brand-sage)]" href={`${downloadUrl}?view=1`} target="_blank" rel="noopener noreferrer"
              aria-label={`Ver PDF do ${documentLabel}`} title={`Ver PDF do ${documentLabel}`}
              onClick={(event) => { event.preventDefault(); void openAcademicDocument(kind); }}>
              <Eye className="h-4 w-4" aria-hidden="true" />
            </a>
            <a className="portal-toolbar-icon-button hover:bg-[var(--portal-brand-sage)]" href={downloadUrl} target="_blank" rel="noreferrer"
              aria-label={`Baixar PDF do ${documentLabel}`} title={`Baixar PDF do ${documentLabel}`}>
              <Download className="h-4 w-4" aria-hidden="true" />
            </a>
          </div>
        )}
      </div>
    );
  };

  const handleDirectDownload = (doc: ProcessDocument) => {
    const isDownloadable = doc.status === 'DISPONIVEL' || doc.status === 'ASSINADO';
    if (!isDownloadable) {
      portalNotice('Este documento ainda está em elaboração ou aguardando emissão.');
      return;
    }

    const currentVer = doc.versions?.find((v) => v.isCurrent) || doc.versions?.[0];
    const driveDownloadUrl = doc.driveDownloadUrl || currentVer?.driveDownloadUrl;

    if (driveDownloadUrl) {
      void downloadPortalDocument(driveDownloadUrl).catch(error=>portalNotice(error.message));
      return;
    }

    portalNotice('O PDF ainda não foi arquivado no Google Drive. Aguarde a conclusão da etapa correspondente.');
  };

  const handleSubmitAcervo = async (e: React.FormEvent) => {
    e.preventDefault();
    const dateError=publicationDateError(publicationNotBefore,acervoIsPublic||acervoExpandedPublic);
    if(dateError){portalNotice(dateError);return;}
    if(publicationEditing){
      if(!publicationView||publicationBusy||isSubmittingAcervo||acervoUploading)return;
      setPublicationBusy(true);setIsSubmittingAcervo(true);
      try{
        const pending=publicationView.request&&publicationView.request.status!=='COMPLETED'&&publicationView.request.status!=='EDITING';
        const same=acervoIsPublic===publicationView.publishFullWork&&acervoExpandedPublic===publicationView.publishExpandedAbstract&&publicationNotBefore===publicationView.publicationNotBefore;
        const result=await apiClient.changePublicationChoice(processId,{publicationNotBefore,publishFullWork:acervoIsPublic,publishExpandedAbstract:acervoExpandedPublic,expectedRevision:publicationView.revision,confirmed:true,...(pending&&same?{requestId:publicationView.request!.id}:{})});
        setPublicationView(result);setPublicationEditing(false);editingSectionRef.current=null;
        await loadData({quiet:true});
        portalNotice(result.request?.lastError||(result.request?.status==='COMPLETED'?'Publicação atualizada.':'Solicitação registrada. O novo termo aguarda assinatura e sincronização.'));
      }catch(error){portalNotice(error instanceof Error?error.message:'Não foi possível salvar a alteração.');}
      finally{setPublicationBusy(false);setIsSubmittingAcervo(false);}
      return;
    }
    if (!canSubmitAcervo || isAcervoSubmitted || isSubmittingAcervo || repositorySubmitInFlight.current || acervoUploading) return;
    if (deliveryBlocker) {
      portalNotice(deliveryBlocker.error);
      return;
    }

    const keywordsList = acervoKeywords
      .split(',')
      .map(normalizeAcademicKeyword)
      .filter(Boolean);

    if (keywordsList.length !== 5) {
      portalNotice('Informe exatamente 5 (cinco) palavras-chave separadas por vírgula.');
      return;
    }

    if (!acervoResumo.trim()) {
      portalNotice('O Resumo Síntese do TCC é obrigatório.');
      return;
    }

    if (!acervoTrabalhoCompleto.trim()) {
      portalNotice('O anexo do Trabalho Completo / Monografia é obrigatório.');
      return;
    }
    if(acervoExpandedPublic&&!acervoResumoExpandido.trim()){
      portalNotice('Anexe o resumo expandido antes de autorizar sua publicação.');
      return;
    }
    const requestScope=legacyAccessScope.current;
    const operatorEmail=accountView?.masterEmail || userEmail;

    const submission={
        palavrasChave: keywordsList,
        resumoSintese: acervoResumo.trim(),
        publicationNotBefore,
        publishFullWork: acervoIsPublic,
        publishExpandedAbstract: acervoExpandedPublic,
        workType: 'MONOGRAFIA',
        signatureProvider: termSignatureProvider
    };
    repositorySubmitInFlight.current=true;
    setIsSubmittingAcervo(true);
    try {
      let result;
      try{result=await apiClient.submitFinalData(processId,submission);}
      catch(error){
        // A timeout is an unknown result, not proof that the write failed.
        // Reconcile once by an authorized read; never resend the POST or emails.
        if(!(error instanceof ApiRequestError)||(error.status!==0&&error.status<500))throw error;
        if(requestScope!==legacyAccessScope.current)return;
        const recorded=await apiClient.getProcessById(processId,{timeoutMs:10_000}).catch(()=>null);
        if(!recorded||!repositorySubmissionConfirmed(process,recorded,submission,operatorEmail))throw error;
        result=recorded;
      }

      if(requestScope!==legacyAccessScope.current)return;
      if(result.id!==process.id||!result.acervo?.submittedAt)throw new Error('O servidor ainda não confirmou a entrega final. Seus campos foram preservados.');
      setProcess(result);
      lastProcessRevision.current={revision:result.dataRevision,updatedAt:result.updatedAt};
      editingSectionRef.current=null;
      setEditingSection(null);
      setRemoteUpdatePending(false);
      setRepositoryReopenNotice('');
      setActiveTab('docs');setProcessLink(process.id,'docs');
      setSignatureNotice({ok:true,text:finalDeliveryMessage(result, automaticAsten)});
      // The durable POST acknowledgement is sufficient to leave the form.
      // Drive/ASTEN follow-up may still hold the runtime lease: this read must
      // never keep a confirmed save busy or turn a refresh failure into a save error.
      void loadData({quiet:true}).catch(()=>{
        if(requestScope===legacyAccessScope.current)setRepositoryReopenNotice('Entrega confirmada. Não foi possível atualizar a lista de documentos. Atualize os documentos para conferir as assinaturas.');
      });
    } catch (err: any) {
      if(requestScope===legacyAccessScope.current)portalNotice(err.message || 'Erro ao salvar dados do acervo.');
    } finally {
      if(requestScope===legacyAccessScope.current){repositorySubmitInFlight.current=false;setIsSubmittingAcervo(false);}
    }
  };

  const handleAcervoPdfUpload = async (kind:'trabalho-completo'|'resumo-expandido',file?:File) => {
    if(!file||acervoFieldsLocked)return;
    if(file.type!=='application/pdf'&&!file.name.toLowerCase().endsWith('.pdf')){portalNotice('Selecione um arquivo PDF.');return;}
    if(file.size>24*1024*1024){portalNotice('O PDF deve ter no máximo 24 MB.');return;}
    setAcervoUploading(kind);
    try{
      let publicationRevision:number|undefined;
      if(publicationEditing){
        if(!publicationView)throw Error('Reabra a edição antes de substituir o arquivo.');
        const prepared=await apiClient.preparePublicationFileEdit(processId,publicationView.revision);
        setPublicationView(prepared);publicationRevision=prepared.revision;
      }
      const uploaded=await apiClient.uploadProcessPdfFile(processId,kind,file,publicationRevision);
      if(publicationEditing)setPublicationView(await apiClient.getPublicationChoice(processId));
      if(kind==='trabalho-completo')setAcervoTrabalhoCompleto(uploaded.fileName);else setAcervoResumoExpandido(uploaded.fileName);
      portalNotice(uploaded.id.startsWith('local_review_')?'PDF de demonstração salvo neste computador, vinculado a este TCC.':'PDF armazenado com segurança na pasta deste TCC no Google Drive.');
      await loadData({ preserveAcervoDraft: true });
    }catch(err:any){portalNotice(err.message||'Falha ao enviar o PDF ao Google Drive.');}
    finally{setAcervoUploading('');}
  };

  const handleReopenEvaluation = async () => {
    if(reopeningEvaluation)return;
    const reason=await portalPrompt('A ata anterior sairá do fluxo de assinatura. Informe o motivo da reabertura com pelo menos 10 caracteres.','');
    if (reason!==null) {
      if(reason.trim().length<10||reason.trim().length>1000){portalNotice('Informe o motivo com 10 a 1.000 caracteres.');return;}
      setReopeningEvaluation(true);
      try {
        await apiClient.reopenEvaluation(process.id,reason.trim());
        await loadData();
        portalNotice('Conceito e ata reabertos. Confira os dados e gere a nova versão.');
      } catch (err: any) {
        portalNotice(err.message || 'Não foi possível reabrir conceito e ata.');
      } finally {setReopeningEvaluation(false);}
    }
  };

  const handleCoauthorDecision = async (decision:'ACCEPT'|'REJECT') => {
    try { await apiClient.respondCoauthorInvitation(process.id,decision); await loadData(); portalNotice(decision==='ACCEPT'?'Vínculo de autoria confirmado.':'Vínculo recusado. O autor principal deverá corrigir o cadastro.'); }
    catch (error) { portalNotice(error instanceof Error?error.message:'Não foi possível responder ao convite.'); }
  };

  const renderAdministrativeDocument = (type: ProcessDocument['type']) => {
    const docInfo = administrativeDocumentLabels[type];
    const doc = documents.find(item => item.type === type);
    if (!doc && type === 'TERMO' && process.acervo?.publicationChange) {
      const change = process.acervo.publicationChange;
      return <ProcessDocumentCard key={type} title={docInfo.title} signerNote={docInfo.signer}
        status={change.status === 'AWAITING_SIGNATURE' ? 'Novo termo pendente' : 'Termo anterior retirado'}
        statusDescription="A versão anterior permanece no histórico privado do processo."
        available={false} onView={()=>{}} onDownload={()=>{}} />;
    }
    if (!doc) return <ProcessDocumentCard key={type} title={docInfo.title} signerNote={docInfo.signer}
      status={docInfo.pending} available={false} onView={()=>{}} onDownload={()=>{}} />;
    const {publicationDeclined:termDeclined,available:isDownloadable}=administrativeDocumentAvailability(process,doc,readOnly);
    const revision = signatureDocumentRevision(process, doc.type);
    const signatureOpen = !readOnly && doc.status !== 'ASSINADO' && doc.status !== 'NAO_DISPONIVEL'
      && doc.requiresSignature && !termDeclined && !documentSignatureCompleted(signatureJobs, process.id, doc.type, revision);
    const canRequestSignature = signatureOpen && (isMasterAdmin || (doc.type === 'DECLARACAO' && isCommissionPresident)
      || (doc.type === 'ATA' && isAdvisor) || (doc.type === 'TERMO' && (isStudent || isAdvisor)));
    const frozenDownloadJob=frozenGovbrDownloadJob(process.id,doc.type,revision,doc.currentVersion,signatureJobs,normEmail);
    const canUseGovbr = signatureAccessConfirmed && !signatureRequiresInstitutionalLogin
      && (canRequestSignature || (signatureOpen && Boolean(frozenDownloadJob)));
    const signingJob = doc.status === 'NAO_DISPONIVEL' ? undefined : currentDocumentSignatureJob(process.id,doc.type,revision,doc.currentVersion,signatureJobs);
    const astenJob = signatureJobs.find(job => job.documentType === doc.type && job.provider === 'ASTEN' && !job.removedFromLogsAt && job.sourceDataRevision === revision);
    const usesAutomaticAsten = automaticAsten || ['ATA','TERMO','DECLARACAO'].includes(doc.type);
    const canSendAsten = signatureAccessConfirmed && !signatureRequiresInstitutionalLogin && canRequestSignature && !usesAutomaticAsten;
    const astenIntent = process.astenSignatureIntent;
    const automaticStatus = usesAutomaticAsten && doc.status!=='ASSINADO' && !readOnly && !termDeclined && (signatureOpen || astenJob)
      ? automaticAstenDocumentStatus(astenJob, astenIntent?.documentType === doc.type && astenIntent.revision === revision, doc.type !== 'CONVITE' && process.signatureProviderPreferences?.[doc.type] === 'GOV_BR', Boolean(astenIntent?.documentType === doc.type && astenIntent.revision === revision && astenIntent.attemptedAt), astenIntent?.documentType === doc.type && astenIntent.revision === revision ? astenIntent.lastError : undefined)
      : null;
    let status = docInfo.pending;
    let statusDescription: string | undefined;
    if (termDeclined) {
      status = 'Publicação não autorizada';
      statusDescription = 'O termo de autorização não foi gerado.';
    } else if (isDownloadable) {
      status = process.legacyRecord?'Documento histórico disponível':type==='ATA'?'Ata assinada':docInfo.generated;
      statusDescription = doc.signatureProvider
        ? doc.signatureProvider==='ASTEN'?'Assinatura realizada pela ASTEN, com solicitação enviada automaticamente por e-mail.':'Assinatura realizada pelo Gov.br.'
        : readOnly
        ? 'Documento emitido. Abra o original no Google Drive.'
        : type === 'CONVITE' && !process.defesa.invitationSentAt
          ? 'Documento disponível para consulta. Envio à banca pendente.'
          : 'Documento disponível para consulta.';
    } else if (signingJob?.driveUnsignedFileId || (type==='ATA' && process.avaliacao.reviewedAta)) {
      status = type==='ATA'?'Ata gerada':docInfo.generated;
      statusDescription = signingJob?.status==='DRIVE_SYNC_PENDING'
        ? 'Aguarda a conferência e o arquivamento do PDF.'
        : 'Aguarda as assinaturas exigidas.';
    }
    if (doc.status === 'GERANDO') statusDescription = 'O PDF está sendo gerado.';
    if (doc.status === 'COM_ERRO') statusDescription = 'A comissão deve conferir a pendência de assinatura.';

    const progress=doc.signatureProgress||documentSignatureProgress(process,doc,signatureJobs);
    const showSignerChecklist = (doc.type === 'ATA' || doc.type === 'TERMO') &&
      !isDownloadable && !termDeclined && doc.status === 'AGUARDANDO_ASSINATURA' &&
      (!progress || progress.signed < progress.total);
    const checklist = signingJob && signatureOpen && hasPendingSigners(signingJob)
      ? signingJob.signers.map(({name,status})=>({name,signed:status==='SIGNED'}))
      : doc.signatureChecklist;
    const pendingSignature=Boolean(progress?.generated&&!isDownloadable&&!termDeclined);
    if(pendingSignature&&progress){
      status=type==='ATA'?'Ata gerada — pendente de assinatura':`${docInfo.generated} — pendente de assinatura`;
      statusDescription=signatureProgressDescription(progress, doc.type);
    }else if(isDownloadable&&doc.requiresSignature){
      statusDescription=`Documento disponível para consulta.${doc.signatureProvider==='ASTEN'?' Assinatura realizada pela ASTEN, com solicitação enviada automaticamente por e-mail.':doc.signatureProvider==='GOV_BR'?' Assinatura realizada pelo Gov.br.':''}`;
    }

    return <ProcessDocumentCard key={doc.id}
      title={docInfo.title}
      signerNote={signatureSignerNote(signingJob,docInfo.signer)}
      signers={showSignerChecklist ? checklist : undefined}
      status={status}
      statusDescription={statusDescription}
      tone={termDeclined?'denied':pendingSignature?'progress':isDownloadable?'available':'pending'}
      available={isDownloadable} unavailable={!isDownloadable&&!canUseGovbr}
      onView={()=>void handleDocumentAccess(doc,'view')} onDownload={()=>void handleDocumentAccess(doc,'download')}>
      {(automaticStatus || canUseGovbr || canSendAsten) && <div className="portal-document-signature-actions flex flex-col gap-2">
        {automaticStatus && !pendingSignature && <p role="status" className="text-center text-xs font-semibold">{automaticStatus}</p>}
        {canSendAsten && <button type="button" onClick={()=>handleSignDocument(doc)} disabled={signatureWorking!==''} className="portal-action portal-signature-provider-action"><ShieldCheck className="h-4 w-4"/>Asten</button>}
        {canUseGovbr && <button type="button" onClick={()=>{setGovbrDownloadOnly(!canRequestSignature);setGovbrDocument(doc);}}
          disabled={signatureWorking!==''} className="portal-action portal-signature-provider-action portal-govbr-fallback-action">
          <FileCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{GOV_BR_FALLBACK_LABEL}</span>
        </button>}
      </div>}
    </ProcessDocumentCard>;
  };

  const documentSignatureNotice = signatureNotice&&(!signatureNotice.documentType||!documents.some(doc=>doc.type===signatureNotice.documentType&&doc.status==='ASSINADO'))&&<div role="status" className={`rounded-lg border p-3 text-xs font-bold flex items-start justify-between gap-3 ${signatureNotice.ok?'portal-instruction':'border-red-200 bg-red-50 text-red-900'}`}><span>{signatureNotice.text}</span><button type="button" onClick={()=>setSignatureNotice(null)} className="shrink-0 underline" aria-label="Fechar aviso de documento">Fechar aviso</button></div>;

  // Visual classes derived from localFormat
  const cardRadiusClass = localFormat.cardBorderRadius || 'rounded-xl';
  const cardPaddingClass =
    localFormat.cardPadding === 'compact'
      ? 'p-3.5 sm:p-4'
      : localFormat.cardPadding === 'spacious'
      ? 'p-6 sm:p-8'
      : 'p-5 sm:p-6';

  const cardStyleClass =
    localFormat.cardStyle === 'elevated'
      ? 'shadow-md'
      : localFormat.cardStyle === 'flat'
      ? 'shadow-none'
      : localFormat.cardStyle === 'subtle_tint'
      ? 'shadow-2xs bg-[var(--portal-surface-card)]'
      : 'shadow-2xs';

  const titleSizeClass =
    localFormat.titleFontSize === 'sm'
      ? 'text-xs sm:text-sm'
      : localFormat.titleFontSize === 'lg'
      ? 'text-sm sm:text-base font-extrabold'
      : localFormat.titleFontSize === 'xl'
      ? 'text-base sm:text-lg font-black'
      : 'text-xs sm:text-sm font-bold';

  const titleWeightClass =
    localFormat.titleFontWeight === 'black'
      ? 'font-black'
      : localFormat.titleFontWeight === 'semibold'
      ? 'font-semibold'
      : 'font-bold';

  const primaryAccentColor = localFormat.primaryActionColor || 'var(--portal-brand-header)';
  const modalWidthClass = localFormat.modalMaxWidth === '5xl'
    ? 'max-w-5xl'
    : localFormat.modalMaxWidth === '7xl'
      ? 'max-w-7xl'
      : localFormat.modalMaxWidth === 'full'
        ? 'max-w-none'
        : 'max-w-6xl';
  const modalRadiusClass = localFormat.modalBorderRadius === 'none'
    ? 'rounded-none'
    : localFormat.modalBorderRadius || 'rounded-2xl';
  const modalShadowClass = localFormat.modalShadow === 'none'
    ? 'shadow-none'
    : localFormat.modalShadow === 'subtle'
      ? 'shadow-sm'
      : localFormat.modalShadow === 'medium'
        ? 'shadow-lg'
        : 'shadow-2xl';

  const isTabVisible = (tabId: string) => {
    if (localFormat.viewMode === 'continuous') return true;
    if ((tabId === 'defesa' || tabId === 'banca') && activeTab === 'cadastral') return true;
    return activeTab === tabId;
  };

  return (
    <div
      id="process-detail-container"
      className={`portal-tcc-detail ${isModal ? 'space-y-0' : `space-y-3 mx-auto ${modalWidthClass}`} ${modalRadiusClass} ${modalShadowClass} ${isModal ? 'overflow-visible pb-5' : 'overflow-hidden'}`}
      style={{ backgroundColor: 'var(--portal-surface-page)', color: '#0f172a' }}
    >
      {isModal ? (
        <header className="portal-modal-header sticky top-0 z-30 flex items-center justify-between gap-3 px-4" style={{ backgroundColor: 'var(--portal-brand-header)', color: '#ffffff' }}>

          <div className="flex min-w-0 items-center gap-2"><FileText className="h-4 w-4 shrink-0 text-white" aria-hidden="true"/><div className="min-w-0"><h1 className="truncate text-[12px] font-black normal-case tracking-wide">Detalhes do TCC</h1></div></div>
          <div className="flex shrink-0 items-center gap-1.5">
            {showDownloadPicker && (
              <>
                <button type="button" className="portal-toolbar-icon-button disabled:opacity-60"
                  aria-label="Escolher documentos para baixar" title={`Baixar ${downloadLabel}`} aria-describedby="available-download-count"
                  disabled={isDownloadingDocuments || !downloadOptions.length}
                  onClick={() => {
                    setDownloadSelection(downloadOptions.map(option => option.type));
                    setDownloadPicker(true);
                  }}>
                  <Download className="h-3.5 w-3.5" aria-hidden="true"/>
                </button>
                <span id="available-download-count" hidden>{downloadLabel}</span>
                <span className="portal-toolbar-group-divider" role="separator" aria-orientation="vertical" />
              </>
            )}
            {!readOnly&&<button type="button" onClick={()=>{setAuditHistory(null);setShowAuditLogModal(true);}} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white bg-white text-slate-950" title="Histórico de Auditoria" aria-label="Abrir histórico de auditoria"><History className="h-4 w-4"/></button>}
            {isMasterAdmin&&!readOnly&&<button type="button" onClick={()=>{deletionScopeRef.current=deletionScope;deletionDialogRef.current=true;setDeletionTarget({id:process.id,protocol:process.protocolo,title:process.titulo||'',authors:formatStudentsString(process.aluno1,process.aluno2,process.aluno3)});setShowDeleteModal(true);}} className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white bg-white text-rose-700" aria-label="Excluir trabalho"><Trash2 className="h-4 w-4"/></button>}
          </div>
        </header>
      ) : null}
      {isModal && <div className="portal-modal-divider" aria-hidden="true" />}
      {remoteUpdatePending&&(
        <div role="alert" className="mx-3 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
          <span>Há uma versão mais recente deste TCC. Seu preenchimento foi preservado. Ao terminar ou cancelar a edição, os dados serão atualizados.</span>
          <button type="button" onClick={()=>{setEditingSection(null);editingSectionRef.current=null;void loadData(true);}} className="rounded-lg bg-amber-800 px-3 py-2 font-bold text-white">Descartar edição e atualizar</button>
        </div>
      )}
      <section id="tcc-detail-workspace" className="portal-tcc-workspace mx-3 mt-2">
      <section aria-label="Seções do TCC" className="portal-tcc-workspace-tabs">
        <div ref={tabList} className="portal-tcc-tab-list">
          {([
            {id:'cadastral',label:'Dados do processo',icon:FileText,show:localFormat.showSectionCadastral!==false||localFormat.showSectionBanca!==false},
            {id:'avaliacao',label:'Conceito e Ata',icon:Award,show:localFormat.showSectionAvaliacao!==false},
            {id:'acervo',label:'Repositório acadêmico',icon:BookOpen,show:localFormat.showSectionAcervo!==false},
            {id:'docs',label:'Documentos administrativos',icon:FileCheck,show:localFormat.showSectionDocs!==false},
            {id:'andamento',label:'Andamento e retomada do processo',icon:RefreshCw,show:isMasterAdmin&&!readOnly},
          ] as const).filter(tab=>tab.show).map(({id,label,icon:Icon})=>(
            <button key={id} data-process-tab={id} type="button" aria-pressed={activeTab===id}
              onClick={()=>{setActiveTab(id);setProcessLink(process.id,id);}}>
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true"/>
              <span>{label}</span>
            </button>
          ))}
        </div>
      </section>
      <div className="portal-tcc-workspace-content p-3">
      {!readOnly&&process.driveDataSync?.status==='PENDING'&&<aside role="status" className="portal-instruction mb-3 p-3 text-xs"><p>{process.driveDataSync.lastError||'Os dados estão salvos no Portal. A atualização do arquivo de dados no Google Drive está pendente.'}</p>{isMasterAdmin&&<button type="button" className="portal-action mt-2" disabled={retryingDriveData} onClick={()=>{setRetryingDriveData(true);void apiClient.retryProcessDriveData(process.id).then(async result=>{if(result.driveDataSync?.status!=='SYNCED')portalNotice(result.driveDataSync?.lastError||'A sincronização continua pendente. Confira a conexão Google em Configurações.');await loadData({quiet:true});}).catch(error=>portalNotice(error instanceof Error?error.message:'Não foi possível sincronizar os dados no Drive.')).finally(()=>setRetryingDriveData(false));}}>{retryingDriveData?'Sincronizando…':'Sincronizar dados no Drive'}</button>}</aside>}
      {isMasterAdmin&&!readOnly&&isTabVisible('andamento')&&<section key={process.id} aria-label="Registro de logs deste TCC"><AuditLogsPage embedded processId={process.id} recoveryVersion={recoveryVersion} processRecovery={<WorkflowRecoveryPanel processId={process.id} onUpdated={async()=>{setRecoveryVersion(version=>version+1);await loadData({quiet:true});}}/>}/></section>}

      {!readOnly && !process.legacyRecord && isTabVisible('cadastral') && effectiveDefenseReservationStatus(process) !== 'CONFIRMADO' && <ProcessFlowPanel process={process} venues={settings?.defenseLocationCatalog?.entries} jobs={signatureJobs} canConfirm={(isStudent || isMasterAdmin) && !readOnly} showStatus={localFormat.showSectionCadastral === false || !reservationStatusAlert(process)} onUpdated={loadData}/> }

      {/* ========================================================================= */}
      {/* SECTION 1: FICHA CADASTRAL E IDENTIFICAÇÃO DO PROCESSO                    */}
      {/* ========================================================================= */}
      {localFormat.showSectionCadastral !== false && isTabVisible('cadastral') && (
        <div className="portal-tcc-cadastral overflow-hidden">

          <div className="p-4 sm:p-5">
            <div className="space-y-3">
              <ProcessSummaryCard process={process} periods={defensePeriods} advisorViewerEmail={isAuthenticated && isAdvisor ? normEmail : undefined} canEdit={!readOnly&&canEditData} confirmInvitationRevalidation={hasIssuedInvitation?confirmInvitationRevalidation:undefined} canEditReservation={canEditDefense}
                isAuthenticated={isAuthenticated} studio={settings?.integrationStudio} venues={settings?.defenseLocationCatalog?.entries} onEditingChange={setSummaryEditing} onReservationSaved={saved=>{if(legacyAccessScope.current!==legacyAccessKey||saved.id!==processId)return;const previous=lastProcessRevision.current;if(previous&&(saved.dataRevision<previous.revision||(saved.dataRevision===previous.revision&&Date.parse(saved.updatedAt)<Date.parse(previous.updatedAt))))return;lastProcessRevision.current={revision:saved.dataRevision,updatedAt:saved.updatedAt};setRemoteUpdatePending(false);setProcess(saved);}} onUpdated={()=>loadData({quiet:true,preserveAcervoDraft:true})}/>
              <section className="portal-tcc-members-box" aria-label="Dados dos membros">
                <h2 className="mb-2 text-xs font-bold normal-case">Dados dos membros</h2>
                <div className="portal-members-table-scroll" role="region" aria-label="Tabela de membros com rolagem horizontal" tabIndex={0}>
                  <table className="portal-members-table">
                    <caption className="sr-only">Participantes do TCC e seus dados cadastrais</caption>
                    {!readOnly&&<colgroup><col style={{width:'12%'}}/><col style={{width:'23%'}}/><col style={{width:'10%'}}/><col style={{width:'9%'}}/><col style={{width:'26%'}}/><col style={{width:'20%'}}/></colgroup>}
                    <thead><tr><th scope="col">Função</th><th scope="col">Nome</th><th scope="col">Referência</th><th scope="col">Titulação</th>{!readOnly&&<th scope="col">E-mail</th>}<th scope="col">Instituição</th></tr></thead>
                    <tbody>
                {[
                  {role:participantRole('student',process.registrationAnswers,'ALUNO_1',process.aluno1),person:process.aluno1,student:true,key:'aluno1'},
                  ...(process.aluno2?[{role:participantRole('student',process.registrationAnswers,'ALUNO_2',process.aluno2),person:process.aluno2,student:true,key:'aluno2'}]:[]),
                  ...(process.aluno3?[{role:participantRole('student',process.registrationAnswers,'ALUNO_3',process.aluno3),person:process.aluno3,student:true,key:'aluno3'}]:[]),
                  {role:participantRole('advisor',process.registrationAnswers,'ORIENTADOR',process.orientador),person:process.orientador,student:false,key:'orientador'},
                  ...process.banca.filter(person=>readOnly?person.funcao!=='ORIENTADOR':normalizeEmail(person.email)!==normalizeEmail(process.orientador.email)&&normalizeEmail(person.email)!==normalizeEmail(process.coorientador?.email||'')).map((person,index)=>({role:participantRole('examiner',process.registrationAnswers,`EXAMINADOR_${person.funcao.match(/EXAMINER_(\d+)/)?.[1]||index+2}`,person),person,student:false,key:'banca'})),
                  ...(process.coorientador?.nome?.trim()?[{role:participantRole('coadvisor',process.registrationAnswers,'COORIENTADOR',process.coorientador),person:process.coorientador,student:false,key:'coorientador'}]:[])
                ].map(({role,person,student,key})=>{
                  const field=(property:string,value:string)=>key==='banca'
                    ? {banca:process.banca.filter(member=>member.funcao!=='ORIENTADOR').map(member=>member===person
                      ? {...withoutRegistrationIdentifiers(member),[property]:value}
                      : withoutRegistrationIdentifiers(member))}
                    : {[key]:{...withoutRegistrationIdentifiers(person),[property]:value}};
                  const contactField: RegistrationContactField = key==='banca'
                    ? ('funcao' in person && person.funcao==='EXAMINER_3'?'EXAMINADOR_3_EMAIL':'EXAMINADOR_2_EMAIL')
                    : ({aluno1:'ALUNO_1_EMAIL',aluno2:'ALUNO_2_EMAIL',aluno3:'ALUNO_3_EMAIL',orientador:'ORIENTADOR_EMAIL',coorientador:'COORIENTADOR_EMAIL'} as const)[key as 'aluno1'|'aluno2'|'aluno3'|'orientador'|'coorientador'];
                  const loginAddress=normalizeEmail(person.email)===normEmail;
                  const contactStatus=contactCheckLabel(process.contactChecks?.[contactField],person.email);
                  const showContactAction=canCheckContacts&&!loginAddress&&isEmailHeaderAddress(person.email)&&contactStatus!=='E-mail confirmado'&&contactStatus!=='Aguardando confirmação';
                  const institution = ('instituicao' in person && person.instituicao) || '';
                  const displayName = (key==='banca'||process.legacyRecord) && typeof person.tratamento==='string' ? plainPersonName(person) : person.nome;
                  return <tr key={`${key}-${person.email||person.nome}`}>
                    <th scope="row">{role}</th>
                    <td className="font-bold">{inlineField(`Nome — ${role}`,person.nome,value=>field('nome',value),'text',displayName)}</td>
                    <td>{inlineField(`Tratamento — ${role}`,person.tratamento||'',value=>field('tratamento',value),'text',person.tratamento||'Não informado',canEditData,false,student?STUDENT_TREATMENTS:key==='banca'?COMMITTEE_TREATMENTS:FACULTY_TREATMENTS)}</td>
                    <td>{student?<span aria-label="Não se aplica">—</span>:inlineField(`Titulação — ${role}`,'titulacao' in person?person.titulacao||'':'',value=>field('titulacao',value),'text','titulacao' in person?person.titulacao||'Não informada':'Não informada',canEditData,false,ACADEMIC_DEGREES)}</td>
                    {!readOnly&&<td>{(student?localFormat.showStudentEmail:localFormat.showAdvisorEmail)!==false?<>
                      {inlineField(`E-mail — ${role}`,person.email,value=>field('email',value),'email')}
                      {(process.contactChecks||canCheckContacts)&&<div className="mt-1 flex flex-wrap justify-center gap-2 text-xs">
                        <span>{loginAddress&&contactStatus!=='E-mail confirmado'?'E-mail do acesso':contactStatus}</span>
                        {showContactAction&&<button type="button" className="font-semibold underline disabled:opacity-50" aria-label={`Enviar link de confirmação para ${person.nome}`} disabled={checkingContact} onClick={()=>void requestContactCheck(contactField,person.email)}>Enviar link</button>}
                      </div>}
                    </>:<span aria-label="Não exibido">—</span>}</td>}
                    <td className="portal-members-institution">{student?<span className="portal-inline-field-value">UFES</span>:localFormat.showAdvisorInstitution!==false?inlineField(`Instituição — ${role}`,institution,value=>field('instituicao',value),'text',displayParticipantInstitution(institution)):<span aria-label="Não exibido">—</span>}</td>
                  </tr>;
                })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* SECTION 3: COMPOSIÇÃO DA BANCA EXAMINADORA                                */}
      {/* ========================================================================= */}
      {/* ========================================================================= */}
      {/* SECTION 4: CONCEITO E ATA                                               */}
      {/* ========================================================================= */}
      {localFormat.showSectionAvaliacao !== false && isTabVisible('avaliacao') && (
        <>
        {signatureRequiresInstitutionalLogin && isAdvisor && process.avaliacao.status !== 'CONCLUIDO' && <p className="portal-instruction p-3 text-sm">Entre com o e-mail institucional para encaminhar a ata para assinatura.</p>}
        <AdvisorEvaluationPanel publicReadOnly={readOnly} process={process} unsignedAtaUrl={unsignedAtaUrl} canEvaluate={!process.legacyRecord && isAuthenticated && isAdvisor && signatureAccessConfirmed && !signatureRequiresInstitutionalLogin}
          canReviewData={isAuthenticated&&!readOnly&&(isAdvisor||isMasterAdmin)&&!processDataReviewBlocker(process,signatureJobs)} canChangeAdvisorEmail={isMasterAdmin} onEditingChange={setSummaryEditing} onDataReviewed={saved=>{
            if(legacyAccessScope.current!==legacyAccessKey||saved.id!==processId)return;
            lastProcessRevision.current={revision:saved.dataRevision,updatedAt:saved.updatedAt};
            setRemoteUpdatePending(false);setProcess(saved);
          }}
          canReopen={!process.legacyRecord && (isMasterAdmin || isAdvisor) && !readOnly && !isAcervoSubmitted && !process.acervo?.firstSubmittedAt && process.status!=='CONCLUIDO'} reopening={reopeningEvaluation} onReopen={handleReopenEvaluation} onUpdated={(recorded,updatedDocuments,recovered)=>{
            setProcess(recorded);
            if(updatedDocuments)setDocuments(updatedDocuments);
            if(recovered)setSignatureNotice({ok:true,documentType:'ATA',text:'A ata já consta como registrada. Confira a versão salva abaixo.'});
            const section=processWorkflowSection(recorded);
            setActiveTab(section);
            setProcessLink(recorded.id,section);
            if(!updatedDocuments)void loadData({quiet:true,preserveAcervoDraft:true}).catch(()=>undefined);
          }} />
        </>
      )}

      {/* ========================================================================= */}
      {/* SECTION 5: PAINEL DE DOCUMENTOS E ASSINATURAS GERENCIADAS                */}
      {/* ========================================================================= */}
      {process.legacyRecord && localFormat.showSectionDocs !== false && isTabVisible('docs') && <LegacyAdministrativeDocuments key={legacyAccessKey} processId={process.id} canAccessOriginals={isAuthenticated&&isMasterAdmin} canAccessEvaluation={isAuthenticated&&process.canAccessLegacyEvaluation===true} publicDocuments={documents}/>}
      {!process.legacyRecord && localFormat.showSectionDocs !== false && isTabVisible('docs') && (repositoryReopenNotice?<aside role="status" className="portal-instruction p-3 text-sm"><p>{repositoryReopenNotice}</p><button type="button" disabled={isSubmittingAcervo} className="portal-action mt-2" onClick={()=>void retryRepositoryDocuments()}>Atualizar documentos</button></aside>:<ProcessDocumentsPanel count={showDownloadPicker ? undefined : downloadOptions.length} notices={<>
        {validPublicationDate(process.acervo?.publicationNotBefore)&&<aside className="portal-instruction p-3 text-sm" role="status">{embargoNotice(process.acervo.publicationNotBefore)}</aside>}
            {signatureRequiresInstitutionalLogin && <p className="portal-instruction p-3 text-sm">Entre com o e-mail institucional para acessar as ações de assinatura.</p>}
            {!signatureRequiresInstitutionalLogin&&!readOnly&&documents.some(doc=>doc.requiresSignature&&doc.status!=='ASSINADO'&&doc.status!=='NAO_DISPONIVEL')&&<aside className="portal-instruction p-3 text-xs"><p className="font-semibold">Orientações</p><ul className="mt-1 list-disc space-y-1 pl-5">{!publicationDeclined(process)&&<li>O termo de autorização e publicação deve ser assinado pelos autores e pelo orientador.</li>}<li>{ASTEN_SIGNATURE_GUIDANCE}</li><li>A geração do documento e o envio do e-mail com o link de assinatura pela ASTEN podem levar alguns minutos.</li><li>Se a Asten falhar, selecione Gov.br no cartão do documento. Baixe o PDF e, se for responsável pela devolução, envie o mesmo arquivo com todas as assinaturas exigidas.</li></ul></aside>}
            {documentSignatureNotice}

            {verifications.length > 0 && (
              <div className="rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface-panel)] p-3">
                <div className="mb-2 flex items-center gap-2 text-[11px] font-black normal-case tracking-wide text-sky-950"><ShieldCheck className="h-4 w-4" />Autenticidade dos documentos assinados</div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {verifications.map((verification) => (
                    <a key={`${verification.documentType}-${verification.version}`} href={verification.url} target="_blank" rel="noreferrer" className="flex items-center justify-between rounded-lg border border-sky-200 bg-white px-3 py-2 text-xs font-bold text-sky-900 hover:border-sky-400">
                      <span>{verification.documentType} • versão {verification.version}</span><ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  ))}
                </div>
              </div>
            )}

        </>}>

              <ReservationReceiptCard initialItems={receiptItems} protocol={process.protocolo} privateProcessId={readOnly?undefined:process.id} revision={process.defesa.reservationRevision} currentStatus={effectiveDefenseReservationStatus(process)} downloadUrl={hasReservationReceipt ? `/api/public/processes/${encodeURIComponent(process.protocolo)}/reservation-receipt` : undefined}/>
              {(Object.keys(administrativeDocumentLabels) as ProcessDocument['type'][]).map(renderAdministrativeDocument)}
        </ProcessDocumentsPanel>
      )}

      {/* ========================================================================= */}
      {/* SECTION 6: FICHA E ACERVO PÚBLICO NO REPOSITÓRIO DIGITAL                  */}
      {/* ========================================================================= */}
      {localFormat.showSectionAcervo !== false && isTabVisible('acervo') && (
        <div id="acervo-digital-section" className="overflow-hidden">
          <div className="portal-repository-content">
            {canChangePublication&&!publicationEditing&&<div className="flex justify-end pb-3"><button type="button" className="portal-action" style={{background:'#b91c1c',borderColor:'#b91c1c',color:'#fff'}} disabled={publicationBusy} onClick={()=>void openPublicationEditing()}>Alterar publicação dos arquivos</button></div>}
            {readOnly&&!publicationEditing ? (
              <div className="portal-repository-grid">
                {privateLegacyAccess?.error&&<p role="alert" className="portal-instruction p-3 text-xs">{privateLegacyAccess.error}</p>}
                {privateLegacyAccess&&legacyAcademicDownloadError&&<p role="alert" className="portal-instruction p-3 text-xs">{legacyAcademicDownloadError}</p>}
                <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="mb-3 text-xs font-bold">Resumo síntese do TCC</h3><p className="whitespace-pre-wrap text-justify text-sm">{privateLegacyData?.resumo||process.acervo?.resumoSintese||(process.legacyRecord?'Resumo não localizado no acervo importado.':'Resumo ainda não informado.')}</p></section>
                <section className="rounded-xl border border-slate-200 bg-white p-4"><h3 className="mb-3 text-xs font-bold">Palavras-chave</h3><div className="grid grid-cols-1 gap-2 sm:grid-cols-5">{(privateLegacyData?.palavrasChave||process.acervo?.palavrasChave||[]).map((word,index)=><span key={index} className="rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">{normalizeAcademicKeyword(word)}</span>)}</div></section>
                {[
                  {kind:'TRABALHO_COMPLETO',title:'Trabalho completo',url:process.acervo?.trabalhoCompletoFileUrl},
                  {kind:'RESUMO_EXPANDIDO',title:'Resumo expandido',url:process.acervo?.resumoExpandidoFileUrl},
                  ...(privateLegacyData?.files.some(file=>file.kind==='DOCUMENTO_ACADEMICO')?[{kind:'DOCUMENTO_ACADEMICO',title:'Documento acadêmico',url:undefined}]:[]),
                ].flatMap(definition=>{
                  const originals=privateLegacyData?.files.filter(file=>file.kind===definition.kind)||[];
                  return originals.length?originals.map(file=>({...definition,url:file.downloadUrl,fileName:file.fileName,privateIndex:file.index,isPublic:file.isPublic})):[{...definition,fileName:undefined,privateIndex:undefined,isPublic:Boolean(definition.url)}];
                }).map(file=><section key={`${file.kind}-${file.privateIndex??'public'}`} className="portal-tcc-document-card flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4"><div className="min-w-0"><h3 className="text-xs font-bold">{file.title}</h3><p className="mt-2 text-sm">{file.url?(file.isPublic?'Disponível para consulta pública':'Disponível para consulta restrita'):'Não disponível para consulta pública'}</p>{file.fileName&&<p className="mt-1 break-all text-xs text-slate-600">{file.fileName}</p>}</div>{file.url&&file.isPublic?<PublicRepositoryFileActions url={file.privateIndex!==undefined?`/api/legacy-academic-records/${encodeURIComponent(process.id)}/files/${file.privateIndex}/download`:file.url}/>:file.privateIndex!==undefined?<div className="flex flex-wrap gap-2"><button type="button" disabled={!file.url} className="portal-action" onClick={()=>void openAcademicDocument(file.kind==='TRABALHO_COMPLETO'?'trabalho-completo':'resumo-expandido',file.privateIndex)}>Ver</button><button type="button" disabled={!file.url||legacyAcademicDownload!==null} className="portal-action shrink-0" onClick={()=>void downloadPrivateLegacyFile(file.privateIndex!)}><Download className="h-4 w-4"/>{legacyAcademicDownload===file.privateIndex?'Baixando…':'Baixar original restrito'}</button></div>:null}</section>)}
              </div>
            ) : (
              <>
              <form id="repository-delivery-form" data-delivery-locked={acervoFieldsLocked} onSubmit={handleSubmitAcervo} className="space-y-2">
                {accountView&&(publicationEditing||(canSubmitAcervo&&!isAcervoSubmitted))&&<p role="note" className="portal-instruction p-3 text-sm">A entrega e a decisão de publicação serão registradas em nome do Master.</p>}
                {repositoryReopenNotice&&<aside role="status" className="portal-instruction p-3 text-sm"><p>{repositoryReopenNotice}</p><button type="button" disabled={isSubmittingAcervo} className="portal-action mt-2" onClick={()=>void retryRepositoryDocuments()}>Atualizar documentos</button></aside>}
                {!isAcervoSubmitted&&!publicationEditing&&deliveryBlocker&&<p role="status" className="portal-instruction p-3 text-sm">{deliveryBlocker.error}</p>}
                {!isAcervoSubmitted&&!publicationEditing&&!deliveryBlocker&&<aside role="status" className="portal-instruction mx-auto w-fit max-w-[calc(100%_-_1rem)] p-3 text-left text-sm sm:max-w-[calc(100%_-_2rem)]"><p className="font-semibold">Orientações</p><ul className="mt-1 list-disc space-y-1 pl-5">{ataIsArchived&&<li>A entrega final está liberada. Qualquer um dos autores pode enviar os documentos.</li>}<li>Preencha o resumo e as palavras-chave e anexe o PDF do trabalho completo. O envio do TCC é obrigatório.</li><li>A publicação do trabalho completo e do resumo expandido é opcional. Assinale a caixa de seleção correspondente ao arquivo que deseja tornar público. Se nenhuma caixa for assinalada, nenhum dos dois arquivos será publicado.</li><li>Confirme a entrega. Se você autorizar a publicação de algum arquivo, o termo de autorização será gerado automaticamente, e a ASTEN enviará por e-mail a solicitação de assinatura aos autores e ao orientador. Cada signatário deverá assinar pelo link recebido.</li></ul></aside>}
                <fieldset disabled={acervoFieldsLocked} className={`portal-repository-grid ${acervoFieldsLocked?'portal-repository-locked':''}`}>
                                  {/* Card 2: Resumo Síntese */}
                  <div className="bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-extrabold normal-case tracking-wider text-slate-800 flex items-center gap-1.5">
                        <FileText className="w-3.5 h-3.5 text-[var(--portal-brand-header)]" />
                        <span>Resumo Síntese do TCC</span>
                        <span className="text-rose-500">*</span>
                      </label>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${acervoResumo.trim() ? 'bg-[var(--portal-surface-inner)] text-[var(--portal-brand-header)] border-[var(--portal-border)]' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                        {acervoResumo.trim() ? 'Preenchido' : 'Obrigatório'}
                      </span>
                    </div>

                    <textarea
                      required
                      disabled={!ataIsArchived||publicationEditing} value={acervoResumo}
                      aria-label="Resumo síntese do TCC"
                      aria-describedby="acervo-resumo-limit"
                      maxLength={2000}
                      rows={8}
                      onChange={(e) => {editingSectionRef.current='acervo';setAcervoResumo(e.target.value);}}
                      placeholder="Resumo do TCC: objetivo, método, principais resultados e conclusão, em até três parágrafos e 2.000 caracteres."
                      className="w-full text-xs font-medium p-3 border border-slate-300 rounded-lg bg-[var(--portal-surface-inner)] focus:bg-white focus:ring-2 focus:ring-emerald-700 outline-none transition-all font-sans"
                    />
                    <p id="acervo-resumo-limit" className="text-right text-xs text-slate-600">{acervoResumo.length.toLocaleString('pt-BR')} / 2.000 caracteres · até três parágrafos</p>
                  </div>
                  {/* Card 1: Palavras-Chave */}
                  <div className="bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs space-y-3">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-extrabold normal-case tracking-wider text-slate-800 flex items-center gap-1.5">
                        <Tag className="w-3.5 h-3.5 text-[var(--portal-brand-header)]" />
                        <span>Palavras-Chave</span>
                        <span className="text-rose-500">*</span>
                      </label>
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${acervoKeywords.split(',').filter(word=>word.trim()).length===5 ? 'bg-[var(--portal-surface-inner)] text-[var(--portal-brand-header)] border-[var(--portal-border)]' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                        {acervoKeywords.split(',').filter(word=>word.trim()).length===5 ? 'Preenchido' : 'Obrigatório'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">{Array.from({length:5},(_,index)=><input key={index} aria-label={`Palavra-chave ${index+1}`} required disabled={!ataIsArchived||publicationEditing} className="portal-input" value={acervoKeywords.split(',')[index]||''} onChange={event=>{editingSectionRef.current='acervo';const words=Array.from({length:5},(_,i)=>acervoKeywords.split(',')[i]||'');words[index]=event.target.value.replaceAll(',','');setAcervoKeywords(words.join(','));}}/>)}</div>
                    {/* Preview of Tags */}
                    {acervoKeywords.trim() && (
                      <div className="flex flex-wrap justify-center gap-1.5 pt-1">
                        {acervoKeywords.split(',').map(normalizeAcademicKeyword).filter(Boolean).map((kw, i) => (
                          <span key={i} className="text-[11px] font-bold bg-[var(--portal-surface-inner)] text-[var(--portal-brand-header)] border border-[var(--portal-border)] px-2 py-0.5 rounded-md">
                            #{kw}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>


                  {/* Card 4: Monografia Completa */}
                  <div className="portal-repository-file-card bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <label className="text-xs font-extrabold normal-case tracking-wider text-slate-800 flex items-center gap-1.5">
                          <BookOpen className="w-3.5 h-3.5 shrink-0 text-[var(--portal-brand-header)]" />
                          <span>Arquivo do Trabalho Completo / Monografia (PDF)</span>
                          <span className="text-rose-500">*</span>
                        </label>
                        <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${acervoTrabalhoCompleto.trim() ? 'bg-[var(--portal-surface-inner)] text-[var(--portal-brand-header)] border-[var(--portal-border)]' : 'bg-rose-50 text-rose-800 border-rose-200'}`}>
                          {acervoTrabalhoCompleto.trim() ? 'Anexado' : 'Obrigatório'}
                        </span>
                      </div>
                      {!acervoFieldsLocked&&<><button type="button" className="portal-action w-full" onClick={()=>document.getElementById('repository-upload-trabalho-completo')?.click()}><Upload className="h-4 w-4"/>Escolher arquivo</button><input id="repository-upload-trabalho-completo" aria-label="Enviar PDF do trabalho completo" type="file" accept="application/pdf,.pdf" className="hidden" disabled={acervoFieldsLocked} onChange={(e)=>{void handleAcervoPdfUpload('trabalho-completo',e.target.files?.[0]);e.target.value='';}}/></>}
                    </div>

                    <label htmlFor="acervo-public-toggle" className="portal-repository-choice flex items-center gap-2.5 cursor-pointer select-none rounded-lg border border-slate-200 bg-white p-3">
                      <input
                        id="acervo-public-toggle"
                        type="checkbox"
                        checked={acervoIsPublic}
                        onChange={(e) => {editingSectionRef.current='acervo';setAcervoIsPublic(e.target.checked);}}
                        className="w-4 h-4 shrink-0 text-[var(--portal-brand-header)] rounded border-slate-300 focus:ring-emerald-700 cursor-pointer"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-900 block">
                          Tornar este Trabalho de TCC Público no Repositório Digital
                        </span>
                        <span className="text-[10.5px] text-slate-500 block">
                          Permite consulta e visualização por alunos e comunidade acadêmica
                        </span>
                      </div>
                    </label>
                    {renderRepositoryAttachment('trabalho-completo', acervoTrabalhoCompleto)}
                  </div>
                  {/* Card 3: Resumo Expandido */}
                  <div className="portal-repository-file-card bg-white p-3 rounded-xl border border-slate-200/90 shadow-2xs">
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <label className="text-xs font-extrabold normal-case tracking-wider text-slate-800 flex items-center gap-1.5">
                          <Upload className="w-3.5 h-3.5 shrink-0 text-[var(--portal-brand-header)]" />
                          <span>Arquivo do Resumo Expandido</span>
                        </label>
                        <span className={`shrink-0 text-[10px] font-bold px-2 py-0.5 rounded-full border ${acervoResumoExpandido.trim() ? 'bg-[var(--portal-surface-inner)] text-[var(--portal-brand-header)] border-[var(--portal-border)]' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                          {acervoResumoExpandido.trim() ? 'Anexado' : 'Opcional'}
                        </span>
                      </div>
                      {!acervoFieldsLocked&&<><button type="button" className="portal-action w-full" onClick={()=>document.getElementById('repository-upload-resumo-expandido')?.click()}><Upload className="h-4 w-4"/>Escolher arquivo</button><input id="repository-upload-resumo-expandido" aria-label="Enviar PDF do resumo expandido" type="file" accept="application/pdf,.pdf" className="hidden" disabled={acervoFieldsLocked} onChange={(e)=>{void handleAcervoPdfUpload('resumo-expandido',e.target.files?.[0]);e.target.value='';}}/></>}
                    </div>

                    <label htmlFor="acervo-expanded-public-toggle" className={`portal-repository-choice flex items-center gap-2.5 select-none rounded-lg border border-slate-200 bg-white p-3 ${acervoResumoExpandido?'cursor-pointer':'cursor-not-allowed opacity-60'}`}>
                      <input
                        id="acervo-expanded-public-toggle"
                        type="checkbox"
                        checked={acervoExpandedPublic}
                        disabled={!acervoResumoExpandido}
                        onChange={(e) => {editingSectionRef.current='acervo';setAcervoExpandedPublic(e.target.checked);}}
                        className="w-4 h-4 shrink-0 text-[var(--portal-brand-header)] rounded border-slate-300 focus:ring-emerald-700 cursor-pointer"
                      />
                      <div>
                        <span className="text-xs font-bold text-slate-900 block">Tornar este resumo expandido público no Repositório Digital</span>
                        <span className="text-[10.5px] text-slate-500 block">Escolha independente do trabalho completo; exige arquivo anexado.</span>
                      </div>
                    </label>
                    {renderRepositoryAttachment('resumo-expandido', acervoResumoExpandido)}
                  </div>


                </fieldset>
                {!process.legacyRecord&&(acervoIsPublic||acervoExpandedPublic)&&
                  <PublicationDateField full={acervoIsPublic} expanded={acervoExpandedPublic} date={publicationNotBefore}
                    locked={acervoFieldsLocked} published={acervoFieldsLocked&&process.acervo?.publicationState==='PUBLIC'}
                    onChange={date=>{editingSectionRef.current='acervo';setReleaseDate(date);}}/>}
                {pendingTerm&&<details className="portal-publication-date">
                  <summary className="cursor-pointer font-semibold">Aplicar embargo e substituir termo pendente</summary>
                  <label>Primeiro dia de acesso público
                    <input type="date" min={publicationDay()} value={embargoDraft} onChange={e=>setEmbargoDraft(e.target.value)}/>
                  </label>
                  {validPublicationDate(embargoDraft)&&embargoDraft>publicationDay()&&<p>{embargoNotice(embargoDraft)}</p>}
                  <button type="button" className="portal-action" disabled={publicationBusy||!validPublicationDate(embargoDraft)||embargoDraft<=publicationDay()} onClick={()=>void replaceTerm()}>Conferir substituição</button>
                </details>}
                {/* Card 5: Visibilidade & Ação de Salvar */}
                <div className="space-y-3">






                  <div className="flex justify-center py-2 text-center" aria-label="Confirmação da entrega final">
                    {publicationEditing?<><button type="button" className="portal-action mr-2" disabled={publicationBusy||Boolean(acervoUploading)} onClick={()=>{setPublicationEditing(false);editingSectionRef.current=null;void loadData({quiet:true});}}>Cancelar</button><button type="submit" className="portal-action portal-button-primary" disabled={acervoFieldsLocked}><Save className="h-4 w-4"/>{isSubmittingAcervo?'Salvando…':'Salvar alterações'}</button></>:isAcervoSubmitted ? <>
                      {canSubmitAcervo&&process.status!=='CONCLUIDO'&&!documentSignatureCompleted(signatureJobs,process.id,'DECLARACAO')&&<button type="button" disabled={isSubmittingAcervo} className="portal-action" onClick={()=>void handleReopenRepository()}>Editar entrega</button>}
                    </> : <>
                      {canSubmitAcervo ? <button type="submit" disabled={acervoFieldsLocked} className="portal-action portal-button-primary"><Save className="h-4 w-4"/>{isSubmittingAcervo?'Confirmando entrega…':'Confirmar entrega e ir para documentos'}</button> : <p className="text-xs">A confirmação da entrega é feita por um dos autores.</p>}
                    </>}
                  </div>

                </div>
              </form>
              </>
            )}
          </div>
        </div>
      )}

      </div>
      {localFormat.showStateMachine !== false && (
        <EtapaProgressBar currentEtapa={process.etapaAtual} phase={process.displayPhase} termWaived={process.termWaived} historical={process.legacyRecord} />
      )}
      </section>

      {/* ========================================================================= */}
      {/* POPUPS & MODALS: AUDIT LOG, PREVIEWS, DELETE                               */}
      {/* ========================================================================= */}

      {/* Audit Log Modal (Full dialog view via gear) */}
      {govbrDocument&&signatureAccessConfirmed&&!signatureRequiresInstitutionalLogin&&<GovbrSignatureModal process={process} participantEmail={normEmail} documentType={govbrDocument.type as 'ATA'|'TERMO'|'DECLARACAO'} canApprove={isMasterAdmin&&!govbrDownloadOnly} downloadOnly={govbrDownloadOnly} initialJob={frozenGovbrDownloadJob(process.id,govbrDocument.type,signatureDocumentRevision(process,govbrDocument.type),govbrDocument.currentVersion,signatureJobs,normEmail)||signatureJobs.find(job=>job.documentType===govbrDocument.type&&job.provider==='GOV_BR'&&job.sourceDataRevision===signatureDocumentRevision(process,govbrDocument.type)&&job.status!=='CANCELED')} onChange={()=>void loadData({quiet:true})} onClose={()=>setGovbrDocument(null)}/>}
      <PortalModalShell zIndexClass="z-[1000002]" open={downloadPicker} onClose={()=>setDownloadPicker(false)} title="Baixar documentos" icon={Download} maxWidthClass="max-w-lg" bodyClassName="p-4" footer={<div className="flex justify-end gap-2"><button type="button" className="portal-action" onClick={()=>setDownloadPicker(false)}>Fechar</button><button type="button" disabled={isDownloadingDocuments||!selectedDownloads.length} className="portal-action" onClick={()=>void handleDownloadDocuments()}>{isDownloadingDocuments?'Preparando…':'Baixar selecionados'}</button></div>}>
        <div className="space-y-2">
          {downloadOptions.map(option => <label key={option.type} className="flex items-center gap-2 rounded-lg border p-3">
            <input type="checkbox" checked={downloadSelection.includes(option.type)}
              onChange={event => setDownloadSelection(current => event.target.checked ? [...current,option.type] : current.filter(type => type !== option.type))}/>
            <span>{option.title}<small className="block">{option.detail}</small></span>
          </label>)}
        </div>
      </PortalModalShell>
      {showAuditLogModal && !readOnly && (
        <div
          className="portal-modal-backdrop fixed inset-0 z-[1000001] flex items-center justify-center p-4"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setShowAuditLogModal(false); }}
        >
          <div role="dialog" aria-modal="true" aria-labelledby="process-audit-title" className="portal-standard-modal portal-modal-surface max-h-[85vh] w-full max-w-3xl overflow-hidden">
            <header className="portal-modal-header justify-start px-4 py-3">
              <History className="h-5 w-5 shrink-0 text-white" aria-hidden="true" />
              <div className="min-w-0">
                <h2 id="process-audit-title" className="truncate text-sm font-black normal-case text-white">Histórico & Log de Alterações do Processo</h2>
                <p className="mt-0.5 text-[10px] font-mono text-white/80">Protocolo: {process.protocolo} · Horários de Brasília</p>
              </div>
            </header>
            <div className="portal-modal-divider" aria-hidden="true" />
            <div className="flex justify-end gap-2 p-3"><button type="button" className="portal-action" onClick={()=>void apiClient.downloadProcessAuditLogs(processId).then(({blob,fileName})=>{const url=URL.createObjectURL(blob);const anchor=document.createElement('a');anchor.href=url;anchor.download=fileName;anchor.click();window.setTimeout(()=>URL.revokeObjectURL(url),1000);}).catch(error=>portalNotice(error.message))}><Download className="h-4 w-4"/>Baixar histórico em PDF</button><button type="button" className="portal-action" onClick={()=>setShowAuditLogModal(false)}>Fechar</button></div>
            <div className="max-h-[calc(85vh-140px)] overflow-y-auto" style={{ backgroundColor: 'var(--portal-surface-page)' }}>
              <div className="space-y-3 p-3 sm:p-4">
                {!visibleAuditHistory && <p role="status" className="p-4 text-center text-sm">Carregando histórico…</p>}
                {visibleAuditHistory?.failed && <p role="alert" className="p-4 text-center text-sm">Não foi possível carregar o histórico. Feche e abra novamente para tentar.</p>}
                {visibleAuditHistory?.rows?.length === 0 && <p className="rounded-lg border border-slate-200 bg-white p-4 text-center text-sm text-slate-600">Nenhum evento registrado para este processo.</p>}
                {visibleAuditHistory?.rows?.map(log=><article key={log.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-bold text-slate-900">{log.action}</h3><time className="text-xs font-medium text-slate-600">{log.timestamp}</time></div>
                  <p className="mt-1 break-words text-xs text-slate-600">{log.user}{log.role&&<span> · {log.role}</span>}</p>
                  <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50"><summary className="cursor-pointer px-3 py-2 text-xs font-semibold text-[var(--portal-brand-action)]">Ver alterações</summary><div className="space-y-1 border-t border-slate-200 px-3 py-2 text-xs leading-5 text-slate-700">{log.details.split('\n').filter(Boolean).map((line,index)=>{const separator=line.indexOf(': ');return <div key={index} className="break-words">{separator>0?<><strong>{line.slice(0,separator)}:</strong> {line.slice(separator+2)}</>:line}</div>;})}</div></details>
                </article>)}
              </div>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
