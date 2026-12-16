import type {ProcessData} from '../types';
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

type AtaProcess=Pick<ProcessData,'defesa'|'avaliacao'>;

export function applyAtaSchedule(text:string,process:AtaProcess):string {
 return text
  .replace(openingTime,(_,prefix:string,initial:string)=>prefix+initial+ataTimePhrase(process.defesa.startAt).slice(1))
  .replace(closingTime,(_,prefix:string,initial:string)=>prefix+initial+ataClosingForProcess(process).phrase.slice(1));
}

// Treat both civil timestamps as São Paulo time, even on UTC servers.
function withZone(value:string):string {
 return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(value) ? `${value}-03:00` : value;
}

/** Documentary closing time; never substitutes the provider's real signature timestamp. */
export function ataClosingTime(startAt:string,generatedAt?:string):{iso:string;label:string;phrase:string}{
 const value=withZone(startAt);
 const start=Date.parse(value);
 if(!Number.isFinite(start))throw new Error('Data e horário da defesa inválidos para calcular o encerramento da ata.');
 const limit=defenseEndAt(value);
 const generated=generatedAt ? Date.parse(withZone(generatedAt)) : NaN;
 // Advance previews and templates without a generation record show the scheduled end.
 const iso=generated>=start && generated<Date.parse(limit)
  ? new Date(generated).toISOString() : limit;
 const phrase=ataTimePhrase(iso);
 return {iso,phrase,label:`${formatDateWithWeekday(iso)} ${phrase}`};
}

export function ataClosingForProcess({defesa,avaliacao}:AtaProcess) {
 return ataClosingTime(defesa.startAt,avaliacao?.ataGeneratedAt ?? avaliacao?.submittedAt);
}

export function ataClosingSentence(process:AtaProcess,wording='lavrada a presente ata'):string {
 return `Nada mais havendo a tratar, ${ataClosingForProcess(process).phrase} foi encerrada a sessão e ${wording}, que segue para ser assinada.`;
}
