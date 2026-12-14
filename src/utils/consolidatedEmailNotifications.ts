import type {IntegrationStudioSettings} from '../types/integrationStudio';
import type {ProcessData} from '../types';
import {FINAL_PROCESS_EMAIL_ID,PROCESS_CLOSURE_TEMPLATE} from './finalDocumentsEmail';
import {REPOSITORY_DELIVERY_EMAIL_ID} from './repositoryDeliveryEmail';
export {FINAL_PROCESS_EMAIL_ID};
const email=(action:Record<string,unknown>)=>String(action.type||action.kind||'').toLowerCase()==='email';
const reference=(action:Record<string,unknown>)=>String(action.refId||action.referenceId||'');
const event=(stage:Record<string,unknown>)=>String(stage.triggerEvent||stage.eventCode||'').toUpperCase();
/** One closure summary replaces the separate declaration notice. */
export function withConsolidatedEmailNotifications(source:IntegrationStudioSettings,options:{ensureFinalStage?:boolean}={}):IntegrationStudioSettings{
 const stages:Array<Record<string,unknown>&{actions:Record<string,unknown>[]}>= (source.workflowStages||[]).map(stage=>({...stage,actions:(Array.isArray(stage.actions)?stage.actions:[]).filter(action=>{
  if(!email(action))return true;
  if(['email-instrucoes-cadastro','email-confirmacao','email-assinatura-declaracao','email-assinatura-ata'].includes(reference(action)))return false;
  if(event(stage)==='SIGNATURE_COMPLETED')return reference(action)===REPOSITORY_DELIVERY_EMAIL_ID;
  if(event(stage)==='PROCESS_COMPLETED')return false;
  return ![FINAL_PROCESS_EMAIL_ID,'email-assinatura-registrada'].includes(reference(action));
 })}));
 let final=stages.find(stage=>event(stage)==='PROCESS_COMPLETED');
 if(!final&&options.ensureFinalStage!==false){final={id:'stage-completed-notice',title:'Conclusão do processo',stageNumber:stages.length+1,triggerEvent:'PROCESS_COMPLETED',actions:[]};stages.push(final);}
 const templates=[...(source.emailTemplates||[])];
 if(final?.title==='Declaração de participação assinada')final.title='Conclusão do processo';
 if(final&&!(Array.isArray(final.hiddenCatalogItems)&&final.hiddenCatalogItems.includes('email:'+FINAL_PROCESS_EMAIL_ID))){
  const [id,name,recipient,subject,body]=PROCESS_CLOSURE_TEMPLATE;
  final.actions.push({id:'action-completed-notice',type:'email',refId:id,title:'Comunicar o encerramento aos autores e à banca'});
  if(!templates.some(template=>template.id===id))templates.push({id,name,recipient,subject,body,attachments:[],attachmentModes:{}});
 }
 return {...source,emailTemplates:templates,workflowStages:stages};
}
// A board-only ledger entry cannot be reused with the new author recipients.
export function finalProcessEmailKey(process:Pick<ProcessData,'id'|'dataRevision'>){return 'process-closure:'+process.id+':'+process.dataRevision;}
export function isConsolidatedEmailNotice(eventCode='',templateId=''){
 return ['email-assinatura-registrada','email-instrucoes-cadastro','email-confirmacao','email-assinatura-declaracao','email-assinatura-ata'].includes(templateId)||eventCode.toUpperCase()==='SIGNATURE_COMPLETED'&&templateId!==REPOSITORY_DELIVERY_EMAIL_ID;
}

/** No publication choice means no authorization-term notification. */
export function processEmailApplicable(process:Pick<ProcessData,'acervo'>,templateId=''):boolean{
 return !['email-assinatura-termo','email-termo-assinado'].includes(templateId)||Boolean(process.acervo?.publishFullWork||process.acervo?.publishExpandedAbstract);
}
export function withApplicableProcessEmails(studio:IntegrationStudioSettings,process:Pick<ProcessData,'acervo'>):IntegrationStudioSettings{
 return {...studio,workflowStages:studio.workflowStages.map(stage=>({...stage,actions:(stage.actions as Record<string,unknown>[]).filter(action=>!email(action)||processEmailApplicable(process,reference(action)))}))};
}
