import test from 'node:test';
import assert from 'node:assert/strict';
import {DEMO_PROCESSES} from '../../src/services/demoSeed';
import {calendarError,defenseWeek,checkBooking} from '../../src/utils/defenseWeek';
import {assessBooking,recordBooking} from './defenseWeek';
import {restartReservation} from './reservationReschedule';

const period={start:'2027-08-01',end:'2027-12-17',weekStart:'2027-12-13',weekEnd:'2027-12-17',approvedVenueIds:['venue-1']};
const periods=[period];
const venue='Auditório';
const date='2027-12-13T13:30:00Z';

test('calendário optativo e sem interseções, dias inclusivos, só salas autorizadas',()=>{
  assert.equal(calendarError(periods),undefined);
  assert.ok(calendarError([...periods,period]));
  assert.ok(calendarError([{...period,weekStart:'2027-12-10'}]));
  assert.ok(calendarError([{...period,start:'2026-10-01'}]));
  assert.equal(defenseWeek(undefined,'2027-12-13',venue),undefined);
  assert.equal(defenseWeek(periods,'2027-12-17',venue)?.preapproved,true);
  assert.equal(defenseWeek(periods,'2027-12-13','Sala de reuniões')?.preapproved,false);
  assert.equal(defenseWeek(periods,'2027-12-13','Hospital')?.preapproved,false);
  assert.equal(defenseWeek(periods,'2027-12-13',venue,[{id:'venue-1',department:true,label:venue,aliases:[],active:false}])?.preapproved,false);
  assert.equal(defenseWeek(periods,'2027-12-18',venue),undefined);
  assert.throws(()=>assessBooking(periods,undefined,'2027-12-13T01:00:00Z',venue,''),/Justifique/);
});

test('limite opcional de antecedência e justificativa',()=>{
  const week=defenseWeek([{...period,ordinaryDays:5}],'2027-10-05');
  assert.match(checkBooking(week,'2027-10-05','Motivo','2027-09-29')!,/antecedência/);
  assert.equal(checkBooking(week,'2027-10-05','Motivo','2027-09-30'),undefined);
  assert.match(checkBooking(week,'2027-10-05',' ','2027-10-03')!,/Justifique/);
  assert.equal(checkBooking(defenseWeek(periods,'2027-12-13'),'2027-12-13','','2026-12-01'),undefined);
});

test('recusa passa ao orientador, mantém o protocolo e não volta à secretaria',()=>{
  const p=structuredClone(DEMO_PROCESSES[0]);
  p.defesa={...p.defesa,localStatus:'RECUSADO',departmentResponse:undefined,defenseWeek:{...period,preapproved:false}};
  assert.throws(()=>assessBooking(periods,undefined,date,'Hospital','',p,false),/orientador/);
  assert.throws(()=>assessBooking(periods,undefined,date,'Sala de reuniões','',p,true),/secretaria/);
  const revised=restartReservation(p,p,p.orientador.email,date);
  recordBooking(revised,assessBooking(periods,undefined,date,'Hospital','',p,true),date);
  assert.equal(revised.protocolo,p.protocolo);
  assert.equal(revised.defesa.localStatus,'PENDENTE');
  revised.defesa.local=venue;
  recordBooking(revised,assessBooking(periods,undefined,date,venue,'',p,true),date);
  assert.equal(revised.defesa.departmentResponse?.attribution,'DEFENSE_WEEK');
  assert.equal(revised.defesa.departmentResponse?.revision,revised.defesa.reservationRevision);
  assert.equal(revised.defesa.localStatus,'CONFIRMADO');
});
