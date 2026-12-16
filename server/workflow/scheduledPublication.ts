import type {ProcessData,SignatureJob} from '../../src/types';
import {publicationDue,validPublicationDate} from '../../src/utils/publicationDate';
import {declarationReady,latestSignature} from './gates';
import {signatureDocumentRevision} from '../../src/utils/documentSignatureState';

export function canRelease(p:ProcessData,jobs:SignatureJob[],now=new Date()):boolean {
  const a=p.acervo;
  if(p.legacyRecord||p.status!=='CONCLUIDO'||a?.publicationState!=='SCHEDULED'||
    !validPublicationDate(a.publicationNotBefore)||!publicationDue(a.publicationNotBefore,now)||
    !a.authorizationConfirmedAt||a.publicationWithdrawnAt||!(a.publishFullWork||a.publishExpandedAbstract)||
    !declarationReady(p,jobs))return false;
  const change=a.publicationChange;
  if(change&&(change.status!=='COMPLETED'||change.revision!==p.dataRevision||
    change.publicationNotBefore!==a.publicationNotBefore||change.publishFullWork!==a.publishFullWork||
    change.publishExpandedAbstract!==a.publishExpandedAbstract))return false;
  const declaration=latestSignature(p,jobs,'DECLARACAO');
  return declaration?.status==='ARCHIVED'&&Boolean(declaration.driveSignedFileId)&&
    declaration.sourceDataRevision===signatureDocumentRevision(p,'DECLARACAO');
}

/** Prepare on a separate object. Only expose links after all chosen PDFs pass the Drive checks. */
export async function releaseScheduledPublications(ports:{
  processes:()=>ProcessData[];jobs:()=>SignatureJob[];now:()=>Date;
  prepare:(candidate:ProcessData)=>Promise<void>;
  publish:(candidate:ProcessData,current:()=>boolean)=>Promise<void>;
  commit:(p:ProcessData,candidate:ProcessData)=>Promise<void>;
}){
  const results={released:0,failed:0,deferred:0};
  const started=Date.now();
  const due=ports.processes().filter(p=>canRelease(p,ports.jobs(),ports.now()))
    .sort((a,b)=>a.acervo!.publicationNotBefore!.localeCompare(b.acervo!.publicationNotBefore!));
  for(const p of due){
    if(Date.now()-started>35000){results.deferred++;continue;}
    const revision=p.dataRevision,original=JSON.stringify(p.acervo);
    const current=()=>ports.processes().includes(p)&&p.dataRevision===revision&&
      JSON.stringify(p.acervo)===original&&canRelease(p,ports.jobs(),ports.now());
    if(!current()){results.deferred++;continue;}
    const candidate=structuredClone(p);
    try{
      await ports.prepare(candidate);
      if(candidate.acervo?.publicationState!=='PUBLIC'||!candidate.acervo.publicationSyncedAt)
        throw Error('Preparação da publicação incompleta.');
      if(!current()){results.deferred++;continue;}
      await ports.publish(candidate,current);
      if(!current()){results.deferred++;continue;}
    }catch{results.failed++;continue;}
    // A failed durable write must stop the batch so the next run reloads authoritative state.
    await ports.commit(p,candidate);
    results.released++;
  }
  return results;
}
