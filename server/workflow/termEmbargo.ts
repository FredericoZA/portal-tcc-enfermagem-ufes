import type {ProcessData,SignatureJob} from '../../src/types';
import {publicationDay,validPublicationDate} from '../../src/utils/publicationDate';
import {ataArchived} from './gates';

/** Only postpone an existing permission. Never add files, change parties or replace a completed term. */
export function pendingTermForEmbargo(p:ProcessData,jobs:SignatureJob[],request:{
  jobId?:unknown;revision?:unknown;release?:unknown;
},now=new Date()){
  const a=p.acervo,release=request.release;
  if(!validPublicationDate(release)||release<=publicationDay(now)||p.dataRevision!==request.revision||
     p.legacyRecord||p.status!=='AGUARDANDO_ASSINATURA'||!ataArchived(p,jobs)||p.astenSignatureIntent||
     !a?.submittedAt||!a.authorizationConfirmedAt||a.publicationWithdrawnAt||a.publicationChange||
     (!a.publishFullWork&&!a.publishExpandedAbstract)||a.publicationSyncedAt||a.publicationState==='PUBLIC'||
     a.publicFullWorkFileId||a.publicExpandedAbstractFileId||a.publicFullWorkFileUrl||a.publicExpandedAbstractFileUrl||
     (a.publishFullWork&&!a.trabalhoCompletoFileId)||(a.publishExpandedAbstract&&!a.resumoExpandidoFileId))return;
  const active=jobs.filter(j=>j.processId===p.id&&j.status!=='CANCELED'&&j.documentType!=='ATA');
  const old=active[0];
  if(active.length!==1||old.id!==request.jobId||old.documentType!=='TERMO'||old.provider!=='ASTEN'||
     !['SENT','PARTIALLY_SIGNED'].includes(old.status)||old.removedFromLogsAt||old.driveSignedFileId||
     !old.providerEnvelopeId||!old.providerEnvelopeHash||!old.providerFolderId||!old.providerRepositoryId||
     jobs.some(j=>j!==old&&j.providerEnvelopeId===old.providerEnvelopeId))return;
  if(old.embargoReplacement){
    if(old.sourceDataRevision+1!==p.dataRevision||a.publicationNotBefore!==release||
       old.embargoReplacement.release!==release)return;
  }else if(old.sourceDataRevision!==p.dataRevision||
    (a.publicationNotBefore!==undefined&&(!validPublicationDate(a.publicationNotBefore)||release<=a.publicationNotBefore)))return;
  return {old,release};
}
