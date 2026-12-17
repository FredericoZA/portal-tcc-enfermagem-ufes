import React from 'react';
import {embargoNotice,publicationDay,validPublicationDate,publicationDateLabel,earliestEmbargoRelease,publicationDateError} from '../utils/publicationDate';

type FullWorkChoice='private'|'public'|'embargo';
function Option({name,value,label,selected,onSelect}:{
  name:string;value:string;label:string;selected:boolean;onSelect:()=>void;
}){
  return <label className="portal-repository-choice flex items-center gap-2 rounded-lg border border-[var(--portal-border)] px-3 py-2">
    <input type="radio" name={name} value={value} checked={selected} onChange={onSelect}/>
    <span>{label}</span>
  </label>;
}

export function FullWorkPublicationField({authorized,date,onChange,locked,published,legacy}:{
  authorized:boolean;date?:string;onChange:(authorized:boolean,date?:string)=>void;locked:boolean;published:boolean;legacy:boolean;
}){
  const choice:FullWorkChoice=!authorized?'private':date===undefined?'public':'embargo';
  const scheduled=choice==='embargo';
  const dateError=!locked&&date?publicationDateError(date,true):undefined;
  return <fieldset className="portal-publication-options" disabled={locked}>
    <legend>Publicação do TCC completo</legend>
    <div className="portal-publication-radios">
      <Option name="fullWorkPublication" value="private" label="Não autorizar" selected={choice==='private'} onSelect={()=>onChange(false)}/>
      <Option name="fullWorkPublication" value="public" label="Autorizar" selected={choice==='public'} onSelect={()=>onChange(true)}/>
      {!legacy&&<Option name="fullWorkPublication" value="embargo" label="Autorizar com embargo" selected={scheduled} onSelect={()=>onChange(true,'')}/>}
    </div>
    {scheduled&&<div className="portal-publication-date">
      {!locked&&<label>Primeiro dia de acesso público
        <input type="date" required min={earliestEmbargoRelease()} max="9999-12-31" value={date} onChange={e=>onChange(true,e.target.value)}/>
      </label>}
      <p className="font-semibold" aria-live="polite">{dateError || (validPublicationDate(date)
        ? published && date<=publicationDay() ? 'Embargo encerrado. Acesso público liberado a partir de '+publicationDateLabel(date)+'.' : embargoNotice(date)
        : 'Informe o primeiro dia de acesso público ao TCC completo.')}</p>
      <p>O embargo adia somente o acesso público ao TCC completo. A declaração e o encerramento do processo seguem normalmente.</p>
    </div>}
    {!scheduled&&<p>{authorized?'O TCC completo poderá ser publicado sem embargo.':'O PDF é obrigatório e ficará em acesso restrito.'}</p>}
  </fieldset>;
}

export function AbstractPublicationField({authorized,attached,locked,onChange}:{
  authorized:boolean;attached:boolean;locked:boolean;onChange:(authorized:boolean)=>void;
}){
  return <fieldset className="portal-publication-options" disabled={locked || !attached}>
    <legend>Publicação do resumo expandido</legend>
    <div className="portal-publication-radios">
      <Option name="abstractPublication" value="private" label="Não autorizar" selected={attached && !authorized} onSelect={()=>onChange(false)}/>
      <Option name="abstractPublication" value="public" label="Autorizar" selected={attached && authorized} onSelect={()=>onChange(true)}/>
    </div>
    <p>{attached ? 'O embargo do TCC não se aplica ao resumo expandido.'
      : locked ? 'Resumo expandido não anexado.' : 'Anexe o PDF do resumo expandido para escolher uma opção.'}</p>
  </fieldset>;
}
