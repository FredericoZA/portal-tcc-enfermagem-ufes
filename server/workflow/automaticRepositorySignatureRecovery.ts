import type {WorkflowRun} from '../../src/types/automation';
import type {GlobalSettings,ProcessData,SignatureJob} from '../../src/types';
import {workflowRetryBlocker} from './retryEligibility';

export const AUTOMATIC_REPOSITORY_SIGNATURE_RETRY_MS=2*60_000;
export function repositorySignatureEvent(type:string):'REPOSITORY_SUBMITTED'|'PUBLICATION_CLEARED'{
 return type==='TERMO'?'REPOSITORY_SUBMITTED':'PUBLICATION_CLEARED';
}

function canInspectInterruptedPreparation(job:SignatureJob,now:number){
 const updated=Date.parse(job.updatedAt);
 if(!Number.isFinite(updated)||now-updated<AUTOMATIC_REPOSITORY_SIGNATURE_RETRY_MS)return false;
 return (job.providerCreationState==='CREATING'&&!job.providerEnvelopeId)||
   (job.providerCreationState==='CONFIRMED'&&Boolean(job.providerEnvelopeId)&&job.providerDispatchState==='PENDING');
}

type Model = NonNullable<GlobalSettings['documentModels']>[string];

// A version number can be missing in older failures or reused after replacing
// the catalog entry. Only a subsequent reviewed publication can clear that block.
function reviewedAfterFailure(model:Model|number|undefined,failedVersion:number|undefined,failedAt?:string){
 const version=typeof model==='number'?model:model?.activeVersion;
 if(!version||version<1)return false;
 if(typeof model==='object'&&(!model.driveFileId||!/^[a-f0-9]{64}$/.test(model.contentSha256||'')))return false;
 if(failedVersion!==undefined&&version!==failedVersion)return true;
 return typeof model==='object'&&!!failedAt&&Date.parse(model.uploadedAt)>Date.parse(failedAt);
}

/** A renewal is an author's separate request. Never replay the initial delivery,
 * revoke files again or replace an envelope already prepared for this revision. */
export function recoverableTermRenewal(p:ProcessData,jobs:SignatureJob[],model:Model|undefined,studioRevision:number){
 const a=p.acervo,request=a?.publicationChange,block=request?.termModelFailure;
 if(!request||!block||p.legacyRecord||p.status!=='CONCLUIDO'||request.status!=='AWAITING_SIGNATURE'||
    request.revision!==p.dataRevision||request.signatureJobId||!request.previousTermsDestroyedAt||
    !a.authorizationConfirmedAt||a.publicationWithdrawnAt||a.publicationState!=='PENDING_SYNC'||
    !a.submittedAt||!request.requestedBy||p.signatureProviderPreferences?.TERMO!=='ASTEN'||
    !(a.publishFullWork||a.publishExpandedAbstract)||a.publishFullWork!==request.publishFullWork||
    a.publishExpandedAbstract!==request.publishExpandedAbstract||a.publicationNotBefore!==request.publicationNotBefore||
    block.studioRevision!==studioRevision||!reviewedAfterFailure(model,block.version,block.at)||
    jobs.some(j=>j.processId===p.id&&j.documentType==='TERMO'&&j.sourceDataRevision===p.dataRevision))return;
 if(block.attemptedAt&&!(Date.now()-Date.parse(block.attemptedAt)>=AUTOMATIC_REPOSITORY_SIGNATURE_RETRY_MS))return;
 return request;
}

/** Eligibility only: refresh, recheck access and durably claim attemptedAt with
 * the normal runtime CAS before invoking any workflow or provider. */
export function canRecoverRepositorySignature(process:ProcessData,jobs:SignatureJob[],enabled:boolean,now=Date.now(),model?:Model|number):boolean{
 const intent=process.astenSignatureIntent;
 if(!enabled||process.legacyRecord||!intent||!['TERMO','DECLARACAO'].includes(intent.documentType)
   ||intent.revision!==process.dataRevision||process.signatureProviderPreferences?.[intent.documentType]==='GOV_BR')return false;
 if(intent.lastErrorCode?.startsWith('DOCUMENT_MODEL_')&&
   !reviewedAfterFailure(model,intent.failedModelVersion,intent.attemptedAt))return false;
 // Also leave the original deferred invocation its normal preparation window.
 const at=Date.parse(intent.attemptedAt||intent.queuedAt);
 if(!Number.isFinite(at)||now-at<AUTOMATIC_REPOSITORY_SIGNATURE_RETRY_MS)return false;
 const current=jobs.filter(job=>job.processId===process.id&&job.documentType===intent.documentType&&job.sourceDataRevision===intent.revision);
 if(current.some(job=>job.provider!=='ASTEN'||job.removedFromLogsAt||job.providerCreationState==='UNCERTAIN'
   ||['SENDING','UNCERTAIN'].includes(job.providerDispatchState||'')
   // An interrupted creation can only recover through the original outbox.
   // A CLAIMED or UNCERTAIN reservation can never initiate another creation.
   ||(job.status==='SENDING'&&!canInspectInterruptedPreparation(job,now))
   ||['SENT','PARTIALLY_SIGNED','SIGNED','ARCHIVED','DRIVE_SYNC_PENDING','CANCELED','DECLINED','EXPIRED'].includes(job.status)))return false;
 return !workflowRetryBlocker(process,repositorySignatureEvent(intent.documentType),jobs,intent.revision);
}

export function safeRepositorySignatureError(error:unknown,workflow=false,run?:WorkflowRun,activeVersion?:number):{lastError:string;lastErrorCode:string;failedModelVersion?:number}{
 const modelError=run?.actions?.find(action=>action.status==='FAILED'&&action.kind==='DOCUMENT')?.documentModelErrorCode;
 const code=modelError || (typeof(error as {code?:unknown})?.code==='string'?(error as {code:string}).code:'');
 const messages:Record<string,string>={DOCUMENT_MODEL_PUBLICATION_DATE_MISSING:'O termo não reproduziu a data ou os itens autorizados. A entrega está salva. O Master precisa conferir o modelo.',DOCUMENT_MODEL_REQUIRED:'O modelo do documento precisa ser cadastrado em Configurações.',DOCUMENT_MODEL_UNPUBLISHED:'O modelo do documento precisa ser revisado e publicado em Configurações.',DOCUMENT_MODEL_CONTENT_CHANGED:'O modelo mudou desde a publicação. O Master precisa revisar e publicar o modelo em Configurações.'};
 if(Object.hasOwn(messages,code))return {lastError:messages[code],lastErrorCode:code,...(activeVersion===undefined?{}:{failedModelVersion:activeVersion})};
 return workflow?{lastError:'A entrega está salva. Uma ação do fluxo publicado está pendente; confira o andamento antes da assinatura.',lastErrorCode:'WORKFLOW_PENDING'}
  :{lastError:'A entrega está salva. A preparação ou o envio pelo ASTEN permanece pendente; o Portal tentará retomar com segurança.',lastErrorCode:'ASTEN_DELIVERY_PENDING'};
}
