import React, { useEffect, useMemo, useRef, useState } from 'react';
import {ClipboardCheck, FileText, LoaderCircle, LockKeyhole} from 'lucide-react';
import type { ProcessData, ProcessDocument } from '../types';
import type { RegistrationAnswers } from '../types/operationalConfig';
import { apiClient, ApiRequestError } from '../services/apiClient';
import { acceptEvaluationAnswers, evaluationQuestions, standardEvaluationOpinion, evaluationOutcomeLabel, conceptRegistrationBlocker, evaluationReviewRows } from '../utils/evaluationForm';
import { evaluateStudioCondition } from '../utils/courseStudioValidator';
import {recoverEvaluationDocument} from '../utils/evaluationDraftModel';
import {ATA_CLOSING_PHRASE, ATA_NARRATIVE_LIMITS, acceptAtaNarrative, type AtaNarrative} from '../utils/ataEditorialWording';
import {processDataReviewBlocker} from '../utils/processDataReview';

const DocumentFilePreview=React.lazy(()=>import('./DocumentFilePreview').then(module=>({default:module.DocumentFilePreview})));
const ProcessDataReviewModal=React.lazy(()=>import('./ProcessDataReviewModal').then(module=>({default:module.ProcessDataReviewModal})));

interface EvaluationDraft {
  processId: string;
  dataRevision: number;
  answers: RegistrationAnswers;
  confirmed: boolean;
  savedAt: string;
  documentText?: string;
  ataNarrative?: AtaNarrative;
  modelFingerprint?: string;
  documentTextReset?: boolean;
}

function draftKey(processId: string) {
  return `portal_tcc_evaluation_draft_v1:${processId}`;
}

function readDraft(process: ProcessData): EvaluationDraft | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const parsed = JSON.parse(sessionStorage.getItem(draftKey(process.id)) || 'null') as EvaluationDraft | null;
    if (!parsed || parsed.processId !== process.id || parsed.dataRevision !== process.dataRevision) return null;
    return parsed;
  } catch { return null; }
}

function writeDraft(process: ProcessData, answers: RegistrationAnswers, confirmed: boolean, modelFingerprint?:string, ataNarrative?:AtaNarrative) {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(draftKey(process.id), JSON.stringify({
      processId: process.id,
      dataRevision: process.dataRevision,
      answers,
      ataNarrative,
      confirmed,
      modelFingerprint,
      savedAt: new Date().toISOString(),
    } satisfies EvaluationDraft));
  } catch { /* rascunho auxiliar; o envio final continua no servidor */ }
}

function clearDraft(processId: string) {
  if (typeof sessionStorage === 'undefined') return;
  try { sessionStorage.removeItem(draftKey(processId)); } catch { /* noop */ }
}

