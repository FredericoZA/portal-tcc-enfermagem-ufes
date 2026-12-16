import {findDefenseVenue, type DefenseVenue} from './reservationLocation';
import {saoPauloCalendarDate} from './formatters';

export interface DefensePeriod {
  start: string;
  end: string;
  weekStart: string;
  weekEnd: string;
  approvedVenueIds: string[];
  ordinaryDays?: number;
}

export const REASON_KEY = 'JUSTIFICATIVA_FORA_DA_SEMANA';
export const reasonLabel = 'Por que a defesa será realizada fora da Semana de Defesas de TCC?';
const day = 86400000;
const validDate = (value: string) => typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;

export function calendarError(periods?: DefensePeriod[]) {
  if(periods===undefined)return;
  if(!Array.isArray(periods))return 'Calendário de defesas inválido.';
  for(const [i,p] of periods.entries()){
    if(!p || ![p.start,p.end,p.weekStart,p.weekEnd].every(validDate) || p.start<'2027-01-01'
      || p.start>p.weekStart || p.weekStart>p.weekEnd || p.weekEnd>p.end
      || Date.parse(p.weekEnd)-Date.parse(p.weekStart)>6*day)
      return 'Informe um período a partir de 2027 e uma semana de até sete dias dentro dele.';
    if(periods.slice(0,i).some(other=>other.start<=p.end && p.start<=other.end))
      return 'Os períodos letivos não podem se sobrepor.';
    if(!Array.isArray(p.approvedVenueIds)||p.approvedVenueIds.some(id=>typeof id!=='string'||!id.trim()))
      return 'Confira os locais pré-autorizados.';
    if(p.ordinaryDays!==undefined&&(!Number.isSafeInteger(p.ordinaryDays)||p.ordinaryDays<0))
      return 'A antecedência deve ser um número inteiro de dias igual ou superior a zero.';
  }
}

export function defenseWeek(periods: DefensePeriod[] | undefined, date: string, location='', venues?: readonly DefenseVenue[]) {
  if(!periods?.length || !validDate(date) || calendarError(periods))return;
  const period=periods.find(p=>p.start<=date && date<=p.end);
  if(!period)return;
  const outside=date<period.weekStart || date>period.weekEnd;
  const venue=findDefenseVenue(location,venues);
  const preapproved=Boolean(!outside && venue?.department && venue.active && period.approvedVenueIds.includes(venue.id));
  return {period,outside,preapproved};
}

export function checkBooking(week:ReturnType<typeof defenseWeek>, date:string, reason:unknown, today=saoPauloCalendarDate()) {
  if(!week?.outside)return;
  const days=week.period.ordinaryDays;
  if(days!==undefined && Date.parse(date)-Date.parse(today)>days*day)
    return 'Fora da Semana de Defesas, a antecedência máxima para reserva é de '+days+' dia(s).';
  if(typeof reason!=='string'||!reason.trim())return 'Justifique a defesa fora da Semana de Defesas de TCC.';
  if(reason.trim().length>1000)return 'Use até 1.000 caracteres na justificativa.';
}
