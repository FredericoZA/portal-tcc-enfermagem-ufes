import {fullWorkBlocked} from './publicationDate';
import {validateSignatureRecipientRoles} from './signatureRecipientRoles';
import type {ProcessData} from '../types';
import type {SignatureJob} from '../types/signatures';

export function signatureDocumentRevision(process: {dataRevision:number; avaliacao?: Pick<ProcessData['avaliacao'],'documentRevision'>;acervo?:ProcessData['acervo']}, type: string): number {
 return type === 'ATA' ? process.avaliacao?.documentRevision ?? process.dataRevision : type==='DECLARACAO' ? process.acervo?.declarationDataRevision ?? process.dataRevision : process.dataRevision;
}

/** A registered ata or its signature file confirms generation, independently of signature status. */
export function defenseAtaGenerated(process: Pick<ProcessData, 'id' | 'avaliacao'>, jobs: readonly SignatureJob[]): boolean {
 if (process.avaliacao?.status !== 'CONCLUIDO') return false;
 if (process.avaliacao.reviewedAta?.fileId) return true;
 const revision = process.avaliacao.documentRevision;
 return jobs.some(job => job.processId === process.id && job.documentType === 'ATA' && job.status !== 'CANCELED'
  && (revision === undefined || job.sourceDataRevision === revision)
  && Boolean(job.driveUnsignedFileId || job.driveSignedFileId));
}

/** A pending provider remains independent; a completed signature closes the document. */
export function documentSignatureCompleted(jobs:SignatureJob[],processId:string,documentType:string,dataRevision?:number):boolean{
 const matching=jobs.filter(job=>job.processId===processId&&job.documentType===documentType&&job.status!=='CANCELED');
 const revision=dataRevision??Math.max(-1,...matching.map(job=>job.sourceDataRevision));
 return matching.some(job=>job.sourceDataRevision===revision&&['SIGNED','DRIVE_SYNC_PENDING','ARCHIVED'].includes(job.status));
}

/** A second pending provider must not hide an already archived document of the same revision. */
export function documentSignatureArchived(jobs:SignatureJob[],processId:string,documentType:string):boolean{
 const matching=jobs.filter(job=>job.processId===processId&&job.documentType===documentType&&job.status!=='CANCELED').sort((a,b)=>b.documentVersion-a.documentVersion);
 const revision=matching[0]?.sourceDataRevision;
 return matching.some(job=>job.sourceDataRevision===revision&&job.status==='ARCHIVED'&&Boolean(job.driveSignedFileId));
}

type AtaProcess=Pick<ProcessData,'id'|'avaliacao'>&Partial<Pick<ProcessData,'aluno1'|'aluno2'|'aluno3'|'orientador'|'coorientador'|'banca'>>;
export function ataSignerLimit(process:Pick<AtaProcess,'aluno2'|'aluno3'|'coorientador'|'avaliacao'>):6|7{
 return process.aluno2&&process.aluno3&&process.coorientador&&process.avaliacao?.coadvisorPresent===true ? 7 : 6;
}
function ataSignerSetComplete(process:AtaProcess,job:SignatureJob):boolean{
 const signers=job.signers||[];
 if(!signers.every(signer=>signer.status==='SIGNED'))return false;
 if(job.ataSignerPolicy===undefined)return signers.length===3&&signers.filter(s=>s.role==='ADVISOR').length===1&&signers.filter(s=>s.role==='EXAMINER').length===2&&new Set(signers.map(s=>s.email)).size===3;
 if(job.ataSignerPolicy!=='BOARD_AUTHORS_V1'||!process.aluno1||!process.orientador||!process.banca)return false;
 if(process.coorientador&&typeof process.avaliacao?.coadvisorPresent!=='boolean')return false;
 const examiners=process.banca.filter(person=>person.funcao==='EXAMINER_2'||person.funcao==='EXAMINER_3');
 if(examiners.filter(person=>person.funcao==='EXAMINER_2').length!==1||examiners.filter(person=>person.funcao==='EXAMINER_3').length!==1)return false;
 const expected=[{role:'ADVISOR',email:process.orientador.email},...examiners.map(person=>({role:'EXAMINER',email:person.email})),{role:'STUDENT',email:process.aluno1.email},...(process.aluno2?[{role:'STUDENT',email:process.aluno2.email}]:[]),...(process.aluno3?[{role:'STUDENT',email:process.aluno3.email}]:[]),...(process.coorientador&&process.avaliacao.coadvisorPresent===true?[{role:'CO_ADVISOR',email:process.coorientador.email}]:[])];
 const normalized=(email:string)=>email.trim().toLowerCase();
 const emails=expected.map(s=>normalized(s.email));
 if(expected.length<4||expected.length>ataSignerLimit(process)||emails.some(email=>!email)||new Set(emails).size!==emails.length)return false;
 const key=(people:Array<{role:string;email:string}>)=>people.map(person=>`${person.role}:${normalized(person.email)}`).sort().join('|');
 if(job.signerPolicySnapshot){
  const snapshot=job.signerPolicySnapshot;
  try{validateSignatureRecipientRoles({type:'ATA',signatureRecipientRoles:snapshot.roles});}catch{return false;}
  if(snapshot.version!==1||snapshot.documentType!=='ATA'||!/^[a-f0-9]{64}$/.test(snapshot.digest)||!Array.isArray(snapshot.signers)||snapshot.signers.length!==signers.length||signers.length>ataSignerLimit(process)||key(snapshot.signers)!==key(signers))return false;
  const frozenKey=new Set(snapshot.signers.map(s=>`${s.role}:${normalized(s.email)}`));
  return expected.every(s=>frozenKey.has(`${s.role}:${normalized(s.email)}`))&&new Set(signers.map(s=>normalized(s.email))).size===signers.length;
 }
 return expected.length===signers.length&&key(expected)===key(signers);
}

