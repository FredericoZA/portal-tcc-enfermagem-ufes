import type {ProcessData, ProcessDocument, ProcessRole} from '../src/types';
import type {SignatureJob} from '../src/types/signatures';
import {documentSignatureCompleted, signatureDocumentRevision} from '../src/utils/documentSignatureState';
import {currentDocumentSignatureJob, hasPendingSigners} from '../src/utils/signatureRecipientPresentation';
import {documentSignatureProgress} from '../src/utils/documentSignatureProgress';
import {publicRepositoryView} from './publicViews';

// The signature address is a join key only. Never serialize provider identities or links.
export function documentChecklists(process:ProcessData, docs:ProcessDocument[], jobs:SignatureJob[], view=publicRepositoryView(process)) {
  const lists: Partial<Record<ProcessDocument['type'], ProcessDocument['signatureChecklist']>> = {};
  const byAddress = new Map<string, Set<string>>();
  const register = (address?:string, name?:string) => {
    const key = address?.trim().toLowerCase();
    if (!key || !name?.trim() || name.includes('@')) return;
    const names = byAddress.get(key) ?? new Set<string>();
    names.add(name.trim());
    byAddress.set(key, names);
  };
  register(process.aluno1?.email, view.aluno1?.nome);
  register(process.aluno2?.email, view.aluno2?.nome);
  register(process.aluno3?.email, view.aluno3?.nome);
  register(process.orientador?.email, view.orientador?.nome);
  register(process.coorientador?.email, view.coorientador?.nome);
  process.banca.forEach((member,i) => register(member.email,view.banca[i]?.nome));
  for (const doc of docs) {
    if ((doc.type!=='ATA' && doc.type!=='TERMO') || !doc.requiresSignature || doc.status!=='AGUARDANDO_ASSINATURA') continue;
    if (doc.type==='TERMO' && !(process.acervo?.publishFullWork || process.acervo?.publishExpandedAbstract)) continue;
    const revision = signatureDocumentRevision(process,doc.type);
    const job = currentDocumentSignatureJob(process.id,doc.type,revision,doc.currentVersion,jobs);
    if (!job || !hasPendingSigners(job) || documentSignatureCompleted(jobs,process.id,doc.type,revision)) continue;
    lists[doc.type] = job.signers.map((signer,index) => {
      const names = byAddress.get(signer.email?.trim().toLowerCase());
      const name = names?.size===1 ? [...names][0] : 'Signatário ' + (index+1);
      return {name, signed:signer.status==='SIGNED'};
    });
  }
  return lists;
}

// Participants without the document role get the same read-only card as a visitor.
export function visibleSignatureCards(process:ProcessData, docs:ProcessDocument[], jobs:SignatureJob[], roles:ProcessRole[], admin:boolean):ProcessDocument[] {
  const lists = documentChecklists(process,docs,jobs);
  const visible:ProcessDocument[] = [];
  for (const doc of docs) {
    const signatureChecklist = lists[doc.type];
    if (admin || doc.visibleToRoles.some(role=>roles.includes(role))) {
      visible.push(signatureChecklist ? {...doc,signatureChecklist} : doc);
    } else if (signatureChecklist) {
      visible.push({
        id:'public-'+doc.type, type:doc.type, title:doc.type==='ATA'?'Ata':'Termo de autorização e publicação',
        status:'AGUARDANDO_ASSINATURA', visibleToRoles:[], requiresSignature:false,
        signatureProgress:documentSignatureProgress(process,doc,jobs),
        currentVersion:doc.currentVersion, createdAt:doc.createdAt, updatedAt:doc.updatedAt, signatureChecklist,
      });
    }
  }
  return visible;
}
