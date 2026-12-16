import {NATIVE_WORKFLOW_ACTIVITIES,nativeWorkflowActivity,withNativeWorkflowActivities} from '../utils/nativeWorkflowActivities';
import {WorkflowStageOverview} from './WorkflowStageOverview';
import {WorkflowStageMoveControls} from './WorkflowStageMoveControls';
import {moveWorkflowStageOrder} from '../utils/workflowStageOrder';
import {WorkflowExecutionTriggerControl} from './WorkflowExecutionTriggerControl';
import {WORKFLOW_EXECUTION_EVENTS} from '../utils/workflowExecutionTrigger';
import {WorkflowRecipientEditor} from './WorkflowRecipientEditor';
import {workflowStageRows} from '../utils/workflowStageRows';
import {DynamicStudioForms} from './DynamicStudioForms';
import {useAuth} from '../context/AuthContext';
import {bindReservationContact} from '../utils/reservationContact';
import {configuredReservationContact} from './ReservationEmailSettings';
import {WorkflowRecipientCell} from './WorkflowRecipientCell';
import {ConfigurableRegistration} from './ConfigurableRegistration';
import {studioEmailPreview,studioEditableEmail,studioSampleProcess} from '../utils/studioRuntimePreview';
import {receiptDesign as resolveReceiptDesign} from '../utils/receiptDesign';
import {reservationConfirmationView,reservationPage} from '../utils/reservationConfirmationView';
import {formatDateTimeWithWeekday} from '../utils/formatters';
import {reservationRecipientField} from '../utils/reservationRecipientField';
import {institutionalDocumentLogo} from '../utils/institutionalDocumentLogo';
import {operationalEmailRouting,withOperationalCatalog} from '../utils/studioOperationalCatalog';
import {saveStudioAutomatically,saveStudioImageAutomatically} from '../services/studioAutosave';
import {mergeStudioDraft} from '../utils/studioDraftMerge';
import { signatureWorkflowBinding } from '../utils/signatureWorkflowBindings';
import { orderEmailTemplates } from '../utils/emailTemplateIdentity';
import {processEmailGuidance} from '../utils/processEmailGuidance';
import {consolidateProcessForms} from '../utils/processFormConsolidation';
import { portalConfirm, portalPrompt } from '../services/portalDialogs';
import { retryAfterPortalReauthentication } from '../services/reauthentication';
import { upgradeStudioDraft } from '../utils/studioUpgrade';
import {DefenseWeekSettings} from './DefenseWeekSettings';
import { OperationalDesignerPanel } from './OperationalDesignerPanel';
import {REGISTRATION_QUESTIONS} from '../utils/operationalConfig';
import { registrationQuestions, operationalConfig as resolveOperationalConfig } from '../utils/operationalConfig';
import { evaluateStudioCondition } from '../utils/courseStudioValidator';
import type { OperationalConfig } from '../types/operationalConfig';
import type { StudioVersionRecord } from '../types/courseOperations';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
import {
  Activity,
  AtSign,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  ClipboardList,
  Cloud,
  Eye,
  FileClock,
  FileText,
  FolderSync,
  History,
  Image,
  Link,
  Mail,
  Merge,
  Palette,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Settings2,
  ShieldCheck,
  Sparkles,
  Trash2,
  Variable,
  Workflow,
  WandSparkles
} from 'lucide-react';
import { apiClient } from '../services/apiClient';
import { SettingsWorkspaceHeaderPortal, SettingsWorkspaceSelector } from './SettingsWorkspaceModal';
import {
  DEFAULT_BRAND_KIT,
  DEFAULT_REPLICATION_GUIDE,
  createAuditEntry,
  defaultEmailDesign,
  defaultFormDesign,
  discoverVariables,
  getVariableUsage,
  loadLocalStudio,
  mergeVariableAcrossArtifacts,
  normalizeStudioSettings,
  normalizeVariableKey,
  replaceVariableReferences,
  saveLocalStudio
} from '../services/integrationStudioService';
import type {
  CourseOperationsPolicy,
  DocumentDesignConfig,
  EmailDesignConfig,
  FormDesignConfig,
  IntegrationAuditEntry,
  IntegrationBrandKit,
  IntegrationStudioSettings,
  PortalReplicationGuide
} from '../types/integrationStudio';
import { DEFAULT_COURSE_OPERATIONS_POLICY, normalizePublishedWorkflowTrigger, validateCourseStudio } from '../utils/courseStudioValidator';
import type {
  DocTemplateItem,
  EmailTemplateItem,
  FormQuestionItem,
  FormTemplateItem,
  MatrixColumn,
  MatrixRow,
  WorkflowActionItem,
  WorkflowStageItem
} from '../pages/ConfiguracoesPage';

type StudioTab = 'operation' | 'overview' | 'brand' | 'documents' | 'emails' | 'receipts' | 'forms' | 'workflow' | 'variables' | 'audit';

interface IntegrationStudioPanelProps {
  hasPublishedReceiptModel?: boolean;
  actorEmail: string;
  initialStudio?: IntegrationStudioSettings;
  reservationDepartmentEmail?:string;
  matrixColumns: MatrixColumn[];
  setMatrixColumns: React.Dispatch<React.SetStateAction<MatrixColumn[]>>;
  matrixRows: MatrixRow[];
  setMatrixRows: React.Dispatch<React.SetStateAction<MatrixRow[]>>;
  docTemplates: DocTemplateItem[];
  setDocTemplates: React.Dispatch<React.SetStateAction<DocTemplateItem[]>>;
  emailTemplates: EmailTemplateItem[];
  setEmailTemplates: React.Dispatch<React.SetStateAction<EmailTemplateItem[]>>;
  formTemplates: FormTemplateItem[];
  setFormTemplates: React.Dispatch<React.SetStateAction<FormTemplateItem[]>>;
  workflowStages: WorkflowStageItem[];
  setWorkflowStages: React.Dispatch<React.SetStateAction<WorkflowStageItem[]>>;
  driveModelosFolderUrl: string;
  setDriveModelosFolderUrl: (url: string) => void;
  onConnectDrive: () => void;
  onScanDrive: () => Promise<void>;
  isScanningDrive: boolean;
  notify: (message: string) => void;
  initialTab?: 'operation' | 'documents' | 'emails' | 'receipts' | 'forms' | 'workflow' | 'variables';
  hideTabs?: boolean;
}

