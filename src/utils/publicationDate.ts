/** Calendar dates are stored without a UTC conversion. Vitória follows Brasília time. */
const calendar = new Intl.DateTimeFormat('sv-SE', {
  timeZone:'America/Sao_Paulo', year:'numeric', month:'2-digit', day:'2-digit'
});
export function publicationDay(now=new Date()):string { return calendar.format(now); }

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
  if(!requested)return 'Escolha pelo menos um arquivo para agendar a publicação.';
  if(!validPublicationDate(value))return 'Informe uma data válida para a publicação.';
  if(value<publicationDay(now))return 'A data de publicação deve ser hoje ou uma data futura.';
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
  return 'Embargo de publicação até '+embargoEndLabel(release)+' (inclusive). Acesso público permitido somente a partir de '+publicationDateLabel(release)+' (horário de Brasília), após a assinatura do termo e a conclusão do processo.';
}
