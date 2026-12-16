import React from 'react';
import {CalendarDays} from 'lucide-react';
import {embargoNotice,publicationDay,validPublicationDate} from '../utils/publicationDate';

export function PublicationDateField({date,onChange,locked,full,expanded,published}:{
  date?:string;onChange:(date?:string)=>void;locked:boolean;full:boolean;expanded:boolean;published:boolean;
}){
  const items=full?(expanded?'O TCC e o resumo expandido':'O TCC'):'O resumo expandido';
  const scheduled=date!==undefined;
  const label=validPublicationDate(date)?embargoNotice(date):'';
  if(locked&&!scheduled)return null;
  return <section className="portal-publication-date" aria-label="Prazo de publicação">
    <div className="flex flex-wrap items-center gap-2">
      <CalendarDays size={17} aria-hidden="true"/>
      <strong>{locked?'Embargo de publicação':'Quando liberar os arquivos autorizados?'}</strong>
    </div>
    {!locked&&<p>O <strong>embargo de publicação</strong> mantém os arquivos escolhidos fora do acesso público até a data de liberação, mesmo se o processo terminar antes. Você pode concluir o TCC e assinar o termo durante o embargo.</p>}
    {!locked&&<div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <label><input type="radio" name="publicationTiming" checked={!scheduled} onChange={()=>onChange()}/> Sem embargo</label>
      <label><input type="radio" name="publicationTiming" checked={scheduled} onChange={()=>onChange('')}/> Com embargo</label>
      {scheduled&&<label>Primeiro dia de acesso público
        <input type="date" required min={publicationDay()} max="9999-12-31" value={date} onChange={e=>onChange(e.target.value)}/>
      </label>}
    </div>}
    <p aria-live="polite">{scheduled?
      label?<>{items}{full&&expanded?' estão sujeitos':' está sujeito'} ao prazo escolhido. <strong>{label}</strong>{published?' Publicação realizada.':''}</>:
      'Informe o primeiro dia em que o acesso público será permitido.':
      'A publicação depende da assinatura do termo e da conclusão do processo.'}</p>
  </section>;
}
