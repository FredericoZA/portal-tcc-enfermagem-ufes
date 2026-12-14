import {formatDateWithWeekday,formatTimeExtenso} from './formatters';

export function ataTimePhrase(value:string):string {
 const time=formatTimeExtenso(value);
 return time.startsWith('uma hora') ? `à ${time}` : `às ${time}`;
}

/** Older drafts and custom Studio mappings may still supply a numeric clock.
 * Limit the change to the two session phrases, preserving the opinion and title. */
export function spellOutAtaClocks(text:string):string {
 const writeTime=(_:string,prefix:string,initial:string,clock:string)=>
  prefix+initial+ataTimePhrase(clock).slice(1);
 return text
  .replace(/((?:^|[.\n\r\u000b])[ \t]*)(à)s?\s+((?:[01]?\d|2[0-3]):[0-5]\d)(?=\s+do dia\b)/giu,writeTime)
  .replace(/(Nada mais havendo a tratar,\s*)(à)s?\s+((?:[01]?\d|2[0-3]):[0-5]\d)(?=\s+foi encerrada a sessão\b)/giu,writeTime)
  .replace(/([Àà])s(?= uma hora\b)/gu,'$1');
}

/** Documentary closing time; never substitutes the provider's real signature timestamp. */
export function ataClosingTime(startAt:string):{iso:string;label:string;phrase:string}{
 // Civil timestamps without an offset are expressed in the Portal's São Paulo zone.
 const value=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(startAt)?`${startAt}-03:00`:startAt;
 const instant=Date.parse(value);if(!Number.isFinite(instant))throw new Error('Data e horário da defesa inválidos para calcular o encerramento da ata.');
 const iso=new Date(instant+60*60_000).toISOString();
 const phrase=ataTimePhrase(iso);
 return {iso,phrase,label:`${formatDateWithWeekday(iso)} ${phrase}`};
}

export function ataClosingSentence(startAt:string,wording='lavrada a presente ata'):string {
 return `Nada mais havendo a tratar, ${ataClosingTime(startAt).phrase} foi encerrada a sessão e ${wording}, que segue para ser assinada.`;
}
