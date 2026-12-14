import React from 'react';
import {calendarError,type DefensePeriod} from '../utils/defenseWeek';
import {findDefenseVenue,type DefenseVenue} from '../utils/reservationLocation';

export function DefenseWeekSettings({periods=[],locations,venues,change}:{
  periods?:DefensePeriod[]; locations:string[]; venues?:DefenseVenue[]; change:(periods:DefensePeriod[])=>void;
}){
  const issue=calendarError(periods);
  const rooms=locations.map(name=>findDefenseVenue(name,venues)).filter(v=>v?.active&&v.department);
  return <details className="portal-card mb-4 p-4 text-sm">
    <summary className="cursor-pointer font-bold">Semana de Defesas de TCC</summary>
    <p className="my-3">Selecione a última semana de aulas aprovada pelo departamento. Fora dela, a defesa exige justificativa. Períodos sem configuração mantêm o fluxo atual.</p>
    {periods.map((period,index)=>{
      const update=(patch:Partial<DefensePeriod>)=>change(periods.map((p,i)=>index===i?{...p,...patch}:p));
      return <fieldset key={index} className="mb-3 space-y-3 rounded-lg border p-3">
        <legend className="font-semibold">Período letivo {index+1}</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {([['start','Início do período'],['end','Fim do período'],['weekStart','Início da semana'],['weekEnd','Fim da semana']] as const).map(([field,label])=>
            <label key={field}>{label}<input className="portal-input" type="date" min="2027-01-01" value={period[field]} onChange={e=>update({[field]:e.target.value})}/></label>)}
        </div>
        <label className="block">Antecedência máxima fora da semana, em dias
          <input type="number" min={0} className="portal-input" placeholder="Manter prazo atual" value={period.ordinaryDays??''} onChange={e=>update({ordinaryDays:e.target.value===''?undefined:Number(e.target.value)})}/>
        </label>
        <p className="font-semibold">Locais pré-autorizados pelo departamento nessa semana</p>
        {rooms.map(v=>v&&<label className="flex items-center gap-2" key={v.id}>
          <input type="checkbox" checked={period.approvedVenueIds.includes(v.id)} onChange={e=>update({approvedVenueIds:e.target.checked?[...period.approvedVenueIds,v.id]:period.approvedVenueIds.filter(id=>id!==v.id)})}/>{v.label}
        </label>)}
        <button type="button" className="text-red-800 underline" onClick={()=>change(periods.filter((_,i)=>i!==index))}>Remover período</button>
      </fieldset>;
    })}
    {issue&&<p role="alert" className="mb-3 text-red-800">{issue}</p>}
    <button type="button" className="portal-action" onClick={()=>change([...periods,{start:'',end:'',weekStart:'',weekEnd:'',approvedVenueIds:[]}])}>Adicionar período letivo</button>
  </details>;
}
