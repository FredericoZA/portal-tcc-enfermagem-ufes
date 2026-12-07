import type {ProcessData} from '../../src/types';
import type {EmailDeliveryRecord,WorkflowActionExecution,WorkflowRun} from '../../src/types/automation';
import {operationalEmailRecipients,invitationEmailCopies} from './operationalEmailRecipients';

/** Recover the checkpoint for the exact email action after Gmail accepted it. */
export function recoverableInvitationEmailAction(run:WorkflowRun,mail:EmailDeliveryRecord):WorkflowActionExecution|undefined {
 if(run.status!=='PARTIAL_FAILURE'||mail.workflowEventCode!=='LOCATION_CONFIRMED'||mail.communicationCopy)return;
 const matching=run.actions.filter(action=>action.kind==='EMAIL'&&action.status==='FAILED'
   &&(!action.externalId||action.externalId===mail.id)
   &&/^[a-f0-9]{64}$/.test(action.idempotencyKey||'')
   &&mail.idempotencyKey===`${action.idempotencyKey}:${mail.recipient}`);
 return matching.length===1?matching[0]:undefined;
}

export function invitationActionsWithAcknowledgement(run:WorkflowRun,mail:EmailDeliveryRecord):WorkflowRun['actions'] {
 const recovered=recoverableInvitationEmailAction(run,mail);
 if(!recovered)return run.actions;
 const {error:_error,...action}=recovered;
 return run.actions.map(item=>item===recovered
   ?{...action,status:'COMPLETED',externalId:mail.id,completedAt:mail.acceptedAt||mail.attempts.at(-1)?.completedAt}
   :item);
}

/** A file pointer or an unrelated email is never proof that the board was invited. */
export function confirmedInvitationDelivery(process:ProcessData,run:WorkflowRun,emails:readonly EmailDeliveryRecord[],audience?:{to?:string[];cc?:string[]}):EmailDeliveryRecord|undefined{
 if(run.eventCode!=='LOCATION_CONFIRMED'||run.status==='FAILED_VALIDATION'||run.processId!==process.id||run.sourceDataRevision!==process.dataRevision)return;
 const ids=new Set(run.actions.filter(action=>action.kind==='EMAIL'&&action.status==='COMPLETED').flatMap(action=>String(action.externalId||'').split(',')));
 const sameLetter=Boolean(process.defesa.invitationDriveFileId&&run.actions.some(action=>action.kind==='DOCUMENT'
   &&action.status==='COMPLETED'&&action.externalId===process.defesa.invitationDriveFileId));
 if(run.status==='PARTIAL_FAILURE'&&!sameLetter)return;
 const linked=emails.filter(mail=>
  (ids.has(mail.id)||recoverableInvitationEmailAction(run,mail))
  &&!mail.communicationCopy&&mail.processId===process.id&&mail.templateId==='email-convite'
  &&mail.status==='ACCEPTED_BY_GMAIL'&&!mail.dispatchState&&mail.sourceDataRevision===process.dataRevision
  &&Number(mail.workflowEventVariables?.RESERVATION_REVISION??-1)===(process.defesa.reservationRevision||0)
  &&mail.attempts.some(attempt=>attempt.status==='ACCEPTED_BY_GMAIL'&&attempt.gmailMessageId));
 if(!linked.length)return;
 const examiners=operationalEmailRecipients('email-convite',process,'',[]);
 const normalize=(emails:readonly string[])=>new Set(emails.map(email=>email.trim().toLowerCase()));
 const expected=normalize(audience?.to??examiners);
 if(examiners.some(email=>!expected.has(email)))return;
 const copies=[...normalize(audience?.cc??invitationEmailCopies(process))].filter(email=>!expected.has(email));
 const confirmed=linked.filter(mail=>{
  const to=new Set([mail.recipient,...(mail.additionalRecipients||[])].map(email=>email.trim().toLowerCase()));
  const cc=new Set((audience?.cc!==undefined?(mail.workflowCc??mail.cc??[]):mail.cc||[]).map(email=>email.trim().toLowerCase()));
  return to.size===expected.size&&[...expected].every(email=>to.has(email))&&copies.every(email=>cc.has(email))&&(audience?.cc===undefined||cc.size===copies.length);
 });
 return confirmed.length===1?confirmed[0]:undefined;
}