export function currentAtaArchived(process: AtaProcess, jobs: SignatureJob[]): boolean {
 const revision = process.avaliacao?.documentRevision;
 if(revision===undefined){
   const matching=jobs.filter(job=>job.processId===process.id&&job.documentType==='ATA'&&job.status!=='CANCELED').sort((a,b)=>b.documentVersion-a.documentVersion);
   const latestRevision=matching[0]?.sourceDataRevision;
   return matching.some(job=>job.sourceDataRevision===latestRevision&&job.status==='ARCHIVED'&&Boolean(job.driveSignedFileId)
     &&(job.ataSignerPolicy===undefined||process.avaliacao?.status==='CONCLUIDO'&&ataSignerSetComplete(process,job)));
 }
 return process.avaliacao.status === 'CONCLUIDO' && jobs.some(job =>
   job.processId === process.id && job.documentType === 'ATA' && job.sourceDataRevision === revision
   && job.status === 'ARCHIVED' && Boolean(job.driveSignedFileId)
   && ataSignerSetComplete(process,job)
 );
}

/** Repair the displayed legacy stage without treating PDF preparation as signing. */
export function processWithPendingAtaStage(process:ProcessData,jobs:SignatureJob[]):ProcessData{
 if(process.etapaAtual==='REPOSITORIO'&&process.avaliacao?.status==='CONCLUIDO'&&!process.acervo?.submittedAt&&!currentAtaArchived(process,jobs))return {...process,etapaAtual:'ASSINATURA',status:'AGUARDANDO_ASSINATURA'};
 return process;
}

/** Only the phase number is exposed to the calendar. Never expose provider details. */
export function processPhase(p:ProcessData,jobs:readonly SignatureJob[]):number {
 if(p.status==='CONCLUIDO'||p.etapaAtual==='CONCLUIDO')return 12;
 const early={CADASTRO:1,AGENDAMENTO:2,CONFIRMACAO_LOCAL:2,CONVITE:3,DEFESA:4,AVALIACAO:5};
 if(Object.hasOwn(early,p.etapaAtual))return early[p.etapaAtual as keyof typeof early];
 const current=(type:'TERMO'|'DECLARACAO')=>jobs.filter(j=>j.processId===p.id&&j.documentType===type&&j.status!=='CANCELED'
   &&j.sourceDataRevision===signatureDocumentRevision(p,type));
 const signing=(list:SignatureJob[])=>list.some(j=>['SENT','PARTIALLY_SIGNED','SIGNED','DRIVE_SYNC_PENDING','ARCHIVED'].includes(j.status)
   ||(j.provider==='GOV_BR'&&j.driveUnsignedFileId&&['APPROVED','READY_FOR_REVIEW'].includes(j.status)));
 if(!p.acervo?.submittedAt)return currentAtaArchived(p,[...jobs])?7:6;
 const declaration=current('DECLARACAO');
 if(documentSignatureCompleted(declaration,p.id,'DECLARACAO'))return 12;
 if(signing(declaration))return 11;
 if(p.acervo.publishFullWork||p.acervo.publishExpandedAbstract){
   const term=current('TERMO');
   if(!documentSignatureArchived(term,p.id,'TERMO'))return signing(term)?9:8;
 }
 return 10;
}

// All tables take their stage from the repository workflow, never from a percentage.
export function repositoryStageFields(process:ProcessData,jobs:readonly SignatureJob[]){
 return {
   etapaAtual:process.etapaAtual,
   status:process.status,
   displayPhase:processPhase(process,jobs),
   ...(process.closureEmailPending ? {closureEmailPending:true} : {}),
 };
}

export function withoutBlockedWork(a:ProcessData['acervo']):ProcessData['acervo']{
 if(!a||!fullWorkBlocked(a))return a;
 const {trabalhoCompletoFileId,trabalhoCompletoFileUrl,repositoryFullWorkDriveUrl,publicFullWorkFileId,publicFullWorkFileUrl,publicationAuthorizationFileIds,...visible}=a;
 // A renewal also records Drive IDs for revocation. Keep them server-side.
 if(visible.publicationChange)visible.publicationChange={...visible.publicationChange,revokeFileIds:[],previousTermFileIds:undefined};
 return visible;
}

export function processWithDisplayPhase(p:ProcessData,jobs:SignatureJob[]):ProcessData {
 const process=processWithPendingAtaStage(p,jobs);
 const a=process.acervo;
 const requested=Boolean(a?.publishFullWork||a?.publishExpandedAbstract);
 // Reconcile legacy display values without modifying authorizations on unrelated writes.
 const acervo=a?.submittedAt&&!a.publicationWithdrawnAt&&(!a.publicationState||a.publicationState==='NOT_REQUESTED')
   ? {...a,publicationState:requested?'PENDING_SYNC' as const:'NOT_REQUESTED' as const}:a;
 return {...process,acervo:withoutBlockedWork(acervo),...repositoryStageFields(process,jobs),termWaived:Boolean(a?.submittedAt&&!requested)};
}
