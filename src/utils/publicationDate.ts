/** Calendar dates are stored without a UTC conversion. Vitória follows Brasília time. */
const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit'
});
export function publicationDay(now=new Date()):string { return calendar.format(now); }

export function earliestEmbargoRelease(now=new Date()):string {
  const day=new Date(publicationDay(now)+'T00:00:00Z');
  day.setUTCDate(day.getUTCDate()+1);
  return day.toISOString().slice(0,10);
}

export function validPublicationDate(value:unknown):value is string {
  if(typeof value!=='string'||value.startsWith('0000')||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const parsed=new Date(value+'T00:00:00Z');
  return Number.isFinite(parsed.getTime())&&parsed.toISOString().slice(0,10)===value;
}

/** Only an absent date preserves the historical immediate publication rule. */
export function publicationDue(value:unknown,now=new Date()):boolean {
  return value===undefined||(validPublicationDate(value)&&value<=publicationDay(now));
}

export function publicationDateError(value:unknown,requested:boolean,now=new Date()):string|undefined {
  if(value===undefined)return;
  if(!requested)return 'O embargo de publicação se aplica somente ao TCC completo.';
  if(!validPublicationDate(value))return 'Informe uma data válida para a publicação.';
  if(value<=publicationDay(now))return 'Escolha uma data futura para o embargo. Para publicar sem embargo, selecione “Autorizar”.';
}

export function publicationDateLabel(value:string):string {
  if(!validPublicationDate(value))throw Error('Confira a data de publicação.');
  return value.split('-').reverse().join('/');
}

/** Subtract a calendar day without converting a civil date to local midnight. */
export function embargoEndLabel(release:string):string {
  if(!validPublicationDate(release))throw Error('Confira a data de publicação.');
  const day=new Date(release+'T00:00:00Z');
  day.setUTCDate(day.getUTCDate()-1);
  return publicationDateLabel(day.toISOString().slice(0,10));
}

export function embargoNotice(release:string):string {
  return 'Embargo de publicação até '+embargoEndLabel(release)+' (inclusive). Acesso público permitido somente a partir de '+publicationDateLabel(release)+' (horário de Brasília).';
}

type Publication = import('../types').ProcessData['acervo'];

/** A dated work stays unavailable through every Portal route until release.
 * A scheduled release has to complete, even if the date has already passed. */
export function fullWorkBlocked(a:Publication,now=new Date()):boolean {
  if(!a)return false;
  // Editing temporarily moves the date into the request. Keep the restriction
  // until the signed choice is synchronized, including the revocation step.
  const change=a.publicationChange;
  if(change?.publicationNotBefore!==undefined &&
    (change.status!=='COMPLETED'||change.publicationNotBefore!==a.publicationNotBefore))return true;
  return a.publicationState==='SCHEDULED'||!publicationDue(a.publicationNotBefore,now)||
    (a.publicationNotBefore!==undefined&&a.publicationState==='PENDING_SYNC');
}

/** Public projections expose the date, never the private full-work reference. */
export function activeEmbargoDate(a:Publication,now=new Date()){
  return a && !a.publicationWithdrawnAt && a.publicationState!=='WITHDRAWN' &&
    validPublicationDate(a.publicationNotBefore) && !publicationDue(a.publicationNotBefore,now)
    ? a.publicationNotBefore : undefined;
}

export function fullWorkBlockNotice(a:Publication,now=new Date()):string|undefined {
  if(!fullWorkBlocked(a,now))return;
  const pending=a?.publicationChange?.publicationNotBefore;
  const release=activeEmbargoDate(a,now)??(validPublicationDate(pending)&&!publicationDue(pending,now)?pending:undefined);
  return release ? embargoNotice(release) : 'O trabalho completo aguarda liberação para publicação.';
}

export function publicationReleased(a:Publication,kind:string){
  if(!a || a.publicationWithdrawnAt || (a.publicationChange &&
    (a.publicationChange.status!=='COMPLETED'||a.publicationChange.publicationNotBefore!==a.publicationNotBefore)))return false;
  if(kind==='trabalho-completo')return a.publicationState==='PUBLIC'&&publicationDue(a.publicationNotBefore);
  if(kind!=='resumo-expandido')return false;
  if(a.publicationNotBefore===undefined)return a.publicationState==='PUBLIC';
  return validPublicationDate(a.publicationNotBefore)&&
    (a.publicationState==='PUBLIC'||a.publicationState==='SCHEDULED')&&
    Boolean(a.authorizationConfirmedAt&&a.submittedAt&&a.publicationSyncedAt&&a.publicExpandedAbstractFileId&&
      a.publicExpandedAbstractFileId===a.resumoExpandidoFileId);
}