export function AdvisorEvaluationPanel({ publicReadOnly = false, process, canEvaluate, canReviewData=false, canChangeAdvisorEmail=false, onDataReviewed, onEditingChange, canReopen, reopening=false, onReopen, onUpdated }: {
  publicReadOnly?: boolean; process: ProcessData; canEvaluate: boolean; canReviewData?:boolean; canChangeAdvisorEmail?:boolean; onDataReviewed?:(updated:ProcessData)=>void; onEditingChange?:(editing:boolean)=>void; canReopen: boolean; reopening?:boolean; onReopen: () => void; onUpdated: (recorded: ProcessData, documents?: ProcessDocument[], recovered?:boolean) => void;
}) {
  const [reviewingData,setReviewingData]=useState(false);
  const closeDataReview=()=>{setReviewingData(false);onEditingChange?.(false);};
  const [schema, setSchema] = useState<Awaited<ReturnType<typeof apiClient.getEvaluationForm>> | null>(null);
  const initialDraft = useMemo(() => readDraft(process), [process.id, process.dataRevision]);
  const [answers, setAnswers] = useState<RegistrationAnswers>(initialDraft?.answers || {});
  const [confirmed, setConfirmed] = useState(Boolean(initialDraft?.confirmed));
  const signatureProvider='ASTEN' as const;
  const [editingDocument,setEditingDocument]=useState(false);
  const [opinionEdit,setOpinionEdit]=useState('');
  const [narrativeEdit,setNarrativeEdit]=useState<AtaNarrative>(initialDraft?.ataNarrative||{});
  const [ataNarrative,setAtaNarrative]=useState<AtaNarrative|undefined>(initialDraft?.ataNarrative);
  const [preview,setPreview]=useState<{url:string;token:string;fingerprint:string;revision:number;closingWordingAvailable?:boolean}|null>(null);
  const [previewLoaded,setPreviewLoaded]=useState(false);
  const closePreview=()=>{
    if(preview?.url.startsWith('blob:'))URL.revokeObjectURL(preview.url);
    setPreview(null);setPreviewLoaded(false);setEditingDocument(false);
  };
  const openDataReview=()=>{
    if(editingDocument){
      const draft={...answers,PARECER:opinionEdit};
      setAnswers(draft);
      let savedNarrative=ataNarrative;
      try{savedNarrative=acceptAtaNarrative(narrativeEdit);setAtaNarrative(savedNarrative);}catch{/* Preserve the last valid text in the draft. */}
      writeDraft(process,draft,confirmed,schema?.ataModelFingerprint,savedNarrative);
    }
    closePreview();setError('');setReviewingData(true);onEditingChange?.(true);
  };
  const [busy, setBusy] = useState(false);
  const [preparingSignature, setPreparingSignature] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState(initialDraft ? 'Rascunho recuperado automaticamente após a atualização da página.' : '');
  const releaseBlocker = conceptRegistrationBlocker(process);
  const released = releaseBlocker === undefined;
  const canFillConcept = canEvaluate && released && process.avaliacao?.status !== 'CONCLUIDO';
  const canOpenDataReview=canFillConcept&&canReviewData&&!publicReadOnly&&!process.legacyRecord&&!processDataReviewBlocker(process,[]);
  const [schemaRetry, setSchemaRetry] = useState(0);
  const [draftSavedAt, setDraftSavedAt] = useState(initialDraft?.savedAt || '');
  const [serverSavedAt,setServerSavedAt]=useState('');
  const [autosaveRetry,setAutosaveRetry]=useState(0);
  const [draftLoaded,setDraftLoaded]=useState(false);
  const saveInFlight=useRef(false);
  const savePending=useRef(false);
  const savedServerFingerprint=useRef('');
  const attemptedFinalization=useRef('');
  const finalizeInFlight=useRef(false);
  const fingerprint=JSON.stringify(answers);
  const reviewFingerprint=JSON.stringify([answers,ataNarrative]);
  const draftFingerprint=reviewFingerprint;

  useEffect(() => {
    let active=true;
    const controller=new AbortController();
    const restored=readDraft(process);
    setDraftLoaded(false);
    savedServerFingerprint.current='';
    attemptedFinalization.current='';
    setConfirmed(Boolean(restored?.confirmed));
    setAnswers(restored?.answers||{});
    setAtaNarrative(restored?.ataNarrative);
    setNarrativeEdit(restored?.ataNarrative||{});
    setDraftSavedAt(restored?.savedAt||'');
    setServerSavedAt('');
    setSchema(null);
    setError('');
    if(restored)setNotice('Rascunho local recuperado; verificando versão do servidor.');
    if(!canFillConcept){setDraftLoaded(true);return()=>{active=false;};}
    void apiClient.getEvaluationForm(process.id,controller.signal).then(value=>{
      if(!active)return;
      const {draft}=value;
      const modelFingerprint=value.ataModelFingerprint||'';
      const serverDraft=draft?.dataRevision===process.dataRevision?draft:null;
      const localIsNewer=restored&&(!serverDraft||Date.parse(restored.savedAt)>Date.parse(serverDraft.savedAt));
      const recovered=recoverEvaluationDocument(localIsNewer?restored:serverDraft||restored,modelFingerprint);
      if(recovered){
        setAnswers(recovered.answers);setDraftSavedAt(recovered.savedAt);
        setAtaNarrative(recovered.ataNarrative);setNarrativeEdit(recovered.ataNarrative||{});
        if(recovered.documentTextReset)setNotice('O conceito e o parecer foram recuperados. Confira o encerramento na nova prévia da ata.');
      }
      const saved=serverDraft?recoverEvaluationDocument(serverDraft,modelFingerprint):null;
      savedServerFingerprint.current=JSON.stringify([saved?.answers||{},saved?.ataNarrative]);
      if(serverDraft)setServerSavedAt(serverDraft.savedAt);
      setSchema(value);
    }).catch(error=>{if(active)setError(error instanceof Error?error.message:'Não foi possível carregar o formulário de conceito e ata.');}).finally(()=>{if(active)setDraftLoaded(true);});
    return()=>{active=false;controller.abort();};
  },[process.id,process.dataRevision,canFillConcept,schemaRetry]);

  useEffect(() => {
    if (!draftLoaded || !schema || !canFillConcept) return;
    writeDraft(process, answers, confirmed,schema.ataModelFingerprint,ataNarrative);
    setDraftSavedAt(new Date().toISOString());
  }, [answers, ataNarrative, confirmed, canFillConcept, process.id, process.dataRevision,draftLoaded,schema]);

  useEffect(()=>{
    if(reviewingData||!draftLoaded||!canFillConcept||!schema||draftFingerprint===savedServerFingerprint.current)return;
    const timer=window.setTimeout(()=>{
      if(saveInFlight.current){savePending.current=true;return;}
      saveInFlight.current=true;
      const sentFingerprint=draftFingerprint;
      void apiClient.saveEvaluationDraft(process.id,answers,process.dataRevision,ataNarrative,schema.ataModelFingerprint).then(saved=>{
        savedServerFingerprint.current=sentFingerprint;setServerSavedAt(saved.savedAt);setError('');
      }).catch(e=>setError(e instanceof Error?e.message:'Não foi possível salvar o rascunho de conceito e ata.')).finally(()=>{
        saveInFlight.current=false;
        if(savePending.current){savePending.current=false;setAutosaveRetry(n=>n+1);}
      });
    },30000);
    return()=>window.clearTimeout(timer);
  },[answers,ataNarrative,draftFingerprint,canFillConcept,schema,process.id,process.dataRevision,autosaveRetry,draftLoaded,reviewingData]);

  const studio = schema?.studio;
  const fields = evaluationQuestions(studio);
  const outcomeOptions = schema?.outcomes || [];
  const values = { ...answers };
  const standardOpinion = () => {
    const selected = outcomeOptions.find((option) => option.code === answers.RESULTADO);
    if(!selected){setError('Selecione o resultado deliberado pela banca antes de inserir o texto-padrão.');return '';}
    return standardEvaluationOpinion(selected, Math.random, String(answers.PARECER||''));
  };
  const requireCoadvisorAttendance=()=>{
    if(process.coorientador && !['Sim','Não'].includes(String(answers.COORIENTADOR_PRESENTE||'')))throw new Error('Informe se o coorientador participou da sessão de defesa.');
  };
  const submit = async () => {
    if(!canFillConcept||finalizeInFlight.current)return;
    setError(''); setNotice('');
    if (!schema) { setError('Aguarde o carregamento do formulário.'); return; }
    if(!preview||preview.revision!==process.dataRevision||preview.fingerprint!==reviewFingerprint){setError('Os dados do TCC mudaram. Volte à ficha e gere a prévia atualizada antes de registrar.');return;}
    finalizeInFlight.current=true;
    setPreparingSignature(true);
    setBusy(true);
    try {
      requireCoadvisorAttendance();
      const data = acceptEvaluationAnswers({ resultadoCode: answers.RESULTADO, parecer: answers.PARECER, answers }, outcomeOptions, studio);
      const response = await apiClient.submitEvaluation(process.id,{
        ...data,ataNarrative,signatureProvider,previewToken:preview.token,dataConfirmed: true,
        expectedDataRevision:process.dataRevision,expectedSchemaRevision:Number(studio?.revision||0),
      });
      clearDraft(process.id);
      setDraftSavedAt('');
      setServerSavedAt('');
      setNotice(response.workflowPending ? 'Conceito e ata registrados. Há ações posteriores pendentes.' : 'Conceito e ata registrados.');
      closePreview();
      onUpdated(response,response.documents);
    } catch (e) {
      const uncertain=!(e instanceof ApiRequestError)||e.status===0||e.status>=500||e.code==='EVALUATION_ALREADY_SUBMITTED';
      const current=uncertain?await apiClient.getProcessById(process.id).catch(()=>undefined):undefined;
      if(current?.avaliacao.status==='CONCLUIDO'&&current.avaliacao.dataReview?.sourceDataRevision===process.dataRevision){
        clearDraft(process.id);
        setNotice('Já existe uma ata registrada para esta defesa. Confira a versão em Documentos administrativos.');
        closePreview();
        onUpdated(current,undefined,true);
      }else setError(e instanceof Error ? e.message : 'Não foi possível registrar o conceito e a ata.');
    }
    finally { finalizeInFlight.current=false;setPreparingSignature(false);setBusy(false); }
  };
  const viewAta=async(applyEdits=false)=>{
    if(!canFillConcept||!schema)return;
    setBusy(true);setError('');
    try{
      requireCoadvisorAttendance();
      const nextAnswers=applyEdits?{...answers,PARECER:opinionEdit}:answers;
      const nextNarrative=applyEdits?acceptAtaNarrative(narrativeEdit):ataNarrative;
      const data=acceptEvaluationAnswers({resultadoCode:nextAnswers.RESULTADO,parecer:nextAnswers.PARECER,answers:nextAnswers},outcomeOptions,studio);
      const result=await apiClient.previewEvaluation(process.id,{
        ...data,ataNarrative:nextNarrative,signatureProvider,
        expectedDataRevision:process.dataRevision,expectedSchemaRevision:Number(studio?.revision||0),
      });
      const url=result.downloadUrl||URL.createObjectURL(new Blob([Uint8Array.from(atob(result.contentBase64||''),c=>c.charCodeAt(0))],{type:'application/pdf'}));
      setPreview(previous=>{
        if(previous?.url.startsWith('blob:'))URL.revokeObjectURL(previous.url);
        return {url,token:result.previewToken,fingerprint:JSON.stringify([nextAnswers,nextNarrative]),revision:process.dataRevision,closingWordingAvailable:result.closingWordingAvailable};
      });
      setAnswers(nextAnswers);
      setAtaNarrative(nextNarrative);
      if(applyEdits)setNarrativeEdit(nextNarrative||{});
      setPreviewLoaded(false);
      setEditingDocument(false);
    }catch(error){setError(error instanceof Error?error.message:'Não foi possível visualizar a ata.');}
    finally{setBusy(false);}
  };
  const editConcept=()=>{
    if(editingDocument){
      setAnswers(current=>({...current,PARECER:opinionEdit}));
    }
    closePreview();setError('');
    window.requestAnimationFrame(()=>document.getElementById('evaluation-RESULTADO')?.focus());
  };

  const signatureFeedback = <div role="status" aria-live="polite" aria-atomic="true" className="flex items-center gap-3 rounded-lg border border-slate-300 bg-slate-100 p-3 text-sm text-slate-800">
    <LoaderCircle aria-hidden="true" className="h-5 w-5 shrink-0 animate-spin motion-reduce:animate-none text-[var(--portal-brand-header)]"/>
    <div><p className="font-semibold">Registrando conceito e ata…</p><p>Aguarde a confirmação nesta tela. Isso pode levar alguns instantes.</p></div>
  </div>;

  return <section id="evaluation-section" className="space-y-3" aria-labelledby="evaluation-title">
    <h2 id="evaluation-title" className="sr-only">Conceito e Ata</h2>
    {preparingSignature&&!preview&&signatureFeedback}
    {process.avaliacao?.status==='CONCLUIDO'&&canReopen&&<button type="button" className="portal-action m-4" onClick={onReopen} disabled={reopening} aria-busy={reopening}>{reopening?'Reabrindo conceito e ata…':'Reabrir conceito e ata'}</button>}
    <div className="portal-card space-y-5 p-4 sm:p-5">
      {canFillConcept&&<p role="note" className="mx-auto w-fit max-w-full rounded-lg border border-red-300 bg-red-50 p-3 text-center text-sm font-semibold text-red-800">A avaliação e o lançamento de notas e frequência devem ser feitos no <a className="font-bold underline text-red-800" href="https://professor.ufes.br/" target="_blank" rel="noopener noreferrer">Portal do Professor</a>.</p>}
      {canOpenDataReview&&<aside className="portal-instruction grid w-full gap-2.5 px-4 py-3 text-sm leading-snug md:grid-cols-[minmax(0,1fr)_auto] md:items-center md:gap-4">
        <div className="min-w-0 text-left">
          <p className="font-semibold">Última oportunidade para corrigir os dados antes de registrar a ata.</p>
          <p>Confira os dados do trabalho, dos participantes, da data, do horário e do local. O e-mail do orientador só pode ser alterado pelo administrador.</p>
        </div>
        <button type="button" className="portal-action justify-self-end" disabled={busy} onClick={openDataReview}><ClipboardCheck className="mr-2 h-4 w-4 shrink-0" aria-hidden="true"/>Verificar dados do processo</button>
      </aside>}
      {error && <p role="alert" className="portal-error">{error}<button type="button" onClick={()=>{if(!schema)setSchemaRetry(n=>n+1);else{attemptedFinalization.current='';setAutosaveRetry(n=>n+1);}}} className="ml-2 rounded-full border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900">Tentar novamente</button></p>}
      {publicReadOnly && !process.legacyRecord && process.avaliacao?.status === 'CONCLUIDO' && !process.avaliacao.resultadoCode
        ? <p role="status" className="text-center text-sm">Conceito e ata ainda não disponíveis.</p>
        : process.avaliacao?.status === 'CONCLUIDO' || process.legacyRecord ? <>
        <dl className="grid gap-4 sm:grid-cols-2"><div><dt>Conceito</dt><dd className="font-semibold">{process.avaliacao.resultadoLabel || process.avaliacao.resultadoCode || 'Não informado'}</dd></div>{!publicReadOnly&&<div><dt>Responsável pelo registro</dt><dd>{process.avaliacao.submittedBy}</dd></div>}</dl>
        <p className="whitespace-pre-wrap">{process.avaliacao.parecer || (process.legacyRecord ? 'Parecer não informado no acervo importado.' : '')}</p>

      </> : !canFillConcept ? !released && canEvaluate
        ? <p role="status" className="mx-auto w-fit max-w-full text-center text-sm">{releaseBlocker}</p>
        : <p role="status" className="text-center text-sm">{released ? 'Conceito e ata ainda não registrados.' : 'Conceito e ata ainda não disponíveis.'}</p>
        : !schema ? !error && <p role="status">Carregando o formulário do orientador…</p> : <div className="space-y-5">



        {!process.defesa.invitationSentAt&&<p role="note" className="text-sm text-slate-600">O envio do convite à banca ainda não consta no processo. Você pode seguir com Conceito e Ata.</p>}
        <fieldset disabled={busy} className="grid gap-5 sm:grid-cols-2">
          <legend className="sr-only">Conceito e parecer da defesa</legend>
          {[...fields.filter(field=>field.fieldKey==='RESULTADO'),...fields.filter(field=>field.fieldKey!=='RESULTADO'&&field.fieldKey!=='COORIENTADOR_PRESENTE')].filter(field=>evaluateStudioCondition(field.visibleWhen,values)).map(field => {
            const key = field.fieldKey, value = answers[key] ?? '';
            const id = `evaluation-${key}`;
            const common = { id, className: 'portal-input', required: Boolean(field.required), 'aria-describedby': field.helpText ? `${id}-help` : undefined };
            return <React.Fragment key={key}><label htmlFor={id} className={`block ${field.fieldType === 'textarea' ? 'sm:col-span-2' : ''}`}><span className="mb-2 block font-semibold">{field.label}{field.required ? ' *' : ''}</span>
              {key === 'RESULTADO' ? <select {...common} value={String(value)} onChange={e => setAnswers(a => ({ ...a, [key]: e.target.value }))}><option value="">Selecione o resultado…</option>{outcomeOptions.map(o => <option key={o.code} value={o.code}>{evaluationOutcomeLabel(o)}</option>)}</select>
                : key === 'PARECER' ? <div><div className="relative"><textarea {...common} style={{paddingBottom:42}} rows={6} maxLength={field.validation?.maxLength || 10000} value={String(value)} onChange={e => setAnswers(a => ({ ...a, [key]: e.target.value }))} /><button type="button" className="portal-evaluation-standard-opinion absolute bottom-3 right-3" onClick={() => {const opinion=standardOpinion();if(opinion)setAnswers(a => ({ ...a, PARECER:opinion }));}}>Gerar rascunho de parecer</button></div><p className="mt-2 text-xs leading-5 text-slate-600">Texto-base revisável: confira se cada afirmação corresponde ao trabalho e à defesa. Se quiser, acrescente as considerações da banca ao final.</p></div>
                : field.fieldType === 'textarea' ? <textarea {...common} rows={5} maxLength={field.validation?.maxLength || 10000} value={String(value)} onChange={e => setAnswers(a => ({ ...a, [key]: e.target.value }))} />
                : field.fieldType === 'checkbox' ? <input {...common} className="h-5 w-5" type="checkbox" checked={value === true} onChange={e => setAnswers(a => ({ ...a, [key]: e.target.checked }))} />
                : ['select', 'radio'].includes(field.fieldType) ? <select {...common} value={String(value)} onChange={e => setAnswers(a => ({ ...a, [key]: e.target.value }))}><option value="">Selecione…</option>{field.options?.map(o => <option key={o}>{o}</option>)}</select>
                : <input {...common} type={['number', 'date', 'email'].includes(field.fieldType) ? field.fieldType : 'text'} maxLength={field.validation?.maxLength || 1000} value={String(value)} onChange={e => setAnswers(a => ({ ...a, [key]: e.target.value }))} />}
              {field.helpText && <span id={`${id}-help`} className="mt-1 block text-sm">{field.helpText}</span>}
            </label>{key==='RESULTADO'&&process.coorientador&&<label className="block"><span className="mb-2 block font-semibold">O coorientador participou da sessão de defesa? *</span><select className="portal-input" value={String(answers.COORIENTADOR_PRESENTE||'')} onChange={event=>setAnswers(current=>({...current,COORIENTADOR_PRESENTE:event.target.value}))}><option value="">Selecione…</option><option value="Sim">Sim</option><option value="Não">Não</option></select><span className="mt-1 block text-sm">Se participou, o coorientador também assinará a ata.</span></label>}</React.Fragment>;
          })}
        </fieldset>
        <button type="button" className="portal-action portal-action-primary" disabled={busy} onClick={()=>void viewAta()}>{busy?'Preparando Ata…':'Visualizar ata'}</button>

      </div>}
    </div>
    {reviewingData&&canOpenDataReview&&<React.Suspense fallback={<p role="status">Abrindo a conferência dos dados…</p>}><ProcessDataReviewModal process={process} canChangeAdvisorEmail={canChangeAdvisorEmail} onClose={closeDataReview} onSaved={saved=>{
      // Preserve the unfinished opinion, but invalidate a preview made from old names or dates.
      writeDraft(saved,answers,false,schema?.ataModelFingerprint,ataNarrative);
      closePreview();closeDataReview();onDataReviewed?.(saved);setNotice('Dados salvos. Use “Visualizar ata” para gerar a versão atualizada.');
    }}/></React.Suspense>}
    {preview&&<div className="portal-modal-backdrop fixed inset-0 z-[1000012] flex items-center justify-center p-4" onMouseDown={event=>{if(event.currentTarget===event.target&&!busy&&!editingDocument)closePreview();}}>
      <div role="dialog" aria-modal="true" aria-label="Conferir Ata da defesa" style={preparingSignature?{cursor:'wait'}:undefined} className="flex h-full max-h-screen w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white">
        <header className="portal-modal-header"><FileText className="h-5 w-5"/><h2>{editingDocument?'Corrigir redação da ata':'Conferir ata da defesa'}</h2></header>
        <div className={`grid min-h-0 flex-1 overflow-hidden ${editingDocument?'grid-rows-[minmax(0,1fr)_minmax(0,1fr)] md:grid-cols-[minmax(0,1fr)_minmax(20rem,38%)] md:grid-rows-1':'grid-cols-1'}`}>
          <React.Suspense fallback={<p>Carregando ata…</p>}><DocumentFilePreview url={preview.url} format="pdf" label="Ata da defesa" onLoaded={()=>setPreviewLoaded(true)}/></React.Suspense>
          {editingDocument&&<div className="space-y-4 overflow-auto border-t bg-white p-4 md:border-l md:border-t-0">
            <label className="block">
              <span className="font-semibold">Texto antes do parecer</span>
              <textarea className="portal-input mt-1 w-full" rows={2} maxLength={ATA_NARRATIVE_LIMITS.beforeOpinion} disabled={busy}
                value={narrativeEdit.beforeOpinion||''} onChange={event=>setNarrativeEdit(current=>({...current,beforeOpinion:event.target.value}))}/>
            </label>
            <label className="block font-semibold" htmlFor="ata-opinion-edit">Parecer da banca</label>
            <textarea id="ata-opinion-edit" className="portal-input w-full" rows={7} maxLength={10000} disabled={busy} value={opinionEdit} onChange={event=>setOpinionEdit(event.target.value)}/>
            <label className="block">
              <span className="font-semibold">Texto após o parecer</span>
              <textarea className="portal-input mt-1 w-full" rows={2} maxLength={ATA_NARRATIVE_LIMITS.afterOpinion} disabled={busy}
                value={narrativeEdit.afterOpinion||''} onChange={event=>setNarrativeEdit(current=>({...current,afterOpinion:event.target.value}))}/>
            </label>
            {preview.closingWordingAvailable&&<label className="block">
              <span className="font-semibold">Frase de encerramento</span>
              <input className="portal-input mt-1 w-full" maxLength={ATA_NARRATIVE_LIMITS.closingPhrase} disabled={busy}
                value={narrativeEdit.closingPhrase??ATA_CLOSING_PHRASE} onChange={event=>setNarrativeEdit(current=>({...current,closingPhrase:event.target.value}))}/>
            </label>}
            <section className="rounded-lg border border-slate-300 bg-slate-100 p-3 text-sm" aria-labelledby="ata-protected-heading">
              <h3 className="flex items-center gap-2 font-semibold" id="ata-protected-heading"><LockKeyhole className="h-4 w-4" aria-hidden="true"/>Dados bloqueados na ata</h3>
              <p className="mt-1" id="ata-protected-help">Corrija os dados em “Verificar dados do processo”. O resultado e a presença do coorientador são corrigidos em “Conceito e Ata”.</p>
              <dl className="mt-2 space-y-2" aria-describedby="ata-protected-help">
                <div title="Para corrigir, volte a Conceito da defesa.">
                  <dt className="font-semibold">Conceito da defesa</dt>
                  <dd>{outcomeOptions.find(option=>option.code===answers.RESULTADO)?.label}</dd>
                </div>
                {evaluationReviewRows(process,studio).map(([label,value],index)=><div key={index} title="Para corrigir, abra Verificar dados do processo.">
                  <dt className="font-semibold">{label}</dt><dd className="break-words">{value}</dd>
                </div>)}
                <div title="Os blocos de assinatura são gerados com os participantes cadastrados e a presença informada.">
                  <dt className="font-semibold">Assinaturas</dt><dd>Preenchidas pelo Portal com os participantes da defesa.</dd>
                </div>
              </dl>
            </section>
          </div>}
        </div>
        <div className="space-y-3 border-t p-4">
          {preparingSignature&&signatureFeedback}
          <div className="flex flex-wrap items-center gap-2">
            {canOpenDataReview&&<button type="button" className="portal-action" disabled={busy} onClick={openDataReview}>Verificar dados do processo</button>}
            <button type="button" className="portal-action" disabled={busy} onClick={editConcept}>Voltar a Conceito e Ata</button>
            {editingDocument?<button type="button" className="portal-action portal-action-primary" disabled={busy} onClick={()=>void viewAta(true)}>{busy?'Gerando ata…':'Aplicar redação à prévia'}</button>
              :<>
                <button type="button" className="portal-action" disabled={busy||!previewLoaded} onClick={()=>{
                  setOpinionEdit(String(answers.PARECER||''));setEditingDocument(true);
                }}>Corrigir redação</button>
                <button type="button" className="portal-action portal-action-primary" aria-busy={preparingSignature} disabled={busy||!previewLoaded} onClick={()=>void submit()}>
                  {preparingSignature?'Registrando conceito e ata…':'Salvar e continuar'}
                </button>
              </>}
          </div>
          {error&&<p role="alert" className="text-sm text-red-800">{error}</p>}
        </div>
      </div>
    </div>}
  </section>;
}