const panelClass = 'portal-studio-panel rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface-panel)]';
const inputClass = 'w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] text-slate-900 outline-none focus:border-[var(--portal-brand-action)] focus:ring-2 focus:ring-emerald-100';
const labelClass = 'mb-1 block text-[9px] font-black normal-case tracking-wider text-slate-600';
const actionClass = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[9px] font-black normal-case tracking-wide transition hover:-translate-y-px disabled:cursor-not-allowed disabled:opacity-50';

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function safeHtmlText(value: string): string {
  return (value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

const PREVIEW_VARIABLES: Record<string,string> = {
  AUTORIA_REFERENCIA:'os alunos',ALUNO_1_NOME:'Ana Carolina Souza',ALUNO_2_NOME:'Bruno Martins Lima',TEM_ALUNO_2:'Sim',TEM_COORIENTADOR:'Não',ALUNO_1_TRATAMENTO:'Aluna',ALUNO_2_TRATAMENTO:'Aluno',AUTORIA_ORDEM:'Primeiro autor, depois segundo autor',EXAMINADOR_2_TRATAMENTO:'Professora',EXAMINADOR_2_TITULACAO:'Doutora',EXAMINADOR_3_TRATAMENTO:'Professor',EXAMINADOR_3_TITULACAO:'Mestre',DESTINATARIO_NOME:'Ana Carolina Souza',DESTINATARIO_EMAIL:'ana.souza@example.invalid',ORIENTADOR_TRATAMENTO:'Professora',ORIENTADOR_TITULACAO:'Doutora',ORIENTADOR_NOME_COMPLETO:'Professora Doutora Maria Silva',ORIENTADOR_NOME_ABREVIADO:'Prof.ª Dr.ª Maria Silva',ORIENTADOR_NOME_SIMPLES:'Maria Silva',LINK_PROCESSO:'https://portal-tcc-enfermagem-ufes.vercel.app/?tcc=amostra&secao=geral',ORIENTACOES_ACESSO:'Abra o link do TCC, entre com o e-mail cadastrado e o código recebido por e-mail. Em Meus TCCs, abra Dados do processo para conferir os dados da defesa. A confirmação do local é feita pelo responsável, no link recebido por e-mail.',
  TITULO:'Segurança do paciente e qualidade da assistência de enfermagem', TCC_TITULO:'Segurança do paciente e qualidade da assistência de enfermagem', TITULO_TRABALHO:'Segurança do paciente e qualidade da assistência de enfermagem', CAMPO_02:'Segurança do paciente e qualidade da assistência de enfermagem',
  ALUNOS_NOMES:'Ana Carolina Souza e Bruno Martins Lima', ALUNO_NOME:'Ana Carolina Souza', NOME_ALUNO:'Ana Carolina Souza', CAMPO_01:'Ana Carolina Souza e Bruno Martins Lima',
  ORIENTADOR_NOME:'Professora Doutora Maria Silva', CAMPO_03:'Professora Doutora Maria Silva', DEFESA_DATA_HORA:'15 de outubro de 2026 às 14h', DEFESA_DATA_HORA_EXTENSO:'15 de outubro de 2026 às 14h', CAMPO_04:'15 de outubro de 2026 às 14h',
  DEFESA_LOCAL:'Auditório do CCS — UFES', LOCAL_DEFESA:'Auditório do CCS — UFES', CAMPO_07_LOCAL:'Auditório do CCS — UFES', PROTOCOLO:'TCC - 00001', CAMPO_12:'TCC - 00001',
  ALUNO_1_EMAIL:'ana.souza@exemplo.edu.br',ALUNO_2_EMAIL:'bruno.martins@exemplo.edu.br',
  DEPARTAMENTO_EMAIL:'departamento@exemplo.ufes.br',ORIENTADOR_EMAIL:'maria.silva@exemplo.ufes.br',
  LOCAL_ALTERNATIVO:'Sala de reuniões do CCS',EXAMINADOR_2_NOME:'Prof. João Oliveira',EXAMINADOR_3_NOME:'Profa. Carla Santos',
  RESULTADO:'Aprovado',PARECER:'A banca aprovou o trabalho fictício, com destaque para a qualidade metodológica.',
  BANCA_NOMES:'Profa. Maria Silva, Prof. João Oliveira e Profa. Carla Santos',LINK_PORTAL:'https://portal-tcc-enfermagem-ufes.vercel.app',

};
function applyPreviewVariables(value:string,overrides:Record<string,string>={}):string{
 let out=String(value||'');
 for(const[key,replacement]of Object.entries({...PREVIEW_VARIABLES,...overrides})){
  const escaped=key.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const patterns=[
   new RegExp('\\{\\{\\s*'+escaped+'\\s*\\}\\}','gi'),
   new RegExp('<<\\s*'+escaped+'\\s*>>','gi'),
   new RegExp('\\[\\[\\s*'+escaped+'\\s*\\]\\]','gi'),
   new RegExp('«\\s*'+escaped+'\\s*»','gi'),
   new RegExp('-'+escaped+'-','gi')
  ];
  for(const pattern of patterns) out=out.replace(pattern,replacement);
 }
 return out.replace(/<<\s*([A-Z][A-Z0-9_]+)\s*>>|\{\{\s*([A-Z][A-Z0-9_]+)\s*\}\}|\[\[\s*([A-Z][A-Z0-9_]+)\s*\]\]/gi,(_marker,a,b,c)=>{
   const key=String(a||b||c||'').toUpperCase();
   return overrides[key]||PREVIEW_VARIABLES[key]||('Exemplo de '+key.replaceAll('_',' ').toLowerCase());
 });
}
const PdfCanvasPreview: React.FC<{base64?:string;remoteUrl?:string;label:string}> = ({base64,remoteUrl,label}) => {
 const hostRef=useRef<HTMLDivElement|null>(null); const [error,setError]=useState('');
 useEffect(()=>{ let cancelled=false; const host=hostRef.current; if(!host)return; host.replaceChildren(); setError(''); if(!base64&&!remoteUrl)return;
  void (async()=>{try{ let bytes:Uint8Array; if(base64){const bin=atob(base64);bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);}else{const response=await fetch(String(remoteUrl));if(!response.ok)throw new Error('Falha ao carregar o PDF de prévia.');bytes=new Uint8Array(await response.arrayBuffer());}
   const pdf=await getDocument({data:bytes}).promise;if(cancelled)return;for(let pageNumber=1;pageNumber<=pdf.numPages;pageNumber++){const page=await pdf.getPage(pageNumber);if(cancelled)return;const viewport=page.getViewport({scale:1.2});const canvas=document.createElement('canvas');canvas.width=Math.floor(viewport.width);canvas.height=Math.floor(viewport.height);canvas.className='mx-auto mb-4 h-auto max-w-full bg-white shadow-sm';canvas.setAttribute('aria-label',label+' — página '+pageNumber);host.appendChild(canvas);const context=canvas.getContext('2d');if(!context)throw new Error('Canvas indisponível.');await page.render({canvasContext:context,viewport,canvas}).promise;}
  }catch(err){if(!cancelled)setError(err instanceof Error?err.message:'Não foi possível renderizar a prévia.');}})(); return()=>{cancelled=true;host.replaceChildren();};
 },[base64,remoteUrl,label]);
 return <div className="min-h-[420px]">{error?<div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-800">{error}</div>:null}<div ref={hostRef} className="max-h-[72vh] overflow-auto rounded-xl bg-slate-200 p-4"/></div>;
};

function formatAuditAction(action: string): string {
  const labels: Record<string, string> = {
    STUDIO_SAVED: 'Estúdio salvo', DRIVE_SCAN: 'Drive sincronizado', DRIVE_TEMPLATE_UPDATED: 'Google Docs atualizado',
    VARIABLE_DISCOVERED: 'Variável descoberta', VARIABLE_UPDATED: 'Variável alterada', VARIABLE_MERGED: 'Variável mesclada',
    VARIABLE_DELETED: 'Variável excluída', VARIABLE_PROPAGATED: 'Variável propagada', BRAND_UPDATED: 'Identidade atualizada',
    DOCUMENT_UPDATED: 'Modelo atualizado', EMAIL_UPDATED: 'E-mail atualizado', FORM_UPDATED: 'Formulário atualizado'
  };
  return labels[action] || action;
}

const TemplateVariableControl: React.FC<{
  value: string;
  onChange: (value:string)=>void;
  variables: Array<{id:string;name:string;label?:string}>;
  multiline?: boolean;
  rows?: number;
  className?: string;
  placeholder?: string;
  ariaLabel?: string;
}> = ({ value, onChange, variables, multiline=false, rows=4, className='', placeholder='', ariaLabel }) => {
  const ref=useRef<HTMLInputElement|HTMLTextAreaElement|null>(null);
  const [cursor,setCursor]=useState(value.length);
  const trigger=value.lastIndexOf('<<',Math.max(0,cursor));
  const rawQuery=trigger>=0?value.slice(trigger+2,cursor):'';
  const menuOpen=trigger>=0&&!rawQuery.includes('>>')&&!rawQuery.includes('\n');
  const query=normalizeVariableKey(rawQuery);
  const options=menuOpen
    ? variables.filter(variable=>{
        const key=normalizeVariableKey(variable.name||variable.id);
        const label=normalizeVariableKey(variable.label||'');
        return !query||key.includes(query)||label.includes(query);
      }).filter((variable,index,all)=>all.findIndex(item=>item.id===variable.id)===index).slice(0,10)
    : [];

  const syncCursor=(target:HTMLInputElement|HTMLTextAreaElement)=>{
    setCursor(target.selectionStart??target.value.length);
  };
  const choose=(variable:{id:string;name:string;label?:string})=>{
    if(trigger<0)return;
    const key=normalizeVariableKey(variable.name||variable.id);
    const token=`<<${key}>>`;
    const next=value.slice(0,trigger)+token+value.slice(cursor);
    const nextCursor=trigger+token.length;
    onChange(next);
    setCursor(nextCursor);
    window.requestAnimationFrame(()=>{
      const el=ref.current;
      if(!el)return;
      el.focus();
      el.setSelectionRange(nextCursor,nextCursor);
    });
  };

  const shared={
    value,
    placeholder,
    'aria-label':ariaLabel,
    onChange:(event:React.ChangeEvent<HTMLInputElement|HTMLTextAreaElement>)=>{onChange(event.target.value);syncCursor(event.target);},
    onClick:(event:React.MouseEvent<HTMLInputElement|HTMLTextAreaElement>)=>syncCursor(event.currentTarget),
    onKeyUp:(event:React.KeyboardEvent<HTMLInputElement|HTMLTextAreaElement>)=>syncCursor(event.currentTarget),
    className,
  };
  return <div className="relative">
    {multiline
      ? <textarea ref={node=>{ref.current=node;}} rows={rows} {...shared}/>
      : <input ref={node=>{ref.current=node;}} {...shared}/>}
    {menuOpen&&options.length>0&&<div className="absolute left-0 top-full z-30 mt-1 max-h-56 w-full min-w-[280px] overflow-auto rounded-lg border border-slate-300 bg-white p-1 shadow-xl" role="listbox" aria-label="Variáveis disponíveis">
      {options.map(variable=><button key={variable.id} type="button" onMouseDown={event=>event.preventDefault()} onClick={()=>choose(variable)} className="flex w-full items-center justify-between gap-3 rounded-md px-2.5 py-2 text-left hover:bg-slate-100">
        <span className="truncate text-[10px] font-bold text-slate-800">{variable.label||variable.name}</span>
        <code className="shrink-0 text-[9px] text-[var(--portal-brand-action)]">{`<<${normalizeVariableKey(variable.name||variable.id)}>>`}</code>
      </button>)}
    </div>}
  </div>;
};

const FormQuestionEditor: React.FC<{
  question: FormQuestionItem;
  index: number;
  variables: Array<{ id: string; name: string; label?: string }>;
  previousQuestions: FormQuestionItem[];
  coreField?:boolean;
  onChange: (updates: Partial<FormQuestionItem>) => void;
  onDelete: () => void;
}> = ({ question, index, variables, previousQuestions, onChange, onDelete, coreField=false }) => {
  const condition = question.visibleWhen || { fieldKey: '', operator: 'EQUALS' as const, value: '' };
  const validation = question.validation || {};
  return <article className="rounded-xl border border-slate-200 bg-white p-3" aria-label={`Campo ${index + 1}: ${question.label}`}>
    <div className="grid gap-2 sm:grid-cols-[1fr_.8fr_.7fr_auto]">
      <input disabled={coreField&&/_MATRICULA$|_SIAPE$/.test(question.fieldKey)} aria-label="Rótulo do campo" value={question.label} onChange={(event) => onChange({ label: event.target.value })} className={inputClass} placeholder="Pergunta" />
      <select aria-label="Variável vinculada" disabled={coreField} value={question.fieldKey} onChange={event=>onChange({fieldKey:event.target.value,isReuseOfFieldKey:Boolean(event.target.value)})} className={inputClass}>
        <option value="">Selecione a variável…</option>
        {variables.filter((variable,index,all)=>all.findIndex(item=>item.id===variable.id)===index).map(variable=><option key={variable.id} value={normalizeVariableKey(/^CAMPO_/i.test(variable.id)?variable.id:(variable.name||variable.id))}>{variable.label||variable.name}</option>)}
      </select>
      <select disabled={coreField} aria-label="Tipo do campo" value={question.fieldType} onChange={(event) => onChange({ fieldType: event.target.value as FormQuestionItem['fieldType'] })} className={inputClass}>{['text', 'textarea', 'date', 'datetime-local', 'email', 'number', 'select', 'radio', 'checkbox', 'file'].map((type) => <option key={type}>{type}</option>)}</select>
      <button type="button" disabled={coreField} onClick={onDelete} aria-label={`Excluir campo ${question.label}`} className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button>
    </div>
    <div className="mt-2 grid gap-2 sm:grid-cols-2">
      <input disabled={coreField&&(/_NOME$/.test(question.fieldKey)||['ALUNO_1_EMAIL','DEFESA_LOCAL_PERSONALIZADO'].includes(question.fieldKey))} value={question.helpText || ''} onChange={(event) => onChange({ helpText: event.target.value })} className={inputClass} placeholder="Texto de ajuda opcional" />
      <input value={question.placeholder || ''} onChange={(event) => onChange({ placeholder: event.target.value })} className={inputClass} placeholder="Exemplo/placeholder" />
    </div>
    <div className="mt-2 flex flex-wrap gap-3 text-[10px] font-bold text-slate-600">
      <label className="flex items-center gap-2"><input disabled={coreField} type="checkbox" checked={question.required} onChange={(event) => onChange({ required: event.target.checked })} />Campo obrigatório</label>
      <label className="flex items-center gap-2"><input disabled={coreField} type="checkbox" checked={Boolean(question.visibleWhen?.fieldKey)} onChange={(event) => onChange({ visibleWhen: event.target.checked ? { fieldKey: previousQuestions[0]?.fieldKey || '', operator: 'EQUALS', value: '' } : undefined })} />Exibição condicional</label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={question.availableToTemplates !== false} onChange={(event) => onChange({ availableToTemplates: event.target.checked })} />Disponível para e-mails e documentos</label>
    </div>
    {(question.fieldType === 'select' || question.fieldType === 'radio') && <div className="mt-2"><label className={labelClass}>Opções (uma por linha)</label><textarea disabled={coreField} rows={3} value={(question.options || []).join('\n')} onChange={(event) => onChange({ options: event.target.value.split('\n').map((value) => value.trim()).filter(Boolean) })} className={inputClass}/></div>}
    {!coreField&&question.visibleWhen?.fieldKey !== undefined && <div className="mt-2 grid gap-2 rounded-lg border border-slate-300 bg-slate-50 p-2 sm:grid-cols-3"><select value={condition.fieldKey} onChange={(event) => onChange({ visibleWhen: { ...condition, fieldKey: event.target.value } })} className={inputClass}><option value="">Campo anterior…</option>{previousQuestions.filter((item) => item.fieldKey).map((item) => <option key={item.id} value={item.fieldKey}>{item.label}</option>)}</select><select value={condition.operator} onChange={(event) => onChange({ visibleWhen: { ...condition, operator: event.target.value as typeof condition.operator } })} className={inputClass}><option value="EQUALS">É igual a</option><option value="NOT_EQUALS">É diferente de</option><option value="CONTAINS">Contém</option><option value="NOT_EMPTY">Foi preenchido</option><option value="IS_TRUE">Está marcado</option></select>{!['NOT_EMPTY', 'IS_TRUE'].includes(condition.operator) && <input value={condition.value || ''} onChange={(event) => onChange({ visibleWhen: { ...condition, value: event.target.value } })} className={inputClass} placeholder="Valor esperado"/>}</div>}
    <label className="mt-2 block text-xs">Seção do cadastro<input value={question.section || ''} onChange={event=>onChange({section:event.target.value})} className={inputClass}/></label>
    {coreField?<p className="mt-2 text-xs text-slate-600">Campo do cadastro: vínculo, tipo, obrigatoriedade, opções e condições seguem as regras do processo. Consulte a prévia para conferir o resultado.</p>:<details className="mt-2 rounded-lg border border-slate-200 bg-white p-2"><summary className="cursor-pointer text-[10px] font-black normal-case text-slate-600">Validação avançada</summary><div className="mt-2 grid gap-2 sm:grid-cols-3"><input type="number" min={0} value={validation.minLength ?? ''} onChange={(event) => onChange({ validation: { ...validation, minLength: event.target.value === '' ? undefined : Number(event.target.value) } })} className={inputClass} placeholder="Mín. caracteres"/><input type="number" min={0} value={validation.maxLength ?? ''} onChange={(event) => onChange({ validation: { ...validation, maxLength: event.target.value === '' ? undefined : Number(event.target.value) } })} className={inputClass} placeholder="Máx. caracteres"/><input value={validation.pattern || ''} onChange={(event) => onChange({ validation: { ...validation, pattern: event.target.value } })} className={inputClass} placeholder="Expressão regular"/><input value={validation.errorMessage || ''} onChange={(event) => onChange({ validation: { ...validation, errorMessage: event.target.value } })} className={`${inputClass} sm:col-span-3`} placeholder="Mensagem de erro personalizada"/></div></details>}
  </article>;
};

export const IntegrationStudioPanel: React.FC<IntegrationStudioPanelProps> = (props) => {
  const {settings:contactSettings}=useAuth();
  const sharedReservationEmail=configuredReservationContact(contactSettings);
  const {
    actorEmail, initialStudio, matrixColumns, setMatrixColumns, matrixRows, setMatrixRows,
    docTemplates, setDocTemplates, emailTemplates, setEmailTemplates, formTemplates, setFormTemplates,
    workflowStages, setWorkflowStages, driveModelosFolderUrl, setDriveModelosFolderUrl,
    onConnectDrive, onScanDrive, isScanningDrive, notify, initialTab, hideTabs = false
  } = props;

  const localStudio = useMemo(() => loadLocalStudio(), []);
  const initialMeta = withNativeWorkflowActivities(withOperationalCatalog(consolidateProcessForms(normalizeStudioSettings(initialStudio || localStudio))));
  const [activeTab, setActiveTab] = useState<StudioTab>(initialTab || 'documents');
  const [brandKit, setBrandKit] = useState<IntegrationBrandKit>(initialMeta.brandKit || DEFAULT_BRAND_KIT);
  const [documentDesigns, setDocumentDesigns] = useState<Record<string, DocumentDesignConfig>>(initialMeta.documentDesigns || {});
  const [emailDesigns, setEmailDesigns] = useState<Record<string, EmailDesignConfig>>(initialMeta.emailDesigns || {});
  const [processFieldSchemas,setProcessFieldSchemas]=useState(initialMeta.processFieldSchemas||{});
  const [receiptConfig,setReceiptConfig]=useState(initialMeta.receiptDesign||{});
  const [receiptOutcome,setReceiptOutcome]=useState<'CONFIRMED'|'UNAVAILABLE'>('CONFIRMED');
  const [receiptPreview,setReceiptPreview]=useState<{contentBase64?:string;downloadUrl?:string}|null>(null);
  const [receiptError,setReceiptError]=useState('');
  const [receiptBusy,setReceiptBusy]=useState(false);
  const [formDesigns, setFormDesigns] = useState<Record<string, FormDesignConfig>>(initialMeta.formDesigns || {});
  const [operationalConfig, setOperationalConfig] = useState<OperationalConfig>(resolveOperationalConfig(initialMeta));
  const [operationsPolicy, setOperationsPolicy] = useState<CourseOperationsPolicy>(initialMeta.operationsPolicy || DEFAULT_COURSE_OPERATIONS_POLICY);
  const [replicationGuide, setReplicationGuide] = useState<PortalReplicationGuide>(initialMeta.replicationGuide || DEFAULT_REPLICATION_GUIDE);
  const [auditTrail, setAuditTrail] = useState<IntegrationAuditEntry[]>(initialMeta.auditTrail || []);
  const [revision, setRevision] = useState(initialMeta.revision || 0);
  const [lastDriveSyncAt, setLastDriveSyncAt] = useState(initialMeta.lastDriveSyncAt || '');
  const [lastDriveSyncStatus, setLastDriveSyncStatus] = useState<IntegrationStudioSettings['lastDriveSyncStatus']>(initialMeta.lastDriveSyncStatus || 'never');
  const [selectedDocId, setSelectedDocId] = useState(docTemplates[0]?.id || '');
  const orderedEmailTemplates = useMemo(() => orderEmailTemplates(emailTemplates), [emailTemplates]);
  const [selectedEmailId, setSelectedEmailId] = useState(orderedEmailTemplates[0]?.id || '');
  const [previewMode, setPreviewMode] = useState<'email'|'form'|null>(null);
  const [sendingEmailTest, setSendingEmailTest] = useState(false);
  const [emailTestResult, setEmailTestResult] = useState<{id:string; message:string} | null>(null);
  const [documentPreviewOpen, setDocumentPreviewOpen] = useState(false);
  useEffect(()=>{
    if(!previewMode&&!documentPreviewOpen)return;
    const closePreview=(event:KeyboardEvent)=>{
      if(event.key!=='Escape')return;
      event.stopImmediatePropagation();
      setPreviewMode(null);setDocumentPreviewOpen(false);
    };
    window.addEventListener('keydown',closePreview,true);
    return()=>window.removeEventListener('keydown',closePreview,true);
  },[previewMode,documentPreviewOpen]);
  const [selectedFormId, setSelectedFormId] = useState(formTemplates[0]?.id || '');
  const [selectedVariableId, setSelectedVariableId] = useState(matrixColumns[0]?.id || '');
  const [selectedFormQuestionId, setSelectedFormQuestionId] = useState(formTemplates[0]?.questions?.[0]?.id || '');
  const [editingFormPart, setEditingFormPart] = useState<'title'|'description'|'stage'|'submit'|'confirmation'|null>(null);
  const [editingFormQuestionLabelId, setEditingFormQuestionLabelId] = useState('');
  const [showFormFieldComposer, setShowFormFieldComposer] = useState(false);
  const [newFormFieldVariableId, setNewFormFieldVariableId] = useState('');
  const [newFormVariableName, setNewFormVariableName] = useState('');
  const [selectedWorkflowStageId, setSelectedWorkflowStageId] = useState(workflowStages[0]?.id || '');
  const [documentPreview, setDocumentPreview] = useState<{docId:string;base64?:string;remoteUrl?:string;analysis?:unknown}|null>(null);
  const [documentPreviewLoading, setDocumentPreviewLoading] = useState(false);
  const [documentPreviewError, setDocumentPreviewError] = useState('');
  const documentPreviewRequestRef = useRef(0);
  const [variableDraft, setVariableDraft] = useState<MatrixColumn | null>(matrixColumns[0] || null);
  const [mergeSourceId, setMergeSourceId] = useState('');
  const [mergeTargetId, setMergeTargetId] = useState('');
  const [newVariableKey, setNewVariableKey] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [hasSavedDraft,setHasSavedDraft]=useState(initialMeta.publication?.status==='DRAFT');
  const [publishedVersions,setPublishedVersions]=useState<Array<Pick<StudioVersionRecord,'revision'|'createdAt'|'createdBy'>&{active:boolean}>|null>(null);
  const [versionPreview, setVersionPreview] = useState<Awaited<ReturnType<typeof apiClient.compareStudioVersion>> | null>(null);
  const [loadingVersionPreview, setLoadingVersionPreview] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState(initialMeta.savedAt || '');
  const [draftSavedAt, setDraftSavedAt] = useState('');
  const [isDirty, setIsDirty] = useState(false);
  const currentStudioSnapshotRef=useRef<IntegrationStudioSettings|null>(null);
  const serverStudioRef=useRef(normalizeStudioSettings(initialStudio));
  const [imageMergeBlocked,setImageMergeBlocked]=useState(false);
  const appliedSnapshotRef = useRef<string>('');
  const hasHydratedRef = useRef(false);
  const remoteAutosaveInFlightRef = useRef(false);
  const mountedRef=useRef(true);
  useEffect(()=>{mountedRef.current=true;return()=>{mountedRef.current=false;};},[]);
  const [autosaveError, setAutosaveError] = useState('');
  const [autosaveRetry, setAutosaveRetry] = useState(0);
  const currentDraftFingerprintRef = useRef('');

  useEffect(() => { if (initialTab) setActiveTab(initialTab); }, [initialTab]);

  const selectedDoc = docTemplates.find((item) => item.id === selectedDocId) || docTemplates[0];
  useEffect(()=>{documentPreviewRequestRef.current+=1;setDocumentPreview(null);setDocumentPreviewError('');setDocumentPreviewLoading(false);},[selectedDocId]);
  const visibleEmailTemplates=emailTemplates.filter(item=>item.id!=='email-resposta-departamento');
  const selectedEmail = visibleEmailTemplates.find((item) => item.id === selectedEmailId) || visibleEmailTemplates[0];
  const selectedForm = useMemo(()=>{
    const form=formTemplates.find(item=>item.id===selectedFormId)||formTemplates[0];
    if(form?.id!=='form-reserva-aluno')return form;
    // The editor and its mirror must expose the same required fields as registration.
    return {...form,questions:registrationQuestions({formTemplates:[form] as unknown as IntegrationStudioSettings['formTemplates'],operationalConfig}).map(question=>({...question,expectedAnswer:question.helpText||''})) as FormQuestionItem[]};
  },[formTemplates,selectedFormId,operationalConfig]);
  useEffect(() => {
    if (!selectedForm) return;
    if (!selectedForm.questions.some((question) => question.id === selectedFormQuestionId)) {
      setSelectedFormQuestionId(selectedForm.questions[0]?.id || '');
    }
  }, [selectedForm?.id, selectedForm?.questions, selectedFormQuestionId]);
  useEffect(() => {
    setEditingFormPart(null);
    setEditingFormQuestionLabelId('');
    setShowFormFieldComposer(false);
    setNewFormFieldVariableId('');
    setNewFormVariableName('');
  }, [selectedForm?.id]);
  const selectedVariable = matrixColumns.find((item) => item.id === selectedVariableId) || matrixColumns[0];
  const selectedEmailDesign = selectedEmail
    ? { ...defaultEmailDesign(selectedEmail.id, brandKit), ...(emailDesigns[selectedEmail.id] || {}) }
    : defaultEmailDesign('', brandKit);
  const selectedFormDesign = selectedForm
    ? { ...defaultFormDesign(selectedForm.id, brandKit), ...(formDesigns[selectedForm.id] || {}) }
    : defaultFormDesign('', brandKit);
  const templateVariables = useMemo(() => {
    const allowedKeys=new Set<string>();
    formTemplates.forEach(form=>form.questions.forEach(question=>{
      if(question.availableToTemplates===false)return;
      const key=normalizeVariableKey(question.fieldKey);
      if(key)allowedKeys.add(key);
    }));
    return matrixColumns.filter(column=>allowedKeys.has(normalizeVariableKey(column.id))||allowedKeys.has(normalizeVariableKey(column.name))||(column.aliases||[]).some(alias=>allowedKeys.has(normalizeVariableKey(alias))));
  },[formTemplates,matrixColumns]);
  const validationReport = useMemo(() => validateCourseStudio(bindReservationContact({
    schemaVersion: 3,
    brandKit,
    matrixColumns: matrixColumns as unknown as Array<Record<string, unknown>>,
    docTemplates: docTemplates as unknown as Array<Record<string, unknown>>,
    emailTemplates: emailTemplates as unknown as Array<Record<string, unknown>>,
    formTemplates: formTemplates as unknown as Array<Record<string, unknown>>,
    workflowStages: workflowStages as unknown as Array<Record<string, unknown>>,
    operationalConfig,
    operationsPolicy,
    replicationGuide
  },sharedReservationEmail,contactSettings?.emailConfig?.roomReservationEmailCentralized===true)), [brandKit, matrixColumns, docTemplates, emailTemplates, formTemplates, workflowStages, operationsPolicy, operationalConfig, replicationGuide,sharedReservationEmail,contactSettings?.emailConfig?.roomReservationEmailCentralized]);

  const recordAudit = (entry: IntegrationAuditEntry) => {
    setAuditTrail((previous) => [entry, ...previous].slice(0, 500));
    setIsDirty(true);
  };

  useEffect(() => {
    setVariableDraft(selectedVariable ? { ...selectedVariable, aliases: [...(selectedVariable.aliases || [])], format: { ...(selectedVariable.format || {}) } } : null);
  }, [selectedVariableId, selectedVariable?.id]);

  const applyStudioSource=(incoming:Partial<IntegrationStudioSettings>)=>{
    const source=withNativeWorkflowActivities(withOperationalCatalog(incoming));
    if (source.brandKit) setBrandKit(source.brandKit);
    if (source.documentDesigns) setDocumentDesigns(source.documentDesigns);
    if (source.emailDesigns) setEmailDesigns(source.emailDesigns);
    setReceiptConfig(source.receiptDesign||{});
    if (source.formDesigns) setFormDesigns(source.formDesigns);
    setProcessFieldSchemas(source.processFieldSchemas||{});
    setOperationalConfig(resolveOperationalConfig(source));
    if (source.operationsPolicy) setOperationsPolicy(source.operationsPolicy);
    if (source.replicationGuide) setReplicationGuide(source.replicationGuide);
    if (source.auditTrail) setAuditTrail(source.auditTrail);
    if (source.matrixColumns?.length) {
      const seen = new Set<string>();
      const deduped: MatrixColumn[] = [];
      for (const col of (source.matrixColumns as unknown as MatrixColumn[])) {
        const idKey = String(col.id || col.name || '').trim().toLowerCase();
        if (idKey && !seen.has(idKey)) {
          seen.add(idKey);
          deduped.push(col);
        }
      }
      if (deduped.length) setMatrixColumns(deduped);
    }
    if (source.matrixRows?.length) setMatrixRows(source.matrixRows as unknown as MatrixRow[]);
    if (source.docTemplates?.length) setDocTemplates((source.docTemplates as unknown as DocTemplateItem[]).map((doc) => ({ ...doc, templateContentText: '' })));
    if (source.emailTemplates?.length) setEmailTemplates(source.emailTemplates.map(email=>email.id==='email-reserva'?{...email,recipient:reservationRecipientField(email.recipient,props.reservationDepartmentEmail)}:email) as unknown as EmailTemplateItem[]);
    if (source.formTemplates?.length) setFormTemplates(source.formTemplates as unknown as FormTemplateItem[]);
    if (source.workflowStages?.length) {
      const eventFallback=['TCC_CREATED','LOCATION_CONFIRMED','INVITATION_SENT','EVALUATION_SUBMITTED','REPOSITORY_SUBMITTED','SIGNATURE_REQUESTED','SIGNATURE_COMPLETED','PROCESS_COMPLETED'];
      setWorkflowStages((source.workflowStages as unknown as WorkflowStageItem[]).map((stage,index)=>({
        ...stage,
        stageNumber:index+1,
        triggerEvent:normalizePublishedWorkflowTrigger(stage.triggerEvent,eventFallback[index]||'TCC_CREATED')
      })));
    }
    if (source.driveModelosFolderUrl) setDriveModelosFolderUrl(source.driveModelosFolderUrl);
    setRevision(source.revision || 0);
    setLastSavedAt(source.savedAt || '');
    setHasSavedDraft(source.publication?.status==='DRAFT');
    setLastDriveSyncAt(source.lastDriveSyncAt || '');
    setLastDriveSyncStatus(source.lastDriveSyncStatus || 'never');
    setIsDirty(false);
  };

  useEffect(() => {
    const remote = normalizeStudioSettings(initialStudio);
    const local = normalizeStudioSettings(!hasHydratedRef.current ? localStudio : loadLocalStudio());
    const remoteTime = Date.parse(String(remote.savedAt || '')) || 0;
    const localTime = Date.parse(String(local.savedAt || '')) || 0;
    const preferred = localTime > remoteTime ? local : (initialStudio || localStudio);
    const source = upgradeStudioDraft(normalizeStudioSettings(preferred));
    const sourceKey = `${source.savedAt || ''}:${source.revision || 0}`;
    if (!source.savedAt || sourceKey === appliedSnapshotRef.current) return;
    appliedSnapshotRef.current = sourceKey;
    hasHydratedRef.current = true;
    serverStudioRef.current=remote;
    applyStudioSource(source);
  }, [initialStudio]);

  useEffect(() => {
    if (!hasHydratedRef.current) hasHydratedRef.current = true;
  }, []);

  const buildSnapshot = (nextAudit = auditTrail): IntegrationStudioSettings => bindReservationContact({
    schemaVersion: 3,
    revision: revision + 1,
    savedAt: new Date().toISOString(),
    savedBy: actorEmail,
    driveModelosFolderUrl,
    brandKit,
    documentDesigns,
    emailDesigns,
    formDesigns,
    receiptDesign:receiptConfig,
    processFieldSchemas,
    matrixColumns: matrixColumns as unknown as Array<Record<string, unknown>>,
    matrixRows: matrixRows as unknown as Array<Record<string, unknown>>,
    docTemplates: docTemplates.map((doc) => ({ ...doc, templateContentText: '' })) as unknown as Array<Record<string, unknown>>,
    emailTemplates: emailTemplates as unknown as Array<Record<string, unknown>>,
    formTemplates: formTemplates as unknown as Array<Record<string, unknown>>,
    workflowStages: workflowStages as unknown as Array<Record<string, unknown>>,
    operationalConfig,
    operationsPolicy,
    replicationGuide,
    publication: {
      status: validationReport.ready ? 'PUBLISHED' : 'DRAFT',
      publishedRevision: validationReport.ready ? revision + 1 : undefined,
      publishedAt: validationReport.ready ? new Date().toISOString() : undefined,
      validationScore: validationReport.score
    },
    auditTrail: nextAudit,
    lastDriveSyncAt: lastDriveSyncAt || undefined,
    lastDriveSyncStatus
  },sharedReservationEmail,contactSettings?.emailConfig?.roomReservationEmailCentralized===true);

  currentStudioSnapshotRef.current=buildSnapshot();

  const draftFingerprint = useMemo(() => JSON.stringify({ receiptConfig, brandKit, documentDesigns, emailDesigns, formDesigns, matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates, workflowStages, operationalConfig, operationsPolicy, replicationGuide, driveModelosFolderUrl }), [receiptConfig, brandKit, documentDesigns, emailDesigns, formDesigns, matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates, workflowStages, operationalConfig, operationsPolicy, replicationGuide, driveModelosFolderUrl]);
  currentDraftFingerprintRef.current=draftFingerprint;
  const flushDraftRef = useRef<() => void>(()=>{});
  flushDraftRef.current = () => { if(!hasHydratedRef.current||!isDirty)return; const draft=buildSnapshot(); draft.revision=revision; draft.savedAt=new Date().toISOString(); draft.publication={status:'DRAFT',publishedRevision:initialMeta.publication?.publishedRevision,publishedAt:initialMeta.publication?.publishedAt,validationScore:validationReport.score}; saveLocalStudio(draft); if(hideTabs&&!imageMergeBlocked){void saveStudioAutomatically(serverStudioRef.current,draft).then(saved=>saveLocalStudio(mergeStudioDraft(draft,currentStudioSnapshotRef.current||draft,saved))).catch(error=>console.error('Salvamento ao fechar o editor falhou',error));} };
  useEffect(()=>()=>flushDraftRef.current(),[]);

  useEffect(() => {
    if (!hasHydratedRef.current || !isDirty || isSaving) return;
    const timer = window.setTimeout(() => {
      const draft = buildSnapshot();
      draft.revision = revision;
      draft.savedAt = new Date().toISOString();
      draft.publication = { status: 'DRAFT', publishedRevision: initialMeta.publication?.publishedRevision, publishedAt: initialMeta.publication?.publishedAt, validationScore: validationReport.score };
      saveLocalStudio(draft);
      setDraftSavedAt(draft.savedAt);
    }, 650);
    return () => window.clearTimeout(timer);
  }, [draftFingerprint, isDirty, isSaving, revision, validationReport.score]);

  useEffect(() => {
    if (!hideTabs || !hasHydratedRef.current || !isDirty || isSaving || imageMergeBlocked) return;
    const fingerprint=draftFingerprint;
    const timer=window.setTimeout(() => {
      if(remoteAutosaveInFlightRef.current)return;
      remoteAutosaveInFlightRef.current=true;
      const snapshot=buildSnapshot();
      void saveStudioAutomatically(serverStudioRef.current,snapshot).then(saved => {
        const next=mergeStudioDraft(snapshot,currentStudioSnapshotRef.current||snapshot,saved);
        saveLocalStudio(next);serverStudioRef.current=saved;
        if(!mountedRef.current)return;
        applyStudioSource(next);
        setLastSavedAt(saved.savedAt);setHasSavedDraft(saved.publication?.status==='DRAFT');setDraftSavedAt('');setAutosaveError('');
        setIsDirty(currentDraftFingerprintRef.current!==fingerprint);
        if(currentDraftFingerprintRef.current!==fingerprint)setAutosaveRetry(value=>value+1);
        appliedSnapshotRef.current=`${saved.savedAt}:${saved.revision}`;
      }).catch(error=>{
        console.error('Autosave do estúdio falhou',error);
        setAutosaveError(error instanceof Error ? error.message : 'Não foi possível salvar no servidor. O rascunho continua neste navegador.');
      }).finally(()=>{
        remoteAutosaveInFlightRef.current=false;
      });
    }, 900);
    return () => window.clearTimeout(timer);
  }, [hideTabs,draftFingerprint,isDirty,isSaving,revision,validationReport.ready,autosaveRetry,imageMergeBlocked]);

  const persistSnapshot = async (withAudit = false) => {
    if (isSaving) return;
    if(imageMergeBlocked){notify('Seu rascunho foi preservado. Resolva o conflito indicado antes de publicar outras alterações.');return;}
    if (!validationReport.ready) {
      if(!hideTabs)setActiveTab('overview');
      notify(`Publicação bloqueada: corrija ${validationReport.errors} erro(s) na configuração operacional do portal.`);
      return;
    }
    const nextAudit = withAudit
      ? [createAuditEntry('STUDIO_SAVED', 'studio', 'integration-studio', 'Configuração integrada salva e publicada no servidor.', actorEmail), ...auditTrail].slice(0, 500)
      : auditTrail;
    const snapshot = buildSnapshot(nextAudit);
    const expectedRevision=Number(serverStudioRef.current.revision||0);
    snapshot.revision=expectedRevision+1;
    setIsSaving(true);
    try {
      const scopeWarning = {
        forms: 'Os formulários atualizados passarão a aparecer no Portal. Confira as perguntas e os campos obrigatórios.',
        emails: 'Os modelos atualizados passarão a valer nos próximos envios do Portal. Confira o assunto, o conteúdo e os destinatários definidos em Fluxos.',
        workflow: 'As alterações de etapas, gatilhos e destinatários passarão a orientar os próximos eventos do Portal.',
      }[activeTab as 'forms' | 'emails' | 'workflow'] || 'As alterações passarão a valer no Portal.';
      const warning = `${scopeWarning} A publicação aplica todas as alterações do rascunho de Configurações.`;
      if (!(await portalConfirm(warning, {title:'Publicar configurações?', confirmLabel:'Publicar versão'}))) return;
      const settings=await retryAfterPortalReauthentication(()=>apiClient.updateSettings({ integrationStudio: snapshot,studioExpectedRevision:expectedRevision,studioSaveMode:'publish' }));
      const published=settings.integrationStudio!;
      saveLocalStudio(published);
      serverStudioRef.current=published;
      setAuditTrail(nextAudit);
      setRevision(published.revision);
      setLastSavedAt(published.savedAt);
      setHasSavedDraft(false);
      setDraftSavedAt('');
      appliedSnapshotRef.current = `${published.savedAt}:${published.revision}`;
      setIsDirty(false);
      if (publishedVersions!==null) await loadPublishedVersions();
      if (withAudit) notify('Estúdio integrado salvo e publicado para todo o portal.');
    } catch (error: any) {
      console.error(error);
      notify(`Não foi possível publicar o estúdio: ${error.message || error}`);
    } finally {
      setIsSaving(false);
    }
  };

  async function loadPublishedVersions() {
    setVersionPreview(null);
    try { setPublishedVersions(await apiClient.getStudioVersions()); }
    catch { notify('Não foi possível consultar as configurações publicadas.'); }
  }

  async function previewPublishedVersion(version: number) {
    setLoadingVersionPreview(true);
    try { setVersionPreview(await apiClient.compareStudioVersion(version)); }
    catch { notify('Não foi possível abrir a prévia desta revisão.'); }
    finally { setLoadingVersionPreview(false); }
  }

  async function restorePublishedVersion(version: number) {
    if(isDirty||isSaving)return;
    const expectedRevision=Number(serverStudioRef.current.revision||0);
    setIsSaving(true);
    try {
      const reason=await portalPrompt(`Restaurar a revisão ${version} publica uma nova versão e passa a valer para os próximos eventos do Portal. O rascunho salvo será preservado. Informe o motivo para continuar.`,'',{title:'Restaurar configuração',confirmLabel:'Restaurar'});
      if(reason===null)return;
      const result=await retryAfterPortalReauthentication(()=>apiClient.restoreStudioVersion(version,expectedRevision,reason));
      const source=result.draft||result.studio;
      serverStudioRef.current=source;
      appliedSnapshotRef.current=`${source.savedAt}:${source.revision}`;
      saveLocalStudio(source);
      applyStudioSource(source);
      await loadPublishedVersions();
      notify(`Configuração restaurada como revisão ${result.studio.revision}.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Não foi possível restaurar a configuração.');
    } finally { setIsSaving(false); }
  }

  const updateBrand = <K extends keyof IntegrationBrandKit>(key: K, value: IntegrationBrandKit[K]) => {
    setBrandKit((previous) => ({ ...previous, [key]: value }));
    setIsDirty(true);
  };

  const handleImageFile = async (file: File | undefined, field: keyof Pick<IntegrationBrandKit, 'universityLogoUrl' | 'courseLogoUrl' | 'emailBannerUrl'>) => {
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      notify('A imagem deve ter até 2 MB para não sobrecarregar as configurações.');
      return;
    }
    updateBrand(field, await fileToDataUrl(file));
  };

  const imageSaveInFlightRef=useRef(false);
  const [imageSavedAt,setImageSavedAt]=useState('');
  const uploadTemplateImage = async (file:File|undefined,kind:'email'|'form',field:'logoUrl'|'heroImageUrl') => {
    if(!file)return;
    if(imageSaveInFlightRef.current){notify('Uma imagem já está sendo salva. Aguarde a conclusão.');return;}
    const templateId=kind==='email'?selectedEmail?.id:selectedForm?.id;
    if(!templateId)return;
    imageSaveInFlightRef.current=true;
    setIsSaving(true);
    let preparedImage='';
    try{
      while(remoteAutosaveInFlightRef.current)await new Promise(resolve=>window.setTimeout(resolve,50));
      if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw new Error('Use uma imagem PNG, JPEG ou WebP.');
      if(file.size>10*1024*1024)throw new Error('A imagem deve ter até 10 MB.');
      const bitmap=await createImageBitmap(file);
      let value:string;
      try{
        const scale=Math.min(1,(field==='logoUrl'?512:1600)/Math.max(bitmap.width,bitmap.height));
        const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));
        const context=canvas.getContext('2d');if(!context)throw new Error('Não foi possível preparar a imagem.');
        context.drawImage(bitmap,0,0,canvas.width,canvas.height);value=canvas.toDataURL(field==='logoUrl'?'image/png':'image/webp',0.85);
      }finally{bitmap.close();}
      preparedImage=value;
      // Keep the prepared image and target while confirming access; retry only once.
      const collection=kind==='email'?'emailDesigns':'formDesigns';
      const base=serverStudioRef.current;
      const imageInput={kind,templateId,field,value,expectedRevision:Number(base.revision||0),expectedImageValue:(base[collection]?.[templateId] as any)?.[field]||''};
      const saved=await saveStudioImageAutomatically(base,imageInput);
      const local=structuredClone(currentStudioSnapshotRef.current||buildSnapshot());
      (local[collection] as any)[templateId]={...(local[collection] as any)[templateId],[field]:saved.imageUrl};
      const baseline=structuredClone(base);
      (baseline[collection] as any)[templateId]={...(baseline[collection] as any)[templateId],[field]:saved.imageUrl};
      try{
        const merged=mergeStudioDraft(baseline,local,saved.studio);
        applyStudioSource(merged);serverStudioRef.current=saved.studio;saveLocalStudio(merged);
        setIsDirty(true);setImageMergeBlocked(false);
      }catch(error){setImageMergeBlocked(true);saveLocalStudio(local);throw error;}
      setRevision(saved.revision);setLastSavedAt(saved.savedAt);setImageSavedAt(saved.savedAt);setAutosaveError('');
      notify('Imagem salva no rascunho. Publique a configuração para aplicar a alteração.');
    }catch(error){
      if(preparedImage){
        const draft=structuredClone(currentStudioSnapshotRef.current||buildSnapshot());const collection=kind==='email'?'emailDesigns':'formDesigns';
        (draft[collection] as any)[templateId]={...(draft[collection] as any)[templateId],templateId,[field]:preparedImage};
        saveLocalStudio(draft);
        if(kind==='email')setEmailDesigns(draft.emailDesigns);else setFormDesigns(draft.formDesigns);
        setImageMergeBlocked(true);setIsDirty(true);
        setAutosaveError(`${error instanceof Error?error.message:'Não foi possível salvar a imagem.'} A imagem foi preservada no rascunho deste navegador. Reabra o editor e selecione a imagem para tentar novamente.`);
      }
      notify(error instanceof Error?error.message:'Não foi possível salvar a imagem.');
    }
    finally{imageSaveInFlightRef.current=false;setIsSaving(false);}
  };


  const updateSelectedDoc = (updates: Partial<DocTemplateItem>) => {
    if (!selectedDoc) return;
    setDocTemplates((previous) => previous.map((item) => item.id === selectedDoc.id ? { ...item, ...updates, lastUpdated: formatDateTimeWithWeekday(new Date().toISOString()) } : item));
    setIsDirty(true);
  };

  const registerDocUpdate = () => {
    if (!selectedDoc) return;
    recordAudit(createAuditEntry('DOCUMENT_UPDATED', 'document', selectedDoc.id, `Modelo "${selectedDoc.label}" atualizado no estúdio.`, actorEmail));
    notify('Modelo atualizado e colocado na fila de persistência.');
  };

  const generateFaithfulDocumentPreview = async () => {
    if(!selectedDoc)return; const raw=String(selectedDoc.type||selectedDoc.id||'').toUpperCase(); const type=(['CONVITE','ATA','TERMO','DECLARACAO'] as const).find(item=>raw.includes(item));
    if(!type){setDocumentPreviewError('Associe este modelo a um tipo oficial antes de gerar a prévia.');return;}
    const requestId=++documentPreviewRequestRef.current; const requestedDocId=selectedDoc.id; setDocumentPreviewLoading(true);setDocumentPreviewError('');
    try{const response=await apiClient.previewDocumentModel(type,buildSnapshot());if(requestId!==documentPreviewRequestRef.current||requestedDocId!==selectedDocId)return;setDocumentPreview({docId:requestedDocId,base64:response.contentBase64,remoteUrl:response.downloadUrl,analysis:response.analysis});setDocumentPreviewOpen(true);}
    catch(error:any){if(requestId===documentPreviewRequestRef.current)setDocumentPreviewError(error?.message||'Não foi possível gerar a prévia fiel.');}
    finally{if(requestId===documentPreviewRequestRef.current)setDocumentPreviewLoading(false);}
  };

  const updateSelectedEmail = (updates: Partial<EmailTemplateItem>) => {
    if (!selectedEmail) return;
    setEmailTemplates((previous) => previous.map((item) => {
      if(item.id!==selectedEmail.id)return item;
      // O editor direto é a fonte de verdade: descarta HTML antigo para evitar envios desatualizados.
      if(Object.prototype.hasOwnProperty.call(updates,'body') && updates.body!==item.body && item.htmlBody?.trim())return {...item,subject:String(effectiveEmail?.subject||item.subject),body:String(effectiveEmail?.body||item.body),...updates,operationalCatalogEditable:true,htmlBody:''};
      return {...item,subject:String(effectiveEmail?.subject||item.subject),body:String(effectiveEmail?.body||item.body),...updates,operationalCatalogEditable:true};
    }));
    setIsDirty(true);
  };

  const updateSelectedEmailDesign = (updates: Partial<EmailDesignConfig>) => {
    if (!selectedEmail) return;
    setEmailDesigns((previous) => ({ ...previous, [selectedEmail.id]: { ...selectedEmailDesign, ...updates, templateId: selectedEmail.id } }));
    setIsDirty(true);
  };

  const registerEmailUpdate = () => {
    if (!selectedEmail) return;
    recordAudit(createAuditEntry('EMAIL_UPDATED', 'email', selectedEmail.id, `E-mail "${selectedEmail.name}" atualizado.`, actorEmail));
    notify('Modelo de e-mail atualizado e propagado.');
  };

  const createEmailTemplate = async () => {
    if (!(await portalConfirm('Você vai adicionar um modelo de e-mail ao rascunho. Preencha o assunto e o conteúdo. Em Fluxos, vincule o modelo à etapa e defina quando e para quem ele será enviado.', {title:'Adicionar novo e-mail?', confirmLabel:'Adicionar ao rascunho'}))) return;
    const id=`email-${Date.now()}`;
    const next: EmailTemplateItem={id,name:'Novo e-mail',triggerStage:'',subject:'',body:'',recipient:'',cc:'',bcc:'',attachments:[],attachmentModes:{}};
    setEmailTemplates(previous=>[...previous,next]);setSelectedEmailId(id);setActiveTab('emails');setIsDirty(true);
  };
  const deleteSelectedEmail = async () => {
    if(!selectedEmail||emailTemplates.length<=1)return;
    if(!(await portalConfirm(`Excluir o modelo de e-mail "${selectedEmail.name}"?`)))return;
    const next=emailTemplates.filter(item=>item.id!==selectedEmail.id);setEmailTemplates(next);setSelectedEmailId(next[0]?.id||'');setIsDirty(true);
  };

  const updateSelectedForm = (updates: Partial<FormTemplateItem>) => {
    if (!selectedForm) return;
    setFormTemplates((previous) => previous.map((item) => item.id === selectedForm.id ? { ...item, ...updates } : item));
    setIsDirty(true);
  };

  const updateSelectedFormDesign = (updates: Partial<FormDesignConfig>) => {
    if (!selectedForm) return;
    setFormDesigns((previous) => ({ ...previous, [selectedForm.id]: { ...selectedFormDesign, ...updates, templateId: selectedForm.id } }));
    setIsDirty(true);
  };
  const createFormTemplate = async () => {
    if (!(await portalConfirm('Você vai adicionar um novo formulário ao rascunho. Dê um nome ao formulário, configure as perguntas e confira a prévia antes de publicar.', {title:'Adicionar novo formulário?', confirmLabel:'Adicionar ao rascunho'}))) return;
    const id=`form-${Date.now()}`;
    const next: FormTemplateItem={id,title:'Novo formulário',stage:'',targetRole:'Aluno',description:'',questions:[],isActive:true};
    setFormTemplates(previous=>[...previous,next]);setSelectedFormId(id);setActiveTab('forms');setIsDirty(true);
  };
  const deleteSelectedForm = async () => {
    if(!selectedForm||formTemplates.length<=1)return;
    if(!(await portalConfirm(`Excluir o formulário "${selectedForm.title}"?`)))return;
    const next=formTemplates.filter(item=>item.id!==selectedForm.id);setFormTemplates(next);setSelectedFormId(next[0]?.id||'');setIsDirty(true);
  };
  const moveSelectedFormQuestion = (index:number,direction:-1|1) => {
    if(!selectedForm)return;const target=index+direction;if(target<0||target>=selectedForm.questions.length)return;
    const questions=[...selectedForm.questions];[questions[index],questions[target]]=[questions[target],questions[index]];updateSelectedForm({questions});
  };

  const variableSimilarityScore = (candidate:string, column:MatrixColumn):number => {
    const candidateKey=normalizeVariableKey(candidate);
    const columnKey=normalizeVariableKey(column.name||column.id);
    if(!candidateKey||!columnKey)return 0;
    if(candidateKey===columnKey)return 1;
    if(candidateKey.includes(columnKey)||columnKey.includes(candidateKey))return .86;
    const a=new Set(candidateKey.split('_').filter(Boolean));
    const b=new Set(columnKey.split('_').filter(Boolean));
    const shared=[...a].filter(token=>b.has(token)).length;
    const union=new Set([...a,...b]).size;
    return union?shared/union:0;
  };

  const createFormVariable = async () => {
    const candidate=normalizeVariableKey(newFormVariableName);
    if(!candidate){notify('Informe o nome da nova variável.');return;}
    const exact=matrixColumns.find(column=>normalizeVariableKey(column.name||column.id)===candidate);
    if(exact){setNewFormFieldVariableId(exact.id);setNewFormVariableName('');notify('Essa variável já existe e foi selecionada.');return;}
    const similar=matrixColumns
      .map(column=>({column,score:variableSimilarityScore(candidate,column)}))
      .filter(item=>item.score>=.48)
      .sort((a,b)=>b.score-a.score)
      .slice(0,4);
    if(similar.length){
      const names=similar.map(item=>item.column.label||item.column.name).join(', ');
      const confirmed=await portalConfirm(`Já existem variáveis semelhantes: ${names}. Deseja criar “${candidate}” mesmo assim?`);
      if(!confirmed)return;
    }
    const id=`var_${candidate.toLowerCase()}_${Date.now().toString(36)}`;
    const label=candidate.toLowerCase().split('_').map(part=>part.charAt(0).toUpperCase()+part.slice(1)).join(' ');
    const next:MatrixColumn={id,name:candidate,label,dataType:'text',aliases:[],format:{bold:false,italic:false,color:brandKit.primaryColor}};
    setMatrixColumns(previous=>[...previous,next]);
    setNewFormFieldVariableId(id);
    setNewFormVariableName('');
    setIsDirty(true);
    notify(`Variável ${label} criada e selecionada.`);
  };

  const addFormQuestionFromVariable = () => {
    if(!selectedForm)return;
    const variable=matrixColumns.find(column=>column.id===newFormFieldVariableId);
    if(!variable){notify('Selecione uma variável antes de adicionar o campo.');return;}
    const fieldKey=normalizeVariableKey(/^CAMPO_/i.test(variable.id)?variable.id:(variable.name||variable.id));
    const existing=selectedForm.questions.find(question=>normalizeVariableKey(question.fieldKey)===fieldKey);
    if(existing){
      setSelectedFormQuestionId(existing.id);
      setEditingFormQuestionLabelId('');
      setShowFormFieldComposer(false);
      notify('Essa variável já está vinculada a um campo deste formulário.');
      return;
    }
    const question:FormQuestionItem={
      id:`question-${Date.now()}`,
      fieldKey,
      label:variable.label||variable.name||fieldKey,
      fieldType:variable.dataType==='date'?'date':variable.dataType==='email'?'email':variable.dataType==='number'?'number':'text',
      expectedAnswer:'',
      required:false,
      validation:{},
      isReuseOfFieldKey:true,
      availableToTemplates:true
    };
    updateSelectedForm({questions:[...selectedForm.questions,question]});
    setSelectedFormQuestionId(question.id);
    setEditingFormQuestionLabelId(question.id);
    setShowFormFieldComposer(false);
    setNewFormFieldVariableId('');
  };

  const handleDriveScan = async () => {
    try {
      await onScanDrive();
      const timestamp = new Date().toISOString();
      setLastDriveSyncAt(timestamp);
      setLastDriveSyncStatus('success');
      recordAudit(createAuditEntry('DRIVE_SCAN', 'drive', 'modelos-folder', 'Pasta de modelos varrida e variáveis atualizadas.', actorEmail));
    } catch (error) {
      setLastDriveSyncStatus('error');
      throw error;
    }
  };

  const handleDiscoverVariables = () => {
    const artifacts = { matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates };
    const keys = discoverVariables(artifacts);
    const existing = new Set<string>();
    matrixColumns.forEach((column) => [column.id, column.name, column.label, ...(column.aliases || [])].filter(Boolean).forEach((value) => {
      existing.add(normalizeVariableKey(String(value)));
      existing.add(String(value).trim().toLowerCase());
    }));
    const additions: MatrixColumn[] = [];
    const addedKeys = new Set<string>();

    keys.forEach((key) => {
      const normKey = normalizeVariableKey(key);
      const varId = `var_${normKey.toLowerCase()}`;
      if (!existing.has(normKey) && !existing.has(varId) && !addedKeys.has(normKey) && !addedKeys.has(varId)) {
        addedKeys.add(normKey);
        addedKeys.add(varId);
        additions.push({
          id: varId,
          name: key,
          label: key.toLowerCase().split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' '),
          dataType: 'text' as const,
          aliases: [],
          format: { bold: false, italic: false, color: brandKit.primaryColor }
        });
      }
    });

    if (additions.length) setMatrixColumns((previous) => [...previous, ...additions]);
    additions.forEach((column) => recordAudit(createAuditEntry('VARIABLE_DISCOVERED', 'variable', column.id, `Variável ${column.name} descoberta automaticamente.`, actorEmail)));
    setIsDirty(true);
    notify(additions.length ? `${additions.length} nova(s) variável(is) consolidada(s) na matriz.` : 'Varredura concluída: nenhuma variável nova ou duplicada.');
  };

  // New routines immediately feed the variable matrix; the explicit scan button
  // remains available for a full reconciliation with the Google Drive folder.
  useEffect(() => {
    if (!hasHydratedRef.current || !isDirty) return;
    const keys = discoverVariables({ matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates });
    const existing = new Set<string>();
    matrixColumns.forEach((column) => [column.id, column.name, column.label, ...(column.aliases || [])].filter(Boolean).forEach((value) => {
      existing.add(normalizeVariableKey(String(value)));
      existing.add(String(value).trim().toLowerCase());
    }));
    const additions: MatrixColumn[] = [];
    const addedKeys = new Set<string>();

    keys.forEach((key) => {
      const normKey = normalizeVariableKey(key);
      const varId = `var_${normKey.toLowerCase()}`;
      if (!existing.has(normKey) && !existing.has(varId) && !addedKeys.has(normKey) && !addedKeys.has(varId)) {
        addedKeys.add(normKey);
        addedKeys.add(varId);
        additions.push({
          id: varId,
          name: key,
          label: key.toLowerCase().split('_').map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join(' '),
          dataType: 'text', aliases: [], format: { color: brandKit.primaryColor }
        });
      }
    });

    if (!additions.length) return;
    setMatrixColumns((previous) => [...previous, ...additions]);
    setAuditTrail((previous) => [
      ...additions.map((column) => createAuditEntry('VARIABLE_DISCOVERED', 'variable', column.id, `Variável ${column.name} descoberta automaticamente na rotina editada.`, actorEmail)),
      ...previous
    ].slice(0, 500));
    setIsDirty(true);
  }, [isDirty, matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates]);

  const handleCreateVariable = () => {
    const key = normalizeVariableKey(newVariableKey);
    if (!key) return;
    const exists = matrixColumns.some((column) => [column.id, column.name, ...(column.aliases || [])].some((value) => normalizeVariableKey(String(value)) === key));
    if (exists) {
      notify('Essa variável ou um de seus aliases já existe.');
      return;
    }
    const column: MatrixColumn = { id: `var_${key.toLowerCase()}`, name: key, label: key, dataType: 'text', aliases: [], format: { color: brandKit.primaryColor } };
    setMatrixColumns((previous) => [...previous, column]);
    setSelectedVariableId(column.id);
    setNewVariableKey('');
    recordAudit(createAuditEntry('VARIABLE_DISCOVERED', 'variable', column.id, `Variável ${key} criada manualmente.`, actorEmail));
  };

  const updateVariableAndPropagate = (updates: Partial<MatrixColumn>) => {
    if (!selectedVariable) return;
    const before = selectedVariable;
    const nextName = updates.name ? normalizeVariableKey(updates.name) : selectedVariable.name;
    const duplicate = matrixColumns.some((column) => column.id !== selectedVariable.id && [column.id, column.name, ...(column.aliases || [])].some((value) => normalizeVariableKey(String(value)) === normalizeVariableKey(nextName)));
    if (duplicate) {
      notify('Já existe uma variável ou alias com essa chave. Use a operação de mescla.');
      return;
    }
    const oldKeys = [selectedVariable.id, selectedVariable.name, ...(selectedVariable.aliases || [])];
    if (nextName !== selectedVariable.name) {
      setDocTemplates((previous) => previous.map((doc) => ({
        ...doc,
        templateContentText: replaceVariableReferences(doc.templateContentText, oldKeys, nextName),
        variables: (doc.variables || []).map((value) => oldKeys.map(normalizeVariableKey).includes(normalizeVariableKey(value)) ? `<<${nextName}>>` : value)
      })));
      setEmailTemplates((previous) => previous.map((email) => ({
        ...email,
        recipient: replaceVariableReferences(email.recipient, oldKeys, nextName),
        subject: replaceVariableReferences(email.subject, oldKeys, nextName),
        body: replaceVariableReferences(email.body, oldKeys, nextName),
        htmlBody: replaceVariableReferences(email.htmlBody, oldKeys, nextName)
      })));
      setFormTemplates((previous) => previous.map((form) => ({
        ...form,
        questions: form.questions.map((question) => oldKeys.map(normalizeVariableKey).includes(normalizeVariableKey(question.fieldKey)) ? { ...question, fieldKey: nextName } : question)
      })));
    }
    const after = {
      ...selectedVariable,
      ...updates,
      name: nextName,
      aliases: Array.from(new Set([...(selectedVariable.aliases || []), ...(nextName !== selectedVariable.name ? [selectedVariable.name] : [])]))
    };
    setMatrixColumns((previous) => previous.map((column) => column.id === selectedVariable.id ? after : column));
    setVariableDraft(after);
    recordAudit(createAuditEntry('VARIABLE_UPDATED', 'variable', selectedVariable.id, `Variável ${selectedVariable.name} atualizada e propagada.`, actorEmail, { before, after }));
  };

  const buildVariableMergeImpact = (sourceVariable: MatrixColumn, targetVariable: MatrixColumn) => {
    const artifacts = { matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates };
    const sourceUsage = getVariableUsage([sourceVariable.id, sourceVariable.name, ...(sourceVariable.aliases || [])], artifacts);
    const targetUsage = getVariableUsage([targetVariable.id, targetVariable.name, ...(targetVariable.aliases || [])], artifacts);
    const affectedArtifacts = Array.from(new Set([...sourceUsage.documents, ...sourceUsage.emails, ...sourceUsage.forms]));
    const sourceFormat = sourceVariable.format || {};
    const targetFormat = targetVariable.format || {};
    const formatChanges = JSON.stringify(sourceFormat) !== JSON.stringify(targetFormat);
    return { sourceUsage, targetUsage, affectedArtifacts, formatChanges, sourceFormat, targetFormat };
  };

  const variableMergeImpact = useMemo(() => {
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) return null;
    const sourceVariable = matrixColumns.find((column) => column.id === mergeSourceId);
    const targetVariable = matrixColumns.find((column) => column.id === mergeTargetId);
    return sourceVariable && targetVariable ? buildVariableMergeImpact(sourceVariable, targetVariable) : null;
  }, [mergeSourceId, mergeTargetId, matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates]);

  const handleMergeVariables = async () => {
    if (!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId) return;
    const sourceVariable = matrixColumns.find((column) => column.id === mergeSourceId);
    const targetVariable = matrixColumns.find((column) => column.id === mergeTargetId);
    if (!sourceVariable || !targetVariable) return;
    const impact = buildVariableMergeImpact(sourceVariable, targetVariable);
    const details = [
      `${impact.sourceUsage.documents.length} documento(s)`,
      `${impact.sourceUsage.emails.length} e-mail(s)`,
      `${impact.sourceUsage.forms.length} formulário(s)`,
      `${impact.affectedArtifacts.length} artefato(s) único(s)`
    ].join(' · ');
    const formattingNote = impact.formatChanges
      ? ' A formatação das duas variáveis difere; após a mescla prevalece a formatação da variável principal.'
      : '';
    if (!(await portalConfirm(`Mesclar “${sourceVariable.label || sourceVariable.name}” em “${targetVariable.label || targetVariable.name}”? Impacto: ${details}.${formattingNote} A chave antiga será mantida como alias e as referências serão reescritas.`))) return;
    const merged = mergeVariableAcrossArtifacts({ matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates }, sourceVariable.id, targetVariable.id);
    setMatrixColumns(merged.matrixColumns);
    setMatrixRows(merged.matrixRows);
    setDocTemplates(merged.docTemplates);
    setEmailTemplates(merged.emailTemplates);
    setFormTemplates(merged.formTemplates);
    setSelectedVariableId(targetVariable.id);
    setMergeSourceId('');
    setMergeTargetId('');
    recordAudit(createAuditEntry('VARIABLE_MERGED', 'variable', targetVariable.id, `${sourceVariable.name} foi mesclada em ${targetVariable.name} após conferência explícita do impacto; todas as referências foram reescritas.`, actorEmail, {
      before: sourceVariable, after: { target: targetVariable, impact }, affectedArtifacts: merged.affectedArtifacts
    }));
    notify(`Mescla concluída em ${merged.affectedArtifacts.length} artefato(s).`);
  };

  const deleteSelectedVariable = async () => {
    if (!selectedVariable) return;
    const usage = getVariableUsage([selectedVariable.id, selectedVariable.name, ...(selectedVariable.aliases || [])], { matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates });
    const affected = [...usage.documents, ...usage.emails, ...usage.forms];
    if (affected.length) {
      notify(`Exclusão bloqueada: a variável ainda é usada em ${affected.length} artefato(s). Mescle-a com uma variável substituta primeiro.`);
      return;
    }
    if (!(await portalConfirm(`Arquivar a variável "${selectedVariable.name}"? Ela não possui vínculos ativos.`))) return;
    setMatrixColumns((previous) => previous.filter((column) => column.id !== selectedVariable.id));
    setMatrixRows((previous) => previous.map((row) => {
      const fields = { ...row.fields };
      delete fields[selectedVariable.id];
      return { ...row, fields };
    }));
    recordAudit(createAuditEntry('VARIABLE_DELETED', 'variable', selectedVariable.id, `Variável ${selectedVariable.name} excluída da matriz.`, actorEmail, { before: selectedVariable, affectedArtifacts: affected }));
    setSelectedVariableId(matrixColumns.find((column) => column.id !== selectedVariable.id)?.id || '');
  };

  const workflowEvents = WORKFLOW_EXECUTION_EVENTS;
  const addWorkflowStage = async () => {
    if (!(await portalConfirm('A nova etapa será adicionada ao rascunho. Escolha o gatilho, adicione as atividades e confira seus destinatários antes de publicar.', {title:'Adicionar nova etapa?', confirmLabel:'Adicionar ao rascunho'}))) return;
    const stageNumber=workflowStages.length+1;
    const id=`stage-${Date.now()}`;
    setWorkflowStages(previous=>[...previous,{id,stageNumber,title:`Nova etapa ${stageNumber}`,triggerEvent:'TCC_CREATED',description:'Descreva a condição e o resultado esperado desta etapa.',actions:[]}]);
    setSelectedWorkflowStageId(id);
    setIsDirty(true);
  };
  const updateWorkflowStage = (id:string,patch:Partial<WorkflowStageItem>) => {setWorkflowStages(previous=>previous.map(stage=>stage.id===id?{...stage,...patch}:stage));setIsDirty(true);};
  const moveWorkflowStage = (index:number,direction:-1|1) => {setWorkflowStages(previous=>moveWorkflowStageOrder(previous,index,direction));setIsDirty(true);};
  const removeWorkflowStage = (id:string) => {
    if(workflowStages.find(stage=>stage.id===id)?.actions.some(action=>Boolean(nativeWorkflowActivity(action)))){notify('Esta etapa contém uma atividade nativa do processo. Preserve o cadastro, a resposta e as etapas de conferência.');return;}
    if(workflowStages.length<=1){notify('O fluxo precisa manter ao menos uma etapa.');return;}
    setWorkflowStages(previous=>previous.filter(stage=>stage.id!==id).map((stage,index)=>({...stage,stageNumber:index+1})));
    setIsDirty(true);
  };
  const addWorkflowAction = (stageId:string,value:string) => {
    const [type,refId]=value.split(':',2) as ['doc'|'email'|'form'|'action'|'interaction',string];
    if(!type)return;
    const native=type==='interaction'?NATIVE_WORKFLOW_ACTIVITIES.find(item=>item.id===refId):undefined;
    if(native&&workflowStages.find(stage=>stage.id===stageId)?.triggerEvent!==native.event){notify('Selecione a etapa correspondente à atividade do processo.');return;}
    const binding=type==='doc'?signatureWorkflowBinding(docTemplates.find(item=>item.id===refId)):undefined;
    if(binding&&workflowStages.find(stage=>stage.id===stageId)?.triggerEvent!==binding.event){notify('Selecione a etapa responsável por este documento antes de adicionar a assinatura.');return;}
    const source=type==='doc'?docTemplates.find(item=>item.id===refId):type==='email'?emailTemplates.find(item=>item.id===refId):type==='form'?formTemplates.find(item=>item.id===refId):undefined;
    const title=type==='doc'?(source as DocTemplateItem | undefined)?.label:type==='email'?(source as EmailTemplateItem | undefined)?.name:type==='form'?(source as FormTemplateItem | undefined)?.title:'Ação interna do sistema';
    setWorkflowStages(previous=>previous.map(stage=>{
      if(stage.id!==stageId)return stage;
      const alreadyExists=type==='action'
        ? stage.actions.some(action=>action.type==='action'&&!action.refId)
        : stage.actions.some(action=>action.type===type&&action.refId===refId);
      if(alreadyExists)return {...stage,hiddenCatalogItems:(stage.hiddenCatalogItems||[]).filter(item=>item!==`${type}:${refId}`)};
      return {...stage,hiddenCatalogItems:(stage.hiddenCatalogItems||[]).filter(item=>item!==`${type}:${refId}`),actions:[...stage.actions,{id:`action-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,type,refId:type==='action'?undefined:refId,title:native?.title||title||'Nova ação',recipientOrDetail:''}]};
    }));
    setIsDirty(true);
  };
  const updateWorkflowAction = (stageId:string,actionId:string,patch:Partial<WorkflowActionItem>) => {setWorkflowStages(previous=>previous.map(stage=>stage.id===stageId?{...stage,actions:stage.actions.map(action=>action.id===actionId?{...action,...patch}:action)}:stage));setIsDirty(true);};


  const deleteWorkflowRow = (stageId:string,value:string,actionId?:string) => {
    const [type,refId]=value.split(':',2);
    setWorkflowStages(previous=>previous.map(stage=>stage.id===stageId?{...stage,hiddenCatalogItems:[...new Set([...(stage.hiddenCatalogItems||[]),value])],actions:stage.actions.filter(action=>action.id!==actionId&&!(action.type===type&&action.refId===refId))}:stage));
    setIsDirty(true);
  };

  const moveWorkflowAction = (stageId:string, actionIndex:number, direction:-1|1) => {
    setWorkflowStages(previous=>previous.map(stage=>{
      if(stage.id!==stageId)return stage;
      const target=actionIndex+direction;
      if(target<0||target>=stage.actions.length)return stage;
      const actions=[...stage.actions];
      [actions[actionIndex],actions[target]]=[actions[target],actions[actionIndex]];
      return {...stage,actions};
    }));
    setIsDirty(true);
  };

  const selectedEmailRoute=operationalEmailRouting(selectedEmail?.id);
  const selectedEmailEvent=selectedEmailRoute?.event||workflowStages.find(stage=>stage.actions?.some(action=>action.refId===selectedEmail?.id))?.triggerEvent||'';
  const selectedEmailGuidance=processEmailGuidance({id:'amostra',protocolo:'TCC - 00001',etapaAtual:'CADASTRO'},PREVIEW_VARIABLES.LINK_PROCESSO,selectedEmailEvent,selectedEmail?.id);
  const previewStudio=useMemo(()=>({brandKit,emailDesigns,formDesigns,docTemplates,emailTemplates,formTemplates,operationalConfig,operationsPolicy,receiptDesign:receiptConfig} as unknown as Partial<IntegrationStudioSettings>),[brandKit,emailDesigns,formDesigns,docTemplates,emailTemplates,formTemplates,operationalConfig,operationsPolicy,receiptConfig]);
  const effectiveEmail=selectedEmail?studioEditableEmail(previewStudio,selectedEmail.id):undefined;
  const emailPreviewHtml=selectedEmail?studioEmailPreview(previewStudio,selectedEmail.id).html:'';
  async function sendSelectedEmailTest() {
    if (!selectedEmail || sendingEmailTest || isDirty || isSaving || autosaveError) return;
    const id = selectedEmail.id;
    const revision = serverStudioRef.current.revision || 0;
    setSendingEmailTest(true);
    setEmailTestResult(null);
    try {
      await retryAfterPortalReauthentication(() => apiClient.sendStudioEmailTest(id, revision));
      setEmailTestResult({id,message:'O Gmail aceitou a mensagem de teste para o e-mail da sua sessão.'});
    } catch (error) {
      setEmailTestResult({id,message:error instanceof Error ? error.message : 'Não foi possível enviar a mensagem de teste.'});
    } finally {
      setSendingEmailTest(false);
    }
  }

  const nativeReservationView=reservationConfirmationView({process:studioSampleProcess(),studio:previewStudio,action:'#',preview:true});
  const nativeReservationHtml=reservationPage(nativeReservationView.title,nativeReservationView.content,true);
  const generateReceiptPreview=async(usePublishedModel=false)=>{
    setReceiptBusy(true);setReceiptError('');setReceiptPreview(null);
    try{const result=await apiClient.previewReceipt(receiptOutcome,receiptConfig,usePublishedModel);setReceiptPreview(result);}
    catch(error){setReceiptError(error instanceof Error?error.message:'Não foi possível gerar a prévia.');}
    finally{setReceiptBusy(false);}
  };

  const tabs: Array<{ id: StudioTab; label: string; icon: React.ElementType }> = [
    { id: 'documents', label: 'Documentos', icon: FileText },
    { id: 'emails', label: 'E-mails', icon: Mail },
    { id: 'forms', label: 'Formulários', icon: ClipboardList },
    { id: 'receipts', label: 'Comprovantes', icon: FileText },
    { id: 'workflow', label: 'Fluxo', icon: Workflow },
    { id: 'variables', label: 'Variáveis', icon: Variable }
  ];

  const variableUsage = selectedVariable
    ? getVariableUsage([selectedVariable.id, selectedVariable.name, ...(selectedVariable.aliases || [])], { matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates })
    : { documents: [], emails: [], forms: [] };

  const similarVariableSuggestions = useMemo(() => {
    const canonical = (value:string) => normalizeVariableKey(value).split('_').filter(Boolean);
    const pairs:Array<{source:MatrixColumn;target:MatrixColumn;score:number;reason:string}> = [];
    for(let i=0;i<matrixColumns.length;i++)for(let j=i+1;j<matrixColumns.length;j++){
      const a=matrixColumns[i],b=matrixColumns[j],aTokens=canonical(a.name),bTokens=canonical(b.name);
      const shared=aTokens.filter(token=>bTokens.includes(token));
      const union=new Set([...aTokens,...bTokens]);
      const tokenScore=union.size?shared.length/union.size:0;
      const aKey=normalizeVariableKey(a.name),bKey=normalizeVariableKey(b.name);
      const prefixScore=aKey.startsWith(bKey)||bKey.startsWith(aKey)?0.82:0;
      const aliasScore=[...(a.aliases||[]),a.name].some(alias=>[...(b.aliases||[]),b.name].map(normalizeVariableKey).includes(normalizeVariableKey(alias)))?1:0;
      const score=Math.max(tokenScore,prefixScore,aliasScore);
      if(score>=0.5)pairs.push({source:a,target:b,score,reason:aliasScore===1?'Alias/chave equivalente':prefixScore?'Chaves com prefixo equivalente':`Vocabulário compartilhado: ${shared.join(', ')}`});
    }
    return pairs.sort((a,b)=>b.score-a.score).slice(0,8);
  }, [matrixColumns]);

  const selectedWorkflowStage = workflowStages.find(stage => stage.id === selectedWorkflowStageId) || workflowStages[0];
  const selectedWorkflowStageIndex = selectedWorkflowStage ? workflowStages.findIndex(stage => stage.id === selectedWorkflowStage.id) : -1;
  const workflowCatalog = [
    ...NATIVE_WORKFLOW_ACTIVITIES.map(item=>({value:`interaction:${item.id}`,type:'interaction' as const,label:item.title,detail:item.typeLabel})),
    ...docTemplates.map(item => ({ value:`doc:${item.id}`, type:'doc' as const, label:item.label, detail:signatureWorkflowBinding(item)?'Documento · ASTEN / Gov.br':'Documento' })),
    ...orderedEmailTemplates.map(item => ({ value:`email:${item.id}`, type:'email' as const, label:item.name, detail:'E-mail' })),
    ...formTemplates.map(item => ({ value:`form:${item.id}`, type:'form' as const, label:item.title, detail:'Formulário' })),
  ].filter((item,index,all)=>all.findIndex(other=>other.value===item.value)===index);
  const workflowCatalogAction = (stage: WorkflowStageItem, value:string) => {
    if(value.startsWith('existing:'))return stage.actions.find(action=>action.id===value.slice('existing:'.length));
    const [type,refId]=value.split(':',2);
    return stage.actions.find(action => type==='action'
      ? action.type==='action'&&!action.refId
      : action.type===type&&action.refId===refId);
  };
  const selectedWorkflowRows = selectedWorkflowStage ? workflowStageRows<WorkflowActionItem>(selectedWorkflowStage.actions,workflowCatalog) : [];
  const openWorkflowItem=(kind:'documents'|'emails'|'forms',id:string)=>{if(kind==='documents')setSelectedDocId(id);if(kind==='emails')setSelectedEmailId(id);if(kind==='forms')setSelectedFormId(id);setActiveTab(kind);};
  return (
    <div className={`portal-workspace portal-studio ${hideTabs ? 'mb-0 overflow-visible border-0 bg-transparent shadow-none' : `${panelClass} mb-5 overflow-hidden`}`}>
      {previewMode==='email'&&selectedEmail&&<div role="presentation" data-portal-preview-dialog="true" className="portal-modal-backdrop fixed inset-0 z-[1000012] flex items-center justify-center p-4" onMouseDown={event=>{if(event.target===event.currentTarget)setPreviewMode(null);}}>
        <section role="dialog" aria-modal="true" aria-label="Prévia do e-mail com dados fictícios" className="portal-standard-modal flex h-[min(86dvh,840px)] w-full max-w-4xl flex-col overflow-hidden bg-white">
          <header className="portal-modal-header shrink-0 justify-between"><strong className="text-xs font-black normal-case">Ver modelo · E-mail demonstrativo</strong><button type="button" onClick={()=>setPreviewMode(null)} className="rounded-full bg-white px-4 py-1 text-xs font-bold text-slate-900">Fechar</button></header>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 bg-amber-50 p-2 text-xs text-amber-950">
            <p>Prévia com dados fictícios. O teste usa somente o e-mail da sua sessão.</p>
            {operationalEmailRouting(selectedEmail.id) && <button type="button" disabled={sendingEmailTest || isDirty || isSaving || Boolean(autosaveError)} onClick={sendSelectedEmailTest} className="portal-button-secondary disabled:opacity-50">{sendingEmailTest ? 'Enviando teste…' : 'Enviar teste para mim'}</button>}
            {emailTestResult?.id === selectedEmail.id && <p role="status" className="w-full">{emailTestResult.message}</p>}
          </div>
          <iframe title="E-mail fictício preenchido" sandbox="" referrerPolicy="no-referrer" srcDoc={emailPreviewHtml} className="min-h-0 flex-1 bg-white" />
        </section>
      </div>}
      {previewMode==='form'&&selectedForm&&<div role="presentation" data-portal-preview-dialog="true" className="portal-modal-backdrop fixed inset-0 z-[1000012] flex items-center justify-center p-4" onMouseDown={event=>{if(event.target===event.currentTarget)setPreviewMode(null);}}>
        <section role="dialog" aria-modal="true" aria-label="Prévia do formulário com respostas fictícias" className="portal-standard-modal flex h-[min(86dvh,840px)] w-full max-w-3xl flex-col overflow-hidden bg-white">
          <header className="portal-modal-header shrink-0 justify-between"><strong className="flex items-center gap-2 text-xs font-black normal-case"><ClipboardList className="h-4 w-4" aria-hidden="true"/>Ver modelo · Formulário demonstrativo</strong><button type="button" onClick={()=>setPreviewMode(null)} className="rounded-full bg-white px-4 py-1 text-xs font-bold text-slate-900">Fechar</button></header>
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-[var(--portal-surface-page)] p-4">
            <p className="text-xs text-slate-600">Demonstração com dados fictícios. Nenhum cadastro, rascunho, e-mail ou reserva será enviado.</p>
            {selectedForm.id==='form-reserva-departamento' ? <iframe title="Prévia real da confirmação do agendamento" sandbox="" srcDoc={nativeReservationHtml} className="h-[600px] w-full border-0"/> : selectedForm.id==='form-reserva-aluno' ? <ConfigurableRegistration previewStudio={previewStudio} onSuccess={()=>{}} onCancel={()=>setPreviewMode(null)}/> : <DynamicStudioForms processId="amostra-configuracoes" previewForm={{...selectedForm,presentation:selectedFormDesign}}/>}

          </div>
        </section>
      </div>}
      {documentPreviewOpen&&documentPreview&&selectedDoc&&documentPreview.docId===selectedDoc.id&&<div role="presentation" data-portal-preview-dialog="true" className="portal-modal-backdrop fixed inset-0 z-[1000012] flex items-center justify-center p-4" onMouseDown={event=>{if(event.target===event.currentTarget)setDocumentPreviewOpen(false);}}>
        <section role="dialog" aria-modal="true" aria-label="Documento demonstrativo preenchido" className="portal-standard-modal flex h-[min(90dvh,900px)] w-full max-w-5xl flex-col overflow-hidden bg-white">
          <header className="portal-modal-header shrink-0 justify-between"><strong className="text-xs font-black normal-case">Prévia fiel · {selectedDoc.label} · Sem validade</strong><button type="button" onClick={()=>setDocumentPreviewOpen(false)} className="rounded-full bg-white px-4 py-1 text-xs font-bold text-slate-900">Fechar</button></header>
          <div className="min-h-0 flex-1 overflow-auto p-3"><PdfCanvasPreview base64={documentPreview.base64} remoteUrl={documentPreview.remoteUrl} label={selectedDoc.label}/></div>
        </section>
      </div>}
      {hideTabs&&<div className="mx-3 my-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white p-3">
        <div>
          <p className="text-sm font-bold">Versão em uso {serverStudioRef.current.publication?.publishedRevision || (!hasSavedDraft ? revision : '') || ''}</p>
          <p role="status" className="text-xs text-slate-600">{isDirty?'Alterações no rascunho.':hasSavedDraft?'Rascunho salvo. O Portal continua usando a versão publicada.':'Nenhuma alteração pendente de publicação.'}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={loadingVersionPreview} onClick={()=>publishedVersions===null?void loadPublishedVersions():setPublishedVersions(null)} aria-expanded={publishedVersions!==null} className="portal-action inline-flex items-center gap-2"><History className="h-4 w-4"/>Versões publicadas</button>
          <button type="button" onClick={()=>void persistSnapshot(true)} disabled={isSaving||Boolean(autosaveError)||(!isDirty&&!hasSavedDraft)} className="portal-action-primary inline-flex items-center gap-2 !border-red-800 !bg-red-700 !text-white enabled:hover:!bg-red-800 disabled:opacity-50"><Save className="h-4 w-4"/>Publicar configurações</button>
        </div>
      </div>}
      {hideTabs&&publishedVersions!==null&&<section className="mx-3 my-2 rounded-lg border border-slate-300 bg-white p-3 text-xs" aria-label="Histórico de configurações publicadas">
        <p className="mb-2 text-slate-600">A versão em uso e até três anteriores ficam disponíveis para consulta.</p>
        {!publishedVersions.length&&<p>Nenhuma versão foi registrada no histórico.</p>}
        <ul className="divide-y divide-slate-200">{publishedVersions.map(version=><li key={version.revision} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span>Revisão {version.revision} · {formatDateTimeWithWeekday(version.createdAt)} · {version.createdBy}{version.active&&<strong className="ml-2">Em uso</strong>}</span>
          <div className="flex gap-2">
            <button type="button" onClick={()=>void previewPublishedVersion(version.revision)} disabled={loadingVersionPreview||isSaving} className="portal-action" aria-label={`Ver revisão ${version.revision}`}>Ver versão</button>
            {!version.active&&<button type="button" onClick={()=>void restorePublishedVersion(version.revision)} disabled={isDirty||isSaving||loadingVersionPreview} className="portal-action" aria-label={`Restaurar revisão ${version.revision}`}>Restaurar</button>}
          </div>
        </li>)}</ul>
        {loadingVersionPreview&&<p role="status">Carregando versão…</p>}
        {versionPreview&&<div className="mt-3 rounded-lg border border-slate-300 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold">{activeTab === 'forms' ? 'Formulários' : activeTab === 'emails' ? 'E-mails' : 'Fluxo'} da revisão {versionPreview.fromRevision}</h3>
            <button type="button" className="portal-action" onClick={()=>setVersionPreview(null)}>Fechar prévia</button>
          </div>
          {activeTab === 'emails' ? (
            <ul className="mt-2 space-y-2">
              {versionPreview.emailTemplates.map(email => <li key={email.id}>
                <details className="rounded-md border border-slate-200 p-2">
                  <summary className="cursor-pointer font-semibold">{email.name}</summary>
                  <p className="mt-2"><strong>Assunto</strong> · {email.subject}</p>
                  {email.body && <p className="mt-2 whitespace-pre-wrap break-words">{email.body}</p>}
                </details>
              </li>)}
              {!versionPreview.emailTemplates.length && <li>Nenhum e-mail registrado nesta revisão.</li>}
            </ul>
          ) : activeTab === 'forms' ? (
            <ul className="mt-2 space-y-2">
              {versionPreview.formTemplates.map(form => <li key={form.id}>
                <details className="rounded-md border border-slate-200 p-2">
                  <summary className="cursor-pointer font-semibold">{form.title} · {form.questions.length} pergunta(s)</summary>
                  {form.description && <p className="mt-2">{form.description}</p>}
                  <ol className="mt-2 list-decimal space-y-1 pl-5">
                    {form.questions.map((question, index) => <li key={index}>{question.label}{question.required && <span className="font-semibold"> · Obrigatória</span>}</li>)}
                  </ol>
                </details>
              </li>)}
              {!versionPreview.formTemplates.length && <li>Nenhum formulário registrado nesta revisão.</li>}
            </ul>
          ) : <ol className="mt-2 grid list-decimal gap-2 pl-5 sm:grid-cols-2">
            {versionPreview.workflowStages.map(stage=><li key={stage.id}>
              <strong>{stage.title}</strong>
              <ul className="mt-1 space-y-1">{stage.actions.map(action=><li key={action.id}>{action.title}</li>)}</ul>
            </li>)}
          </ol>}
        </div>}
      </section>}
      {hideTabs && autosaveError && <div role="alert" className="mx-3 my-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"><span>Não foi possível concluir o salvamento automático: {autosaveError}</span><button type="button" className="rounded-md border border-amber-400 bg-white px-2 py-1 font-bold" onClick={()=>imageMergeBlocked?window.location.reload():setAutosaveRetry(value=>value+1)}>{imageMergeBlocked?'Reabrir e conferir':'Tentar salvar novamente'}</button></div>}
      <div className={`${hideTabs ? 'hidden' : 'portal-studio-heading flex flex-wrap items-center justify-between gap-2 border-b border-[var(--portal-brand-action-border)] bg-[var(--portal-brand-action)] px-3 py-2.5 text-white'}`}>
        <div><h3 className="text-xs font-black normal-case tracking-wide">Editor de modelos e variáveis</h3><p className="mt-0.5 text-[9px] text-white/80">Selecione uma área acima e trabalhe com seleção, edição e visualização no mesmo contexto.</p></div>
        <div className="flex items-center gap-2"><div className="hidden text-right text-[9px] font-semibold text-white/80 md:block">{isDirty ? (draftSavedAt ? `Rascunho automático ${new Date(draftSavedAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}` : 'Salvando rascunho…') : hasSavedDraft ? 'Rascunho salvo' : (lastSavedAt ? `Publicado ${new Date(lastSavedAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}` : 'Ainda não publicado')}</div><button type="button" onClick={() => void persistSnapshot(true)} disabled={isSaving} className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-white bg-white px-3 py-1.5 text-[10px] font-black normal-case tracking-wide text-black shadow-sm disabled:opacity-50"><Save className="h-3.5 w-3.5" />{isSaving ? 'Publicando…' : 'Publicar'}</button></div>
      </div>
      <div className={hideTabs ? 'min-h-0' : 'min-h-[68vh]'} style={{ backgroundColor: hideTabs ? 'transparent' : 'var(--portal-surface-panel)' }}>
        <nav className={`${hideTabs ? 'hidden' : 'portal-studio-tabs flex flex-wrap items-center gap-1.5 border-b border-slate-300 p-2.5'}`} style={{ backgroundColor: 'var(--portal-surface-card)' }} aria-label="Áreas de modelos e variáveis">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-[10px] font-black normal-case transition-colors ${selected ? 'text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-[var(--portal-brand-action)]'}`}
              style={selected ? { backgroundColor: 'var(--portal-brand-action)', borderColor: 'var(--portal-brand-action-border)' } : undefined}
            ><Icon className="h-3.5 w-3.5 shrink-0"/>{tab.label}</button>;
          })}
        </nav>
        <div className={`min-w-0 ${hideTabs ? 'p-0' : 'p-3 sm:p-4'}`} style={{ backgroundColor: hideTabs ? 'transparent' : 'var(--portal-surface-panel)' }}>
        {activeTab === 'operation' && <OperationalDesignerPanel studio={buildSnapshot()} config={operationalConfig} onChange={value=>{setOperationalConfig(value);setIsDirty(true);}} onInitialForm={questions=>{setFormTemplates(forms=>forms.map(f=>f.id==='form-reserva-aluno'?{...f,questions}:f));setIsDirty(true);notify('Cadastro sincronizado. Edite os campos na aba Formulários e publique.');}}/>}
        {activeTab === 'overview' && (
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {[
                { icon: FileText, value: docTemplates.length, label: 'modelos de documento', color: 'text-slate-800 bg-white border-slate-200 shadow-2xs' },
                { icon: Mail, value: emailTemplates.length, label: 'modelos de e-mail', color: 'text-slate-800 bg-white border-slate-200 shadow-2xs' },
                { icon: ClipboardList, value: formTemplates.length, label: 'formulários integrados', color: 'text-slate-800 bg-white border-slate-200 shadow-2xs' },
                { icon: Variable, value: matrixColumns.length, label: 'variáveis consolidadas', color: 'text-slate-800 bg-white border-slate-200 shadow-2xs' }
              ].map((card) => <div key={card.label} className={`rounded-xl border p-3 ${card.color}`}><card.icon className="mb-2 h-4 w-4 text-slate-700" /><div className="text-xl font-black text-slate-900">{card.value}</div><div className="text-[10px] font-black normal-case text-slate-600">{card.label}</div></div>)}
            </div>

            <section className={`${panelClass} p-3`} aria-labelledby="course-package-readiness-title">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-emerald-700"/><h4 id="course-package-readiness-title" className="text-xs font-black normal-case">Validação operacional do portal</h4></div><p className="mt-1 text-[11px] leading-5 text-slate-600">Cruza aparência, modelos externos, formulários, e-mails, variáveis e etapas. Um fluxo incompleto fica em rascunho e não alcança os usuários.</p></div>
                <div className={`rounded-xl border px-4 py-2 text-center ${validationReport.ready ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}><strong className="block text-xl">{validationReport.score}</strong><span className="text-[9px] font-black normal-case">{validationReport.ready ? 'pronto para publicar' : 'publicação bloqueada'}</span></div>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-3 lg:grid-cols-6">{Object.entries(validationReport.summary).map(([area, result]) => { const counts = result as { errors: number; warnings: number }; return <div key={area} className="rounded-xl border border-slate-200 bg-slate-50 p-2"><strong className="block text-[10px] text-slate-800">{area}</strong><span className="text-[10px] text-slate-500">{counts.errors} erro(s) · {counts.warnings} aviso(s)</span></div>; })}</div>
              {validationReport.issues.length > 0 && <details className="mt-3 rounded-xl border border-slate-200 bg-white p-3"><summary className="cursor-pointer text-[10px] font-black normal-case text-slate-700">Ver pendências encontradas ({validationReport.issues.length})</summary><div className="mt-2 space-y-2">{validationReport.issues.slice(0, 30).map((issue, index) => <div key={`${issue.code}-${issue.path}-${index}`} className={`rounded-lg border p-2 text-[10px] ${issue.severity === 'ERROR' ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}><strong>{issue.area} · {issue.code}</strong><p className="mt-0.5">{issue.message}</p><code className="mt-1 block text-[9px] opacity-70">{issue.path}</code></div>)}</div></details>}
            </section>

            <section className={`${panelClass} p-3`} aria-labelledby="course-policy-title">
              <div className="flex items-center gap-2"><Settings2 className="h-4 w-4 text-slate-700"/><h4 id="course-policy-title" className="text-xs font-black normal-case">Políticas comuns da instalação</h4></div>
              <p className="mt-1 text-[11px] text-slate-600">Configurações institucionais compartilhadas por todas as telas e rotinas deste curso.</p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label><span className={labelClass}>Idioma padrão</span><select value={operationsPolicy.defaultLocale} onChange={(event) => { setOperationsPolicy(current => ({ ...current, defaultLocale: event.target.value as CourseOperationsPolicy['defaultLocale'], supportedLocales: Array.from(new Set([...current.supportedLocales, event.target.value as CourseOperationsPolicy['defaultLocale']])) })); setIsDirty(true); }} className={inputClass}><option value="pt-BR">Português (Brasil)</option><option value="en-US">English</option><option value="es-ES">Español</option></select></label>
                <label><span className={labelClass}>Fuso horário IANA</span><input value={operationsPolicy.timezone} onChange={(event) => { setOperationsPolicy(current => ({ ...current, timezone: event.target.value })); setIsDirty(true); }} className={inputClass} placeholder="America/Sao_Paulo"/></label>
                <label><span className={labelClass}>Contraste mínimo</span><select value={operationsPolicy.accessibility.minimumContrast} onChange={(event) => { setOperationsPolicy(current => ({ ...current, accessibility: { ...current.accessibility, minimumContrast: event.target.value as 'AA' | 'AAA' } })); setIsDirty(true); }} className={inputClass}><option value="AA">WCAG AA</option><option value="AAA">WCAG AAA</option></select></label>
                <label><span className={labelClass}>Alvo de toque</span><select value={operationsPolicy.accessibility.minimumTargetSize} onChange={(event) => { setOperationsPolicy(current => ({ ...current, accessibility: { ...current.accessibility, minimumTargetSize: Number(event.target.value) as 44 | 48 } })); setIsDirty(true); }} className={inputClass}><option value="44">44 px</option><option value="48">48 px</option></select></label>
              </div>
              <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <label className="flex items-center gap-2 rounded-xl border bg-slate-50 p-3 text-[10px] font-bold"><input type="checkbox" checked={operationsPolicy.notifications.emailEnabled} onChange={(event) => { setOperationsPolicy(current => ({ ...current, notifications: { ...current.notifications, emailEnabled: event.target.checked } })); setIsDirty(true); }}/>Notificações por e-mail</label>
                <label className="flex items-center gap-2 rounded-xl border bg-slate-50 p-3 text-[10px] font-bold"><input type="checkbox" checked={operationsPolicy.notifications.inPortalEnabled} onChange={(event) => { setOperationsPolicy(current => ({ ...current, notifications: { ...current.notifications, inPortalEnabled: event.target.checked } })); setIsDirty(true); }}/>Central no portal</label>
                <label className="flex items-center gap-2 rounded-xl border bg-slate-50 p-3 text-[10px] font-bold"><input type="checkbox" checked={operationsPolicy.accessibility.requireVisibleFocus} onChange={(event) => { setOperationsPolicy(current => ({ ...current, accessibility: { ...current.accessibility, requireVisibleFocus: event.target.checked } })); setIsDirty(true); }}/>Foco visível obrigatório</label>
                <label className="flex items-center gap-2 rounded-xl border bg-slate-50 p-3 text-[10px] font-bold"><input type="checkbox" checked={operationsPolicy.retention.allowLegalHold} onChange={(event) => { setOperationsPolicy(current => ({ ...current, retention: { ...current.retention, allowLegalHold: event.target.checked } })); setIsDirty(true); }}/>Bloqueio legal de exclusão</label>
              </div>
            </section>

            <div className="grid gap-4 xl:grid-cols-[1.25fr_.75fr]">
              <div className={`${panelClass} p-3`}>
                <div className="mb-3 flex items-center gap-2"><FolderSync className="h-4 w-4 text-slate-700" /><h4 className="text-xs font-black normal-case text-slate-900">Pasta mestre do Google Drive</h4></div>
                <label className={labelClass}>Link da pasta de modelos</label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input value={driveModelosFolderUrl} onChange={(event) => { setDriveModelosFolderUrl(event.target.value); setIsDirty(true); }} className={inputClass} placeholder="https://drive.google.com/drive/folders/..." />
                  <button type="button" onClick={() => void handleDriveScan()} disabled={isScanningDrive} className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-[10px] font-black normal-case tracking-wide text-slate-800 transition hover:bg-slate-100 shadow-2xs cursor-pointer shrink-0 disabled:bg-slate-100 disabled:text-slate-400"><RefreshCw className={`h-3.5 w-3.5 ${isScanningDrive ? 'animate-spin text-slate-700' : 'text-slate-700'}`} />Varrer e consolidar</button>
                </div>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  <button type="button" onClick={onConnectDrive} className={`${actionClass} border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer`}><Cloud className="h-3.5 w-3.5 text-slate-600" />Conectar Google</button>
                  <button type="button" onClick={handleDiscoverVariables} className={`${actionClass} border-slate-300 bg-white text-slate-700 hover:bg-slate-50 cursor-pointer`}><Sparkles className="h-3.5 w-3.5 text-slate-600" />Reindexar variáveis</button>
                  <button type="button" onClick={() => setActiveTab('audit')} className={`${actionClass} border-slate-300 bg-slate-100 text-slate-700 hover:bg-slate-200 cursor-pointer`}><History className="h-3.5 w-3.5 text-slate-600" />Ver histórico</button>
                </div>
              </div>
              <div className={`${panelClass} p-3`}>
                <div className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-slate-700" /><h4 className="text-xs font-black normal-case text-slate-900">Estado da integração</h4></div>
                <div className="mt-3 space-y-2 text-[11px]">
                  <div className="flex justify-between border-b border-slate-100 pb-2"><span className="text-slate-500">Revisão publicada</span><strong>#{revision}</strong></div>
                  <div className="flex justify-between border-b border-slate-100 pb-2"><span className="text-slate-500">Último salvamento</span><strong>{lastSavedAt ? formatDateTimeWithWeekday(lastSavedAt) : 'Ainda não publicado'}</strong></div>
                  <div className="flex justify-between border-b border-slate-100 pb-2"><span className="text-slate-500">Último Drive</span><strong>{lastDriveSyncAt ? formatDateTimeWithWeekday(lastDriveSyncAt) : 'Ainda não sincronizado'}</strong></div>
                  <div className="flex justify-between"><span className="text-slate-500">Status Drive</span><strong className={lastDriveSyncStatus === 'error' ? 'text-rose-700' : 'text-emerald-700'}>{lastDriveSyncStatus === 'success' ? 'Íntegro' : lastDriveSyncStatus === 'error' ? 'Com erro' : 'Pendente'}</strong></div>
                </div>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'brand' && (
          <div className="grid gap-4 xl:grid-cols-[1fr_.85fr]">
            <div className={`${panelClass} space-y-4 p-4`}>
              <div className="flex items-center gap-2"><Palette className="h-4 w-4 text-emerald-700" /><h4 className="text-xs font-black normal-case">Identidade visual institucional</h4></div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-xs text-emerald-950"><strong>Identidade fixa:</strong> Universidade Federal do Espírito Santo · Curso de Graduação em Enfermagem e Obstetrícia. Esta instalação atende exclusivamente à Enfermagem/UFES.</div>
                <div><label className={labelClass}>Logo institucional — URL pública</label><input value={brandKit.universityLogoUrl} onChange={(e) => updateBrand('universityLogoUrl', e.target.value)} className={inputClass} placeholder="https://.../logo-institucional.png" /></div>
                <div><label className={labelClass}>Logo do departamento — URL ou arquivo</label><input value={brandKit.courseLogoUrl} onChange={(e) => updateBrand('courseLogoUrl', e.target.value)} className={inputClass} /></div>
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                {([['universityLogoUrl', 'Enviar logo institucional'], ['courseLogoUrl', 'Enviar logo do curso'], ['emailBannerUrl', 'Enviar banner']] as const).map(([field, label]) => <label key={field} className={`${actionClass} cursor-pointer border-slate-300 bg-white text-slate-700 hover:bg-slate-50`}><Image className="h-3.5 w-3.5" />{label}<input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="hidden" onChange={(e) => void handleImageFile(e.target.files?.[0], field)} /></label>)}
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700"><strong>Cores do Portal:</strong> a identidade visual do site é definida pelo código. Este editor altera somente os artefatos operacionais do processo.</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div><label className={labelClass}>Fonte institucional</label><select value={brandKit.fontFamily} onChange={(e) => updateBrand('fontFamily', e.target.value as IntegrationBrandKit['fontFamily'])} className={inputClass}>{['Arial', 'Calibri', 'Georgia', 'Times New Roman'].map((font) => <option key={font}>{font}</option>)}</select></div>
                <div><label className={labelClass}>Banner de e-mail/formulário — URL</label><input value={brandKit.emailBannerUrl} onChange={(e) => updateBrand('emailBannerUrl', e.target.value)} className={inputClass} placeholder="https://.../banner.jpg" /></div>
              </div>
              <div><label className={labelClass}>Cabeçalho institucional dos documentos</label><textarea rows={3} value={brandKit.documentHeaderText} onChange={(e) => updateBrand('documentHeaderText', e.target.value)} className={inputClass} /></div>
              <div><label className={labelClass}>Rodapé institucional dos documentos</label><textarea rows={2} value={brandKit.documentFooterText} onChange={(e) => updateBrand('documentFooterText', e.target.value)} className={inputClass} /></div>
              <button type="button" onClick={() => { recordAudit(createAuditEntry('BRAND_UPDATED', 'brand', 'global-brand', 'Identidade institucional atualizada.', actorEmail, { after: brandKit })); notify('Identidade institucional aplicada aos editores.'); }} className={`${actionClass} border-emerald-800 bg-emerald-800 text-white hover:bg-emerald-900`}><Check className="h-3.5 w-3.5" />Aplicar identidade</button>
            </div>
            <div className={`${panelClass} overflow-hidden`}>
              <div className="p-5 text-white" style={{ background: `linear-gradient(135deg, ${brandKit.primaryColor}, ${brandKit.secondaryColor})`, fontFamily: brandKit.fontFamily }}>
                <div className="flex items-center gap-3">{brandKit.courseLogoUrl && <img src={institutionalDocumentLogo({brandKit})} alt="Logo" className="h-11 w-11 rounded-lg bg-white object-contain p-1" />}<div><div className="text-[10px] font-bold normal-case tracking-wider opacity-80">{brandKit.institutionName}</div><div className="text-center text-lg font-black">{brandKit.courseName}</div></div></div>
              </div>
              <div className="space-y-4 p-5" style={{ fontFamily: brandKit.fontFamily, color: brandKit.textColor }}><span className="rounded-full px-2 py-1 text-[9px] font-black normal-case text-white" style={{ backgroundColor: brandKit.accentColor }}>Identidade ativa</span><h3 className="text-lg font-black">Documento institucional profissional</h3><p className="text-xs leading-relaxed text-slate-600">Esta identidade é reutilizada no cabeçalho dos documentos, na moldura dos e-mails e na apresentação dos formulários.</p><div className="border-t border-slate-200 pt-3 text-[10px] text-slate-500">{brandKit.documentFooterText}</div></div>
            </div>
          </div>
        )}

        {activeTab==='documents'&&hideTabs&&initialTab==='workflow'&&<SettingsWorkspaceHeaderPortal>{hideTabs&&initialTab==='workflow'&&<button type="button" onClick={()=>setActiveTab('workflow')} className="portal-settings-header-pill" title="Voltar à etapa do Fluxo" aria-label="Voltar a Fluxos"><ChevronLeft className="h-3.5 w-3.5"/>Voltar a Fluxos</button>}</SettingsWorkspaceHeaderPortal>}

        {activeTab === 'documents' && selectedDoc && (
          <div className="portal-artifact-editor portal-artifact-editor-document grid gap-3 xl:grid-cols-[.9fr_1.1fr]">
            <div className={`${panelClass} space-y-3 p-4`}>
              <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><FileText className="h-4 w-4 text-[var(--portal-brand-action)]" /><h4 className="text-xs font-black normal-case">Editor de documentos</h4></div><select value={selectedDoc.id} onChange={(e) => setSelectedDocId(e.target.value)} className="max-w-[55%] rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-[10px] font-bold">{docTemplates.map((doc) => <option key={doc.id} value={doc.id}>{doc.label}</option>)}</select></div>
              <div className="grid gap-3 sm:grid-cols-2"><div><label className={labelClass}>Título do modelo</label><input value={selectedDoc.label} onChange={(e) => updateSelectedDoc({ label: e.target.value })} className={inputClass} /></div><div><label className={labelClass}>Nome do arquivo</label><input value={selectedDoc.fileName} onChange={(e) => updateSelectedDoc({ fileName: e.target.value })} className={inputClass} /></div></div>
              {(selectedDoc.type==='CONVITE'||selectedDoc.id==='tmpl-convite')&&<div className="space-y-2 border-y border-[var(--portal-border)] py-3"><p className="text-xs font-semibold text-slate-700">Destinatários do convite</p><WorkflowRecipientCell kind="doc" template={selectedDoc} invitationEmail={emailTemplates.find(item=>item.id==='email-convite')} onOpen={(_,id)=>{setSelectedEmailId(id);setActiveTab('emails');}}/></div>}
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-[11px] leading-5 text-slate-700">O arquivo visual permanece no Google Drive; o Portal substitui apenas as variáveis reconhecidas e preserva a formatação do modelo.{selectedDoc.driveFileUrl && <a href={selectedDoc.driveFileUrl} target="_blank" rel="noreferrer" className="mt-2 block font-black underline">Abrir e editar o modelo no Google Drive</a>}</div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3"><div className="text-[10px] font-black normal-case text-slate-600">Variáveis reconhecidas neste modelo</div><div className="mt-2 flex flex-wrap gap-1.5">{(selectedDoc.variables || []).map((variable) => <code key={variable} className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[9px] text-[var(--portal-brand-action)]">{variable}</code>)}{!(selectedDoc.variables || []).length && <span className="text-[11px] text-slate-500">As variáveis aparecerão após o cadastro do DOCX oficial.</span>}</div></div>
            </div>
            <div className="rounded-2xl border border-slate-300 bg-slate-100 p-4 sm:p-5"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><div><strong className="text-xs normal-case text-slate-900">Prévia fiel do PDF final</strong><p className="mt-1 text-[10px] text-slate-600">Mesmo pipeline oficial do Google Drive, com dados fictícios estáveis; o modelo original não é alterado.</p></div><button type="button" onClick={()=>void generateFaithfulDocumentPreview()} disabled={documentPreviewLoading} className="portal-action rounded-full border-emerald-700 bg-emerald-700 text-white disabled:opacity-50"><FileText className="h-3.5 w-3.5"/>{documentPreviewLoading?'Gerando…':'Gerar prévia fiel'}</button></div>{documentPreviewError?<div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-semibold text-rose-800">{documentPreviewError}</div>:null}{documentPreview?.docId===selectedDoc.id?<PdfCanvasPreview base64={documentPreview.base64} remoteUrl={documentPreview.remoteUrl} label={selectedDoc.label}/>:<div className="flex min-h-[420px] items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-600">Gere a amostra para conferir margens, cores, paginação, tabelas e substituição das variáveis.</div>}</div>
          </div>
        )}


        {activeTab === 'emails' && selectedEmail && (
          <div className="min-h-0 bg-[var(--portal-surface-page)]" data-portal-email-direct-editor="true">

            <SettingsWorkspaceHeaderPortal>
              <div className="flex min-w-0 items-center gap-1.5">
                {hideTabs&&initialTab==='workflow'&&<button type="button" onClick={()=>setActiveTab('workflow')} className="portal-settings-header-pill" title="Voltar à etapa do Fluxo" aria-label="Voltar a Fluxos"><ChevronLeft className="h-3.5 w-3.5"/>Voltar a Fluxos</button>}
                <button type="button" onClick={createEmailTemplate} className="portal-toolbar-icon-button" title="Adicionar outro modelo de e-mail" aria-label="Adicionar modelo de e-mail"><Plus className="h-3.5 w-3.5"/></button>

                <SettingsWorkspaceSelector icon={Mail} aria-label="Selecionar e-mail" title={selectedEmail.name} value={selectedEmail.id} onChange={setSelectedEmailId}>
                  {orderedEmailTemplates.filter(item=>item.id!=='email-resposta-departamento').map(email=><option key={email.id} value={email.id}>{email.name}</option>)}
                </SettingsWorkspaceSelector>
              </div>
            </SettingsWorkspaceHeaderPortal>

            <div className="mx-auto w-full max-w-[880px]">
              <div className="portal-email-panels space-y-4">
                <section aria-label="Dados iniciais do e-mail" className="grid gap-3 rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface-panel)] p-4 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="col-span-full flex items-center justify-between gap-2">
                    <div><strong className="text-[10px] font-black normal-case text-slate-700">Configuração deste e-mail</strong><p className="mt-1 text-[10px] text-slate-600">{isDirty||hasSavedDraft?'Alterações em edição':'Revisão '+revision} · Códigos de acesso e avisos do Asten têm fluxos próprios.</p></div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={()=>setPreviewMode('email')} className="portal-toolbar-icon-button" title="Ver modelo de e-mail com dados fictícios" aria-label="Ver modelo de e-mail com dados fictícios"><Eye className="h-3.5 w-3.5"/></button>
                      <button type="button" onClick={()=>void deleteSelectedEmail()} disabled={emailTemplates.length<=1} className="portal-toolbar-icon-button text-rose-700 disabled:opacity-30" title="Excluir somente este modelo de e-mail" aria-label={`Excluir e-mail ${selectedEmail.name}`}><Trash2 className="h-3.5 w-3.5"/></button>
                    </div>
                  </div>
                  <label className="lg:col-span-2"><span className={labelClass}>Nome da rotina</span><input value={selectedEmail.name} onChange={event=>updateSelectedEmail({name:event.target.value})} className={inputClass}/></label>
                  <label className="lg:col-span-2"><span className={labelClass}>Assunto</span><TemplateVariableControl value={String(effectiveEmail?.subject||'')} onChange={value=>updateSelectedEmail({subject:value})} variables={templateVariables} className={inputClass} placeholder="Digite << para inserir variável" ariaLabel="Assunto"/></label>
                  <p className="col-span-full text-xs text-slate-600">{selectedEmailRoute?.trigger|| (selectedEmailEvent ? `Vinculado ao evento ${selectedEmailEvent}.` : 'Modelo sem evento de fluxo vinculado.')}</p>
                </section>

                <article aria-label="Modelo do e-mail" className="overflow-hidden rounded-xl border border-[var(--portal-border)] bg-white">
                {selectedEmailDesign.heroImageUrl ? <label className="group relative block cursor-pointer" title="Alterar imagem do e-mail">
                  <img src={selectedEmailDesign.heroImageUrl} alt="Imagem do e-mail" className="h-36 w-full object-cover"/>
                  <span className="absolute inset-0 hidden items-center justify-center bg-black/35 text-white group-hover:flex"><Pencil className="mr-1 h-4 w-4"/>Alterar imagem</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={event=>{void uploadTemplateImage(event.target.files?.[0],'email','heroImageUrl');event.target.value='';}}/>
                </label> : <label className="flex cursor-pointer items-center justify-center gap-2 border-b border-dashed border-slate-300 bg-white px-4 py-3 text-[10px] font-bold text-slate-600"><Image className="h-3.5 w-3.5"/>Adicionar imagem ao e-mail<input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={event=>{void uploadTemplateImage(event.target.files?.[0],'email','heroImageUrl');event.target.value='';}}/></label>}

                <div className="flex items-center gap-3 border-b-[5px] border-white bg-[var(--portal-brand-header)] px-4 py-3">
                  <img src={institutionalDocumentLogo({brandKit},selectedEmail.id)} alt="Brasão de Armas" className="h-11 w-11 shrink-0 rounded-full bg-white object-contain p-1"/>
                  <input
                    value={selectedEmailDesign.headerText}
                    onChange={event=>updateSelectedEmailDesign({headerText:event.target.value})}
                    className="min-w-0 flex-1 border-0 bg-transparent text-[12px] font-black normal-case text-white outline-none placeholder:text-white/70"
                    aria-label="Texto do cabeçalho do e-mail"
                    placeholder={brandKit.courseName}
                  />
                </div>

                <div className="bg-white p-5">
                  <div className="mb-3 text-[9px] font-bold normal-case tracking-wider text-slate-500">Assunto</div>
                  <TemplateVariableControl value={String(effectiveEmail?.subject||'')} onChange={value=>updateSelectedEmail({subject:value})} variables={templateVariables} className="w-full border-0 bg-transparent p-0 text-lg font-black text-slate-900 outline-none" ariaLabel="Assunto no modelo do e-mail"/>
                  <div className="my-4 h-px bg-slate-200"/>

                  <div className="relative">
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span className="text-[9px] font-bold normal-case tracking-wider text-slate-500">Corpo do e-mail</span>
                      <span className="text-[9px] text-slate-400">Digite &lt;&lt; para escolher uma variável disponível</span>
                    </div>
                    <TemplateVariableControl
                      multiline
                      rows={12}
                      value={String(effectiveEmail?.body||'')}
                      onChange={value=>updateSelectedEmail({body:value})}
                      variables={templateVariables}
                      className="min-h-[300px] w-full resize-y border-0 bg-transparent p-0 text-[13px] leading-6 text-slate-900 outline-none"
                      placeholder="Escreva o e-mail. Use << para inserir variáveis."
                      ariaLabel="Corpo do e-mail"
                    />
                  </div>

                  <section className="mt-4 rounded-lg border border-[var(--portal-border)] bg-[var(--portal-surface-panel)] p-3" aria-label="Orientações do e-mail">
                    <h3 className="mb-2 text-xs font-bold">Orientações</h3>
                    <p className="mb-2 text-xs text-slate-600">Próximos passos por participante, incluídos automaticamente no envio com os links deste TCC. Demonstração:</p>
                    <textarea readOnly aria-label="Orientações por participante" rows={10} value={selectedEmailGuidance} className="portal-input w-full text-xs leading-5"/>
                  </section>

                </div>
                </article>
                <p className="rounded-lg border border-slate-300 bg-[var(--portal-surface-panel)] p-3 text-xs text-slate-700">Os links do TCC abrem os documentos na aba Documentos administrativos. Os comprovantes de reserva seguem também em PDF anexo.</p>


              </div>
            </div>
          </div>
        )}

        {activeTab === 'receipts' && <section className="space-y-4 p-4" aria-label="Configuração dos comprovantes">
          <p className="text-sm text-slate-600">O Portal gera os comprovantes de reserva em PDF. Os textos abaixo valem para as próximas respostas. A prévia usa o mesmo gerador com dados fictícios. Protocolo, título, autoria, local, data, horário, decisão e responsável vêm do registro da reserva.</p>
          <label className="block text-sm font-semibold">Resultado da reserva<select aria-label="Resultado da reserva" disabled={receiptBusy} value={receiptOutcome} onChange={event=>{setReceiptOutcome(event.target.value as typeof receiptOutcome);setReceiptPreview(null);}} className="portal-input mt-2"><option value="CONFIRMED">Reserva confirmada</option><option value="UNAVAILABLE">Reserva recusada</option></select></label>
          {([receiptOutcome==='CONFIRMED'?'confirmedTitle':'declinedTitle',receiptOutcome==='CONFIRMED'?'confirmedText':'declinedText'] as const).map(key=><label key={key} className="block text-sm font-semibold">{key.endsWith('Title')?'Título do comprovante':'Texto de apresentação'}<textarea disabled={receiptBusy} aria-label={key.endsWith('Title')?'Título do comprovante':'Texto de apresentação'} rows={key.endsWith('Title')?1:3} maxLength={key.endsWith('Title')?100:500} value={resolveReceiptDesign({receiptDesign:receiptConfig})[key]} onChange={event=>{setReceiptConfig(previous=>({...previous,[key]:event.target.value}));setIsDirty(true);setReceiptPreview(null);}} className="portal-input mt-2"/></label>)}
          <button type="button" disabled={receiptBusy} onClick={()=>void generateReceiptPreview()} className="portal-action portal-action-primary">{receiptBusy?'Gerando prévia…':'Ver comprovante em PDF'}</button>
          {props.hasPublishedReceiptModel&&<button type="button" disabled={receiptBusy} onClick={()=>void generateReceiptPreview(true)} className="portal-action ml-2">Prévia do DOCX publicado</button>}
          {receiptError&&<p role="alert" className="text-sm text-red-800">{receiptError}</p>}
          {receiptPreview&&<PdfCanvasPreview base64={receiptPreview.contentBase64} remoteUrl={receiptPreview.downloadUrl} label="Comprovante de demonstração — sem validade"/>}
        </section>}

        {activeTab === 'forms' && selectedForm && (
          <div className="min-h-0 bg-[var(--portal-surface-page)]" data-portal-form-direct-editor="true">
            {selectedForm.id==='form-reserva-aluno'&&<div className="mx-auto max-w-[810px]">
              <DefenseWeekSettings periods={operationalConfig.reservation.defensePeriods}
                locations={operationalConfig.reservation.locations} venues={contactSettings?.defenseLocationCatalog?.entries}
                change={defensePeriods=>{
                  setOperationalConfig(old=>({...old,reservation:{...old.reservation,defensePeriods}}));
                  setIsDirty(true);
                }}/>
            </div>}
            <SettingsWorkspaceHeaderPortal>
              <div className="flex min-w-0 items-center gap-1.5">
                {hideTabs&&initialTab==='workflow'&&<button type="button" onClick={()=>setActiveTab('workflow')} className="portal-settings-header-pill" title="Voltar à etapa do Fluxo" aria-label="Voltar a Fluxos"><ChevronLeft className="h-3.5 w-3.5"/>Voltar a Fluxos</button>}
                <button type="button" onClick={createFormTemplate} className="portal-toolbar-icon-button" title="Adicionar formulário" aria-label="Adicionar formulário"><Plus className="h-3.5 w-3.5"/></button>
                <SettingsWorkspaceSelector icon={ClipboardList} aria-label="Selecionar formulário" title={selectedForm.title} value={selectedForm.id} onChange={setSelectedFormId}>
                  {formTemplates.map(form=><option key={form.id} value={form.id}>{form.title}</option>)}
                </SettingsWorkspaceSelector>
              </div>
            </SettingsWorkspaceHeaderPortal>

            <div className="mx-auto w-full max-w-[810px]">
              <article className="overflow-hidden rounded-xl border border-[var(--portal-border)] bg-[var(--portal-surface-panel)] shadow-sm" style={{fontFamily:brandKit.fontFamily}}>
                <div className="flex items-center gap-3 border-b-[5px] border-white bg-[var(--portal-brand-header)] px-4 py-3">
                  <ClipboardList className="h-5 w-5 shrink-0 text-white" aria-hidden="true" />
                  <div className="min-w-0 flex-1 text-center">
                    <div className="text-[9px] font-black normal-case tracking-[0.14em] text-white/85">{brandKit.institutionName}</div>
                    <div className="mt-1 text-[11px] font-black normal-case leading-tight text-white">{brandKit.courseName}</div>
                  </div>
                  <button type="button" onClick={()=>setPreviewMode('form')} className="portal-toolbar-icon-button" title="Ver formulário preenchido com dados fictícios" aria-label="Ver formulário preenchido com dados fictícios"><Eye className="h-3.5 w-3.5"/></button>
                  <button type="button" onClick={()=>void deleteSelectedForm()} disabled={formTemplates.length<=1||['form-reserva-aluno','form-reserva-departamento'].includes(selectedForm.id)} className="portal-toolbar-icon-button text-rose-700 disabled:opacity-40" title="Excluir somente este formulário" aria-label={`Excluir formulário ${selectedForm.title}`}><Trash2 className="h-3.5 w-3.5"/></button>
                </div>

                <div className="p-4">
                  <div className="mb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      {editingFormPart==='stage'
                        ? <input autoFocus value={selectedForm.stage} onChange={event=>updateSelectedForm({stage:event.target.value})} onBlur={()=>setEditingFormPart(null)} className="max-w-[260px] rounded-md border border-slate-300 bg-white px-2 py-1 text-[9px] font-black normal-case text-[var(--portal-brand-action)]"/>
                        : <button type="button" onDoubleClick={()=>setEditingFormPart('stage')} onClick={()=>setEditingFormPart('stage')} className="group inline-flex items-center gap-1 text-[9px] font-black normal-case tracking-wider text-[var(--portal-brand-action)]" title="Editar etapa"><span>{selectedForm.stage||'Definir etapa'}</span><Pencil className="h-3 w-3 opacity-0 group-hover:opacity-100"/></button>}

                    </div>

                    {editingFormPart==='title'
                      ? <input autoFocus value={selectedForm.title} onChange={event=>updateSelectedForm({title:event.target.value})} onBlur={()=>setEditingFormPart(null)} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-lg font-black text-slate-900"/>
                      : <button type="button" onDoubleClick={()=>setEditingFormPart('title')} onClick={()=>setEditingFormPart('title')} className="group mt-1 flex max-w-full items-center gap-2 text-left" title="Editar título"><h3 className="text-lg font-black text-slate-900">{selectedForm.title}</h3><Pencil className="h-3.5 w-3.5 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100"/></button>}

                    {editingFormPart==='description'
                      ? <textarea autoFocus rows={2} value={selectedForm.description} onChange={event=>{updateSelectedForm({description:event.target.value});updateSelectedFormDesign({introText:event.target.value});}} onBlur={()=>setEditingFormPart(null)} className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"/>
                      : <button type="button" onDoubleClick={()=>setEditingFormPart('description')} onClick={()=>setEditingFormPart('description')} className="group mt-1 flex max-w-full items-start gap-2 text-left" title="Editar descrição"><p className="text-xs text-slate-600">{selectedForm.description||selectedFormDesign.introText||'Clique para adicionar uma descrição.'}</p><Pencil className="mt-0.5 h-3 w-3 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100"/></button>}
                  </div>


                  {selectedForm.id==='form-reserva-aluno' && selectedFormDesign.showProgress && <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-slate-200"><div className="h-full w-1/3 rounded-full" style={{backgroundColor:brandKit.primaryColor}}/></div>}

                  {selectedForm.id==='form-reserva-departamento' ? <div className="space-y-3"><p className="text-xs text-slate-600">O título e a descrição acima são usados na página real de resposta. A data, o horário e o local vêm do pedido; os botões de aceite e recusa e a autorização do responsável são fixos.</p><iframe title="Confirmação do agendamento — página real com exemplo" sandbox="" srcDoc={nativeReservationHtml} className="h-[540px] w-full rounded-lg border border-slate-300"/></div> : <>
                  <div className="space-y-3">
                    {selectedForm.questions.map((question,index)=>{
                      const editingLabel=editingFormQuestionLabelId===question.id;
                      const selectedQuestion=selectedFormQuestionId===question.id;
                      return <section key={question.id} data-portal-form-question="true" className="rounded-lg border border-slate-300 bg-[var(--portal-surface-card)] p-3">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            {editingLabel
                              ? <input autoFocus value={question.label} onChange={event=>updateSelectedForm({questions:selectedForm.questions.map(item=>item.id===question.id?{...item,label:event.target.value}:item)})} onBlur={()=>setEditingFormQuestionLabelId('')} className="w-full rounded-md border border-slate-300 px-2 py-1 text-xs font-bold text-slate-900"/>
                              : <button type="button" onDoubleClick={()=>{if(!(selectedForm.id==='form-reserva-aluno'&&/_MATRICULA$|_SIAPE$/.test(question.fieldKey)))setEditingFormQuestionLabelId(question.id);}} className="group flex max-w-full items-center gap-1.5 text-left" title="Duplo clique para editar a pergunta"><span className="text-xs font-bold text-slate-800">{index+1}. {question.label}{question.required&&<span className="ml-1 text-rose-600">*</span>}</span><Pencil className="h-3 w-3 shrink-0 text-slate-400 opacity-0 group-hover:opacity-100"/></button>}
                            <div className="mt-1 text-[9px] font-semibold text-slate-500">Variável: {question.fieldKey||'não vinculada'}</div>
                          </div>
                          <div className="flex items-center gap-1">
                            <button type="button" onClick={()=>{setSelectedFormQuestionId(question.id);setEditingFormQuestionLabelId('');}} className="portal-toolbar-icon-button !h-7 !min-h-7 !w-7 !min-w-7" title="Configurar campo" aria-label={`Configurar ${question.label}`}><Pencil className="h-3 w-3"/></button>
                            <button type="button" onClick={()=>moveSelectedFormQuestion(index,-1)} disabled={index===0} className="portal-toolbar-icon-button !h-7 !min-h-7 !w-7 !min-w-7 disabled:opacity-30" title="Mover campo para cima" aria-label={`Mover ${question.label} para cima`}>↑</button>
                            <button type="button" onClick={()=>moveSelectedFormQuestion(index,1)} disabled={index===selectedForm.questions.length-1} className="portal-toolbar-icon-button !h-7 !min-h-7 !w-7 !min-w-7 disabled:opacity-30" title="Mover campo para baixo" aria-label={`Mover ${question.label} para baixo`}>↓</button>
                          </div>
                        </div>

                        <div className="mt-2">
                          {question.fieldType==='textarea'
                            ? <textarea disabled rows={3} className={inputClass} placeholder={question.placeholder||question.helpText||''}/>
                            : question.fieldType==='select'||question.fieldType==='radio'
                              ? <select disabled className={inputClass}><option>{question.options?.[0]||'Selecione uma opção'}</option></select>
                              : question.fieldType==='checkbox'
                                ? <label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" disabled/>Confirmar</label>
                                : <input disabled type={question.fieldType==='date'?'date':question.fieldType==='number'?'number':question.fieldType==='email'?'email':question.fieldType==='file'?'file':'text'} className={inputClass} placeholder={question.placeholder||`Variável: ${question.fieldKey||'não vinculada'}`}/>}
                        </div>

                        {selectedQuestion && <div className="mt-3 rounded-lg border border-[var(--portal-border)] bg-[var(--portal-surface-nested)] p-3"><FormQuestionEditor coreField={selectedForm.id==='form-reserva-aluno'&&REGISTRATION_QUESTIONS.some(field=>field.fieldKey===question.fieldKey)} question={question} index={index} variables={matrixColumns} previousQuestions={selectedForm.questions.slice(0,index)} onChange={updates=>updateSelectedForm({questions:selectedForm.questions.map(item=>item.id===question.id?{...item,...updates}:item)})} onDelete={()=>updateSelectedForm({questions:selectedForm.questions.filter(item=>item.id!==question.id)})}/></div>}
                      </section>;
                    })}
                  </div>

                  <div className="mt-4">
                    {!showFormFieldComposer
                      ? <button type="button" onClick={()=>setShowFormFieldComposer(true)} className="portal-button-secondary inline-flex w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[11px] font-bold"><Plus className="h-3.5 w-3.5"/>Adicionar campo</button>
                      : <section className="rounded-lg border border-slate-300 bg-[var(--portal-surface-card)] p-3">
                          <div className="text-[9px] font-black normal-case tracking-wider text-slate-600">Adicionar campo vinculado a uma variável</div>
                          <div className="mt-2 grid gap-2 md:grid-cols-[1fr_auto]">
                            <select value={newFormFieldVariableId} onChange={event=>setNewFormFieldVariableId(event.target.value)} className={inputClass}>
                              <option value="">Selecione uma variável existente…</option>
                              {matrixColumns.map(variable=><option key={variable.id} value={variable.id}>{variable.label||variable.name}</option>)}
                            </select>
                            <button type="button" onClick={addFormQuestionFromVariable} disabled={!newFormFieldVariableId} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[10px] font-black text-slate-900 disabled:opacity-40">Adicionar</button>
                          </div>
                          <div className="my-2 flex items-center gap-2 text-[9px] font-bold normal-case text-slate-400"><span className="h-px flex-1 bg-slate-300"/><span>ou criar variável</span><span className="h-px flex-1 bg-slate-300"/></div>
                          <div className="grid gap-2 md:grid-cols-[1fr_auto]">
                            <input value={newFormVariableName} onChange={event=>setNewFormVariableName(event.target.value)} className={inputClass} placeholder="Ex.: NOME_DO_CAMPO"/>
                            <button type="button" onClick={()=>void createFormVariable()} className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[10px] font-black text-slate-900">Verificar e criar</button>
                          </div>
                          <p className="mt-2 text-[9px] leading-4 text-slate-500">Antes de criar uma nova variável o Portal procura equivalentes e pede confirmação quando encontrar uma possível duplicidade.</p>
                        </section>}
                  </div>

                  <div className="mt-4">
                    {editingFormPart==='submit'
                      ? <input autoFocus value={selectedFormDesign.submitLabel} onChange={event=>updateSelectedFormDesign({submitLabel:event.target.value})} onBlur={()=>setEditingFormPart(null)} className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-center text-[10px] font-black"/>
                      : <button type="button" onDoubleClick={()=>setEditingFormPart('submit')} className="group flex w-full items-center justify-center gap-2 rounded-lg px-3 py-2 text-[10px] font-black normal-case text-white" style={{backgroundColor:brandKit.primaryColor}} title="Duplo clique para editar o texto do botão"><span>{selectedFormDesign.submitLabel}</span><Pencil className="h-3 w-3 opacity-0 group-hover:opacity-100"/></button>}
                    {editingFormPart==='confirmation'
                      ? <textarea autoFocus rows={2} value={selectedFormDesign.confirmationMessage||''} onChange={event=>updateSelectedFormDesign({confirmationMessage:event.target.value})} onBlur={()=>setEditingFormPart(null)} className="mt-2 w-full rounded-lg border border-slate-300 bg-white p-2 text-center text-[10px] text-slate-700" aria-label="Mensagem após envio"/>
                      : <button type="button" onClick={()=>setEditingFormPart('confirmation')} className="group mt-2 w-full text-center text-[9px] text-slate-500" title="Editar mensagem após envio"><span>{selectedFormDesign.confirmationMessage||'Adicionar mensagem após envio'}</span><Pencil className="ml-1 inline h-3 w-3 opacity-0 group-hover:opacity-100"/></button>}
                  </div>
                  </>}

                </div>
              </article>
            </div>
          </div>
        )}

        {activeTab === 'workflow' && (
          <div className="space-y-3 pb-5" data-portal-workflow-editor="true">
            <WorkflowStageOverview stages={workflowStages} selectedId={selectedWorkflowStage?.id} onSelect={setSelectedWorkflowStageId} onAdd={addWorkflowStage}/>

            {selectedWorkflowStage && (
              <section
                className="overflow-hidden rounded-xl border border-[var(--portal-border)]"
                style={{ backgroundColor: 'var(--portal-surface-panel)' }}
                aria-label={`Configuração da etapa ${selectedWorkflowStageIndex+1}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-300 px-3 py-2.5">
                  <div className="min-w-0">
                    <div className="text-[9px] font-black normal-case tracking-wider text-slate-500">Etapa {selectedWorkflowStageIndex+1}</div>
                    <div className="truncate text-xs font-black text-slate-900">{selectedWorkflowStage.title}</div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <WorkflowStageMoveControls stages={workflowStages} index={selectedWorkflowStageIndex} onMove={direction=>moveWorkflowStage(selectedWorkflowStageIndex,direction)}/>
                    <button type="button" onClick={()=>removeWorkflowStage(selectedWorkflowStage.id)} className="portal-toolbar-icon-button text-rose-700" title="Excluir etapa" aria-label="Excluir etapa"><Trash2 className="h-3.5 w-3.5"/></button>
                  </div>
                </div>

                <div className="grid gap-2 border-b border-slate-300 bg-[var(--portal-surface-card)] p-3 md:grid-cols-2 [&_input]:text-[11px] [&_select]:text-[11px]">
                  <div><label className={labelClass}>Título da etapa</label><input value={selectedWorkflowStage.title} onChange={event=>updateWorkflowStage(selectedWorkflowStage.id,{title:event.target.value})} className={inputClass}/></div>
                  <div><label className={labelClass}>Evento que libera as ações automáticas</label><select value={selectedWorkflowStage.triggerEvent} disabled={selectedWorkflowStage.actions.some(action=>Boolean(nativeWorkflowActivity(action)))} onChange={event=>updateWorkflowStage(selectedWorkflowStage.id,{triggerEvent:event.target.value})} className={inputClass}>{!workflowEvents.some(([event])=>event===selectedWorkflowStage.triggerEvent)&&<option value={selectedWorkflowStage.triggerEvent}>{selectedWorkflowStage.triggerEvent}</option>}{workflowEvents.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></div>
                  <div className="md:col-span-2"><label className={labelClass}>Objetivo da etapa</label><textarea rows={2} value={selectedWorkflowStage.description} onChange={event=>updateWorkflowStage(selectedWorkflowStage.id,{description:event.target.value})} className={`${inputClass} resize-y text-left text-[11px] leading-5`}/></div>
                </div>

                <div className="portal-workflow-stage-divider" aria-hidden="true" />
                <div className="overflow-auto [&_input]:text-center [&_select]:text-center" data-portal-workflow-stage-sheet="true">
                  <table className="w-full min-w-[1000px] border-collapse text-center text-[10px]">
                    <thead>
                      <tr className="text-white" style={{ backgroundColor:'var(--portal-brand-header)' }}>

                        <th className="w-24 border-r border-white/25 px-2 py-2 text-center">Ordem</th>
                        <th className="w-28 border-r border-white/25 px-2 py-2">Tipo</th>
                        <th className="min-w-[220px] border-r border-white/25 px-2 py-2">Item / título</th>
                        <th className="min-w-[210px] border-r border-white/25 px-2 py-2">Destinatários</th>
                        <th className="min-w-[340px] border-r border-white/25 px-2 py-2">Gatilho para execução</th>
                        <th className="w-16 px-2 py-2 text-center">Excluir</th>
                      </tr>
                    </thead>
                    <tbody>
                      {selectedWorkflowRows.map((row)=>{
                        const action=row.action;
                        const native=nativeWorkflowActivity(action);
                        const nativeEmail=native&&'emailId' in native?emailTemplates.find(item=>item.id===native.emailId):undefined;
                        const nativeForm=native&&'formId' in native?formTemplates.find(item=>item.id===native.formId):undefined;
                        const actionIndex=action?selectedWorkflowStage.actions.findIndex(item=>item.id===action.id):-1;

                        const binding=row.type==='doc'?signatureWorkflowBinding(docTemplates.find(item=>`doc:${item.id}`===row.value||item.id===action?.refId)):undefined;
                        return <tr key={action.id} className="border-b border-slate-300" style={{ backgroundColor:'var(--portal-surface-panel)' }}>
                          <td className="border-r border-slate-300 px-2 py-2">
                            {action ? <div className="flex items-center justify-center gap-1"><span className="min-w-5 text-center font-black text-slate-700">{actionIndex+1}</span><button type="button" className="portal-toolbar-icon-button !h-6 !min-h-6 !w-6 !min-w-6" disabled={Boolean(native)||actionIndex===0||Boolean(nativeWorkflowActivity(selectedWorkflowStage.actions[actionIndex-1]||{}))} onClick={()=>moveWorkflowAction(selectedWorkflowStage.id,actionIndex,-1)} aria-label={`Mover ${action.title} para cima`}>↑</button><button type="button" className="portal-toolbar-icon-button !h-6 !min-h-6 !w-6 !min-w-6" disabled={Boolean(native)||actionIndex===selectedWorkflowStage.actions.length-1||Boolean(nativeWorkflowActivity(selectedWorkflowStage.actions[actionIndex+1]||{}))} onClick={()=>moveWorkflowAction(selectedWorkflowStage.id,actionIndex,1)} aria-label={`Mover ${action.title} para baixo`}>↓</button></div> : <span className="block text-center text-slate-400">—</span>}
                          </td>
                          <td className="border-r border-slate-300 px-2 py-2 text-center font-black normal-case text-slate-600">{native?<span>{native.typeLabel}</span>:row.type==='action'?row.detail:<button type="button" className="rounded-lg border border-slate-300 bg-white px-3 py-2 underline underline-offset-2" onClick={()=>openWorkflowItem(row.type==='doc'?'documents':row.type==='email'?'emails':'forms',action.refId||'')} aria-label={`Abrir ${row.detail}: ${action.title}`}>{row.detail}</button>}</td>
                          <td className="border-r border-slate-300 px-2 py-2"><textarea aria-label={`Título da atividade ${actionIndex+1}`} rows={2} disabled={!action||Boolean(binding)} value={action?.title||row.label} onChange={event=>action&&updateWorkflowAction(selectedWorkflowStage.id,action.id,{title:event.target.value})} className={`${inputClass} resize-y text-left leading-4`}/></td>
                          <td className="border-r border-slate-300 px-2 py-2">{native?(nativeEmail?<WorkflowRecipientCell kind="email" template={nativeEmail} onOpen={openWorkflowItem} editor={<WorkflowRecipientEditor kind="email" template={nativeEmail} onEmailChange={(id,patch)=>{setEmailTemplates(previous=>previous.map(item=>item.id===id?{...item,...patch}:item));setIsDirty(true);}} onFormChange={()=>{}} onSignatureChange={()=>{}}/>}/>:nativeForm?<WorkflowRecipientCell kind="form" template={nativeForm} onOpen={openWorkflowItem} editor={<WorkflowRecipientEditor kind="form" template={nativeForm} onEmailChange={()=>{}} onFormChange={(id,roles)=>{setFormTemplates(previous=>previous.map(item=>item.id===id?{...item,recipientRoles:roles}:item));setIsDirty(true);}} onSignatureChange={()=>{}}/>}/>:<div className="text-left text-[10px] leading-4 text-slate-700">{native.audience}</div>):<WorkflowRecipientCell kind={row.type} template={row.type==='doc'?docTemplates.find(item=>item.id===(action?.refId||row.value.split(':',2)[1])):row.type==='form'?formTemplates.find(item=>item.id===(action?.refId||row.value.split(':',2)[1])):row.type==='email'?emailTemplates.find(item=>item.id===(action?.refId||row.value.split(':',2)[1])):undefined} invitationEmail={emailTemplates.find(item=>item.id==='email-convite')} onOpen={openWorkflowItem} editor={<WorkflowRecipientEditor kind={row.type} template={row.type==='doc'?docTemplates.find(item=>item.id===action.refId):row.type==='form'?formTemplates.find(item=>item.id===action.refId):emailTemplates.find(item=>item.id===action.refId)} invitationEmail={emailTemplates.find(item=>item.id==='email-convite')} onEmailChange={(id,patch)=>{setEmailTemplates(previous=>previous.map(item=>item.id===id?{...item,...patch}:item));setIsDirty(true);}} onFormChange={(id,roles)=>{setFormTemplates(previous=>previous.map(item=>item.id===id?{...item,recipientRoles:roles}:item));setIsDirty(true);}} onSignatureChange={(id,roles)=>{setDocTemplates(previous=>previous.map(item=>item.id===id?{...item,signatureRecipientRoles:roles}:item));setDocumentPreview(null);setIsDirty(true);}}/>}/>}</td>
                          <td className="border-r border-slate-300 px-2 py-2">
                            {native?<p className="text-left text-[10px] leading-5 text-slate-700">{native.trigger}</p>:<WorkflowExecutionTriggerControl hasPreviousStage={selectedWorkflowStageIndex>0} stageEvent={selectedWorkflowStage.triggerEvent} value={action.executionEvent} requiredEvent={binding?.event||(action.refId==='email-reserva'?'TCC_CREATED':undefined)} onChange={executionEvent=>updateWorkflowAction(selectedWorkflowStage.id,action.id,{executionEvent})} prerequisite={action.condition?`Requisito preservado: ${matrixColumns.find(item=>normalizeVariableKey(item.name)===action.condition?.fieldKey)?.label||action.condition.fieldKey}${action.condition.operator==='IS_TRUE'?' deve estar autorizado':action.condition.operator==='NOT_EMPTY'?' deve estar preenchido':` (${action.condition.operator}${action.condition.value?': '+action.condition.value:''})`}.`:binding?'O documento exige os dados e as autorizações desta etapa.':row.type==='form'?'O formulário permanece sujeito às permissões e à liberação da etapa.':undefined}/>}

                          </td>
                          <td className="px-2 py-2 text-center">{<button type="button" disabled={Boolean(native)} onClick={()=>deleteWorkflowRow(selectedWorkflowStage.id,row.value,action?.id)} className="portal-toolbar-icon-button !h-6 !min-h-6 !w-6 !min-w-6 text-rose-700" title={native?'Atividade nativa do processo; suas permissões e condições são preservadas.':'Remover item da etapa'} aria-label={`Excluir ${row.label} da etapa`}><Trash2 className="h-3 w-3"/></button>}</td>
                        </tr>;
                      })}
                    {!selectedWorkflowRows.length&&<tr><td colSpan={6} className="p-5 text-slate-600">Nenhuma atividade vinculada a esta etapa. Use Adicionar atividade.</td></tr>}
                    </tbody>
                  </table>
                </div>
                <div className="flex items-center gap-2 border-t border-slate-300 p-3">
                  <Plus className="h-4 w-4 shrink-0" aria-hidden="true"/>
                  <label className="text-xs font-semibold whitespace-nowrap" htmlFor="workflow-add-item">Adicionar atividade</label>
                  <select id="workflow-add-item" value="" className={`${inputClass} max-w-sm`} onChange={event=>{
                    const value=event.target.value;
                    if(value==='new-email'){void createEmailTemplate();}
                    else if(value==='new-form'){void createFormTemplate();}
                    else if(value)addWorkflowAction(selectedWorkflowStage.id,value);
                  }}>
                    <option value="" disabled>Selecione uma atividade para esta etapa</option>
                    <optgroup label="Criar novo"><option value="new-email">Novo e-mail</option><option value="new-form">Novo formulário e campos</option></optgroup>
                    {['doc','email','form','interaction'].map(kind=><optgroup key={kind} label={kind==='doc'?'Documentos e assinaturas':kind==='email'?'E-mails':kind==='interaction'?'Atividades do processo':'Formulários'}>{workflowCatalog.filter(item=>item.type===kind&&!workflowCatalogAction(selectedWorkflowStage,item.value)).map(item=>{const requiredEvent=item.type==='doc'?signatureWorkflowBinding(docTemplates.find(doc=>item.value===`doc:${doc.id}`))?.event:undefined;return <option key={item.value} value={item.value} disabled={Boolean(requiredEvent&&requiredEvent!==selectedWorkflowStage.triggerEvent)}>{item.detail}: {item.label}{requiredEvent&&requiredEvent!==selectedWorkflowStage.triggerEvent?` — etapa ${requiredEvent}`:''}</option>;})}</optgroup>)}
                  </select>
                </div>
              </section>
            )}
          </div>
        )}

        {activeTab==='variables'&&hideTabs&&initialTab==='workflow'&&<SettingsWorkspaceHeaderPortal><button type="button" className="portal-settings-header-pill" onClick={()=>setActiveTab('workflow')}><ChevronLeft className="h-3.5 w-3.5"/>Voltar a Fluxos</button></SettingsWorkspaceHeaderPortal>}
        {activeTab === 'variables' && (
          <div className="space-y-4">
            <div className="portal-studio-variable-maintenance grid gap-2 lg:grid-cols-2">
              <div className={`${panelClass} p-3`}><div className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-[var(--portal-brand-action)]" /><h4 className="text-xs font-black normal-case">Descoberta e consolidação</h4></div><p className="mt-2 text-[11px] leading-relaxed text-slate-600">A varredura cruza modelos do Drive, documentos, assuntos/corpos de e-mail e perguntas dos formulários. Chaves equivalentes são reutilizadas em vez de solicitar a informação novamente.</p><div className="mt-3 flex gap-2"><input value={newVariableKey} onChange={(e) => setNewVariableKey(e.target.value)} className={inputClass} placeholder="Ex.: ALUNO_NOME_COMPLETO" /><button type="button" onClick={handleCreateVariable} className={`${actionClass} shrink-0 border-violet-700 bg-violet-700 text-white`}><Plus className="h-3.5 w-3.5" />Criar</button></div><button type="button" onClick={handleDiscoverVariables} className={`${actionClass} mt-2 w-full border-[#b9cfc2] bg-[#eef4f0] text-[#285f48]`}><RefreshCw className="h-3.5 w-3.5" />Levantar variáveis automaticamente</button></div>
              <div className={`${panelClass} p-3`}><div className="flex items-center gap-2"><Merge className="h-4 w-4 text-emerald-700" /><h4 className="text-xs font-black normal-case">Mesclar sem duplicar requisições</h4></div><div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto]"><select value={mergeSourceId} onChange={(e) => setMergeSourceId(e.target.value)} className={inputClass}><option value="">Variável duplicada</option>{matrixColumns.map((column, cIdx) => <option key={`source-${column.id}-${cIdx}`} value={column.id}>{column.label || column.name}</option>)}</select><div className="self-center text-center text-xs font-black text-slate-400">→</div><select value={mergeTargetId} onChange={(e) => setMergeTargetId(e.target.value)} className={inputClass}><option value="">Variável principal</option>{matrixColumns.map((column, cIdx) => <option key={`target-${column.id}-${cIdx}`} value={column.id}>{column.label || column.name}</option>)}</select><button type="button" onClick={handleMergeVariables} disabled={!mergeSourceId || !mergeTargetId || mergeSourceId === mergeTargetId} className={`${actionClass} border-emerald-800 bg-emerald-800 text-white`}><Merge className="h-3.5 w-3.5" />Mesclar</button></div>{variableMergeImpact && <div className="mt-3 rounded-xl border border-slate-300 bg-slate-50 p-3 text-[10px] leading-relaxed text-slate-900"><div className="flex items-center gap-1.5 font-black normal-case"><CircleAlert className="h-3.5 w-3.5"/>Impacto antes da mescla</div><p className="mt-1">A variável descartada aparece em <strong>{variableMergeImpact.affectedArtifacts.length}</strong> artefato(s): {variableMergeImpact.sourceUsage.documents.length} documento(s), {variableMergeImpact.sourceUsage.emails.length} e-mail(s) e {variableMergeImpact.sourceUsage.forms.length} formulário(s).</p>{variableMergeImpact.affectedArtifacts.length > 0 && <p className="mt-1 break-words text-slate-700">{variableMergeImpact.affectedArtifacts.slice(0, 8).join(' · ')}{variableMergeImpact.affectedArtifacts.length > 8 ? ' …' : ''}</p>}{variableMergeImpact.formatChanges && <p className="mt-1 font-bold text-amber-800">A formatação das duas variáveis difere. Após a mescla prevalece a formatação da variável principal.</p>}</div>}<div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-[10px] leading-relaxed text-amber-900"><strong>Operação auditável:</strong> a chave descartada vira alias da principal e todas as referências em documentos, e-mails, formulários e matriz são reescritas somente após confirmação explícita.</div></div>
            </div>
            {similarVariableSuggestions.length > 0 && <div className={`${panelClass} p-3`}><div className="flex items-center gap-2"><WandSparkles className="h-4 w-4 text-[var(--portal-brand-action)]"/><h4 className="text-xs font-black normal-case">Sugestões inteligentes de normalização</h4></div><p className="mt-2 text-[11px] text-slate-600">O Portal destaca chaves potencialmente duplicadas e mostra a semelhança antes de qualquer mescla. Nada é alterado sem confirmação explícita.</p><div className="mt-3 grid gap-2 md:grid-cols-2">{similarVariableSuggestions.map(({source,target,score,reason})=><button key={`similar-${source.id}-${target.id}`} type="button" onClick={()=>{setMergeSourceId(source.id);setMergeTargetId(target.id);}} className="rounded-xl border border-slate-300 bg-slate-50 p-3 text-left hover:border-violet-400"><div className="flex items-center justify-between gap-2"><strong className="text-[11px] text-slate-900">{source.label||source.name} → {target.label||target.name}</strong><span className="rounded-full bg-white px-2 py-0.5 text-[9px] font-black text-[var(--portal-brand-action)]">{Math.round(score*100)}%</span></div><p className="mt-1 text-[10px] text-slate-700">{reason}</p></button>)}</div></div>}
            <div className="grid gap-4 xl:grid-cols-[.75fr_1.25fr]">
              <div className={`${panelClass} max-h-[620px] overflow-y-auto p-2`}><div className="sticky top-0 z-10 bg-white p-2"><div className="text-[10px] font-black normal-case text-slate-500">{matrixColumns.length} variáveis registradas</div></div>{matrixColumns.map((column, cIdx) => { const usage = getVariableUsage([column.id, column.name, ...(column.aliases || [])], { matrixColumns, matrixRows, docTemplates, emailTemplates, formTemplates }); const count = usage.documents.length + usage.emails.length + usage.forms.length; return <button key={`varbtn-${column.id}-${cIdx}`} type="button" onClick={() => setSelectedVariableId(column.id)} className={`mb-1 w-full rounded-xl border p-3 text-left transition ${selectedVariable?.id === column.id ? 'border-[var(--portal-brand-action)] bg-[#eef4f0] shadow-sm' : 'border-slate-200 bg-white hover:bg-slate-50'}`}><div className="flex items-center justify-between gap-2"><div className="truncate text-xs font-black text-slate-900">{column.label || column.name}</div><span className="rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-bold text-slate-600">{count} usos</span></div><code className="mt-1 block truncate text-[9px] text-[var(--portal-brand-action)]">&lt;&lt;{normalizeVariableKey(column.name)}&gt;&gt;</code></button>; })}</div>
              {selectedVariable && variableDraft && <div className={`${panelClass} space-y-4 p-4`}>
                <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Variable className="h-4 w-4 text-[var(--portal-brand-action)]" /><h4 className="text-xs font-black normal-case">Definição da variável</h4></div><button type="button" onClick={deleteSelectedVariable} aria-label="Excluir variável selecionada" className="rounded-lg border border-rose-200 bg-rose-50 p-2 text-rose-700"><Trash2 className="h-3.5 w-3.5" /></button></div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div><label className={labelClass}>Chave técnica</label><input value={variableDraft.name} onChange={(e) => setVariableDraft({ ...variableDraft, name: e.target.value })} className={`${inputClass} font-mono`} /></div>
                  <div><label className={labelClass}>Nome legível</label><input value={variableDraft.label || ''} onChange={(e) => setVariableDraft({ ...variableDraft, label: e.target.value })} className={inputClass} /></div>
                  <div><label className={labelClass}>Tipo de dado</label><select value={variableDraft.dataType || 'text'} onChange={(e) => setVariableDraft({ ...variableDraft, dataType: e.target.value as MatrixColumn['dataType'] })} className={inputClass}>{['text', 'date', 'email', 'number', 'url'].map((type) => <option key={type}>{type}</option>)}</select></div>
                  <div><label className={labelClass}>Aliases (separados por vírgula)</label><input value={(variableDraft.aliases || []).join(', ')} onChange={(e) => setVariableDraft({ ...variableDraft, aliases: e.target.value.split(',').map((value) => value.trim()).filter(Boolean) })} className={inputClass} /></div>
                </div>
                <div><label className={labelClass}>Descrição e regra de preenchimento</label><textarea rows={2} value={variableDraft.description || ''} onChange={(e) => setVariableDraft({ ...variableDraft, description: e.target.value })} className={inputClass} /></div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[10px] font-bold"><input type="checkbox" checked={!!variableDraft.format?.bold} onChange={(e) => setVariableDraft({ ...variableDraft, format: { ...variableDraft.format, bold: e.target.checked } })} />Negrito</label>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-[10px] font-bold"><input type="checkbox" checked={!!variableDraft.format?.italic} onChange={(e) => setVariableDraft({ ...variableDraft, format: { ...variableDraft.format, italic: e.target.checked } })} />Itálico</label>
                  <label className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2 text-[10px] font-bold"><input type="color" value={variableDraft.format?.color || brandKit.primaryColor} onChange={(e) => setVariableDraft({ ...variableDraft, format: { ...variableDraft.format, color: e.target.value } })} className="h-8 w-10" />Cor no modelo</label>
                </div>
                <button type="button" onClick={() => updateVariableAndPropagate(variableDraft)} className={`${actionClass} border-[var(--portal-brand-action-border)] bg-[var(--portal-brand-action)] text-white hover:bg-[var(--portal-brand-action-border)]`}><Save className="h-3.5 w-3.5" />Salvar e propagar variável</button>
                <div className="grid gap-3 sm:grid-cols-3">{([['Documentos', variableUsage.documents], ['E-mails', variableUsage.emails], ['Formulários', variableUsage.forms]] as const).map(([label, items]) => <div key={label} className="rounded-xl border border-slate-200 bg-slate-50 p-3"><div className="text-[9px] font-black normal-case text-slate-500">{label} • {items.length}</div><div className="mt-2 space-y-1">{items.length ? items.map((item) => <div key={item} className="truncate text-[10px] font-bold text-slate-700">• {item}</div>) : <div className="text-[10px] text-slate-400">Nenhum uso</div>}</div></div>)}</div>
              </div>}
            </div>
          </div>
        )}

        {activeTab === 'audit' && (
          <div className="space-y-4"><div className="grid gap-3 sm:grid-cols-3"><div className={`${panelClass} p-3`}><FileClock className="h-4 w-4 text-slate-600" /><div className="mt-2 text-xl font-black">{auditTrail.length}</div><div className="text-[9px] font-black normal-case text-slate-500">eventos registrados</div></div><div className={`${panelClass} p-3`}><Merge className="h-4 w-4 text-[var(--portal-brand-action)]" /><div className="mt-2 text-xl font-black">{auditTrail.filter((item) => item.action === 'VARIABLE_MERGED').length}</div><div className="text-[9px] font-black normal-case text-slate-500">mesclas de variável</div></div><div className={`${panelClass} p-3`}><Cloud className="h-4 w-4 text-emerald-700" /><div className="mt-2 text-xl font-black">{auditTrail.filter((item) => item.entityType === 'drive').length}</div><div className="text-[9px] font-black normal-case text-slate-500">operações no Drive</div></div></div><div className={`${panelClass} overflow-hidden`}><div className="border-b border-slate-200 bg-slate-50 px-4 py-3"><h4 className="text-xs font-black normal-case text-slate-900">Registro imutável de alterações do estúdio</h4><p className="mt-1 text-[10px] text-slate-500">Cada evento registra autor, data, entidade e artefatos atingidos. O histórico é publicado junto com a configuração central.</p></div><div className="max-h-[620px] overflow-auto"><table className="w-full border-collapse text-left"><thead className="sticky top-0 z-10 bg-slate-100 text-[9px] font-black normal-case text-slate-600"><tr><th className="p-3">Data</th><th className="p-3">Ação</th><th className="p-3">Descrição</th><th className="p-3">Autor</th><th className="p-3">Impacto</th></tr></thead><tbody className="divide-y divide-slate-100">{auditTrail.map((entry) => <tr key={entry.id} className="bg-white text-[10px]"><td className="whitespace-nowrap p-3 text-slate-500">{formatDateTimeWithWeekday(entry.timestamp)}</td><td className="p-3"><span className="rounded-full bg-slate-100 px-2 py-1 font-black text-slate-700">{formatAuditAction(entry.action)}</span></td><td className="max-w-md p-3 font-medium text-slate-700">{entry.description}</td><td className="p-3 text-slate-500">{entry.actorEmail}</td><td className="p-3 font-bold text-slate-600">{entry.affectedArtifacts?.length || 0} artefato(s)</td></tr>)}{auditTrail.length === 0 && <tr><td colSpan={5} className="p-10 text-center text-xs text-slate-400">O primeiro salvamento ou sincronização iniciará o histórico.</td></tr>}</tbody></table></div></div></div>
        )}
        </div>
      </div>
    </div>
  );
};
