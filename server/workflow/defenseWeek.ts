import type {ProcessData} from '../../src/types';
import type {DefensePeriod} from '../../src/utils/defenseWeek';
import {calendarError,checkBooking,defenseWeek} from '../../src/utils/defenseWeek';
import {saoPauloCalendarDate} from '../../src/utils/formatters';
import {isManagedDefenseLocation,type DefenseVenue} from '../../src/utils/reservationLocation';
import {isDefenseReservationDeclined} from '../../src/utils/defenseReservationState';

export function assessBooking(periods:DefensePeriod[]|undefined, venues:DefenseVenue[]|undefined,
  startAt:string,local:string,reason:unknown, previous?:ProcessData,advisor=false){
  const date=saoPauloCalendarDate(new Date(startAt));
  const week=defenseWeek(periods,date,local,venues);
  const issue=calendarError(periods) || checkBooking(week,date,reason);
  if(issue)throw new Error(issue);
  if(previous?.defesa.defenseWeek && isDefenseReservationDeclined(previous)){
    if(!advisor)throw new Error('Após a recusa, cabe ao orientador escolher outro local no mesmo processo.');
    if(!week?.preapproved && isManagedDefenseLocation(local,venues))
      throw new Error('Escolha um local alternativo que não exija novo pedido à secretaria.');
  }
  if(!week)return;
  const {weekStart,weekEnd}=week.period;
  return {weekStart,weekEnd,preapproved:week.preapproved,
    ...(week.outside?{justification:String(reason).trim()}:{})};
}

export function recordBooking(p:ProcessData, week:ProcessData['defesa']['defenseWeek'], now:string) {
  const d=p.defesa;
  if(!week){delete d.defenseWeek;return;}
  d.defenseWeek=week;
  if(!week.preapproved)return;
  const actor='Pré-autorização do departamento na Semana de Defesas de TCC';
  d.localStatus='CONFIRMADO';
  d.localConfirmedAt=now;
  d.localConfirmedBy=actor;
  d.localEvidenceUrl='/api/processes/'+p.id+'/location-proof/download';
  d.departmentResponse={attribution:'DEFENSE_WEEK',revision:d.reservationRevision||0,
    decision:'CONFIRMED',respondedBy:actor,respondedAt:now,local:d.local,startAt:d.startAt,endAt:d.endAt};
}
