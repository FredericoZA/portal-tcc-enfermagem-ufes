import {defenseEndAt} from './defenseSchedule';
import {formatDateWithWeekday,formatTimeExtenso} from './formatters';

export function ataTimePhrase(value:string):string {
 const time=formatTimeExtenso(value);
 return time.startsWith('uma hora') ? `à ${time}` : `às ${time}`;
}

// Older drafts can contain the previous one-hour interval, even in words.
// Only update session times, leaving the opinion and custom closing wording intact.
const clock=String.raw`(?:\d{1,2}:\d{2}|\p{L}+(?: e \p{L}+)? horas?(?: e \p{L}+(?: e \p{L}+)? minutos?)?)`;
const openingTime=new RegExp(String.raw`((?:^|[.\n\r\u000b])[ \t]*)(à)s?\s+${clock}(?=\s+do dia\b)`,'giu');
const closingTime=new RegExp(String.raw`(Nada mais havendo a tratar,\s*)(à)s?\s+${clock}(?=\s+foi encerrada a sessão\b(?: e lavrada a presente ata,?\s*que (?:será assinada|segue para ser assinada)|(?! e lavrada a presente ata)))`,'giu');

export function applyAtaSchedule(text:string,startAt:string):string {
 return text
  .replace(openingTime,(_,prefix:string,initial:string)=>prefix+initial+ataTimePhrase(startAt).slice(1))
  .replace(closingTime,(_,prefix:string,initial:string)=>prefix+initial+ataClosingTime(startAt).phrase.slice(1));
}

/** Documentary closing time; never substitutes the provider's real signature timestamp. */
export function ataClosingTime(startAt:string):{iso:string;label:string;phrase:string}{
 // Civil timestamps without an offset are expressed in the Portal's São Paulo zone.
 const value=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(startAt)?`${startAt}-03:00`:startAt;
 if(!Number.isFinite(Date.parse(value)))throw new Error('Data e horário da defesa inválidos para calcular o encerramento da ata.');
 const iso=defenseEndAt(value);
 const phrase=ataTimePhrase(iso);
 return {iso,phrase,label:`${formatDateWithWeekday(iso)} ${phrase}`};
}

export function ataClosingSentence(startAt:string,wording='lavrada a presente ata'):string {
 return `Nada mais havendo a tratar, ${ataClosingTime(startAt).phrase} foi encerrada a sessão e ${wording}, que segue para ser assinada.`;
}
