import React from 'react';
import type { ProcessData } from '../types';
import { activeEmbargoDate, embargoEndLabel, embargoNotice } from '../utils/publicationDate';

export function EmbargoNote({process,compact=false}:{process:Pick<ProcessData,'acervo'>;compact?:boolean}){
  const date=activeEmbargoDate(process.acervo);
  if(!date)return null;
  return <span className="mt-1 block whitespace-normal text-xs font-semibold normal-case text-[var(--portal-brand-header)]" title={embargoNotice(date)}>
    {compact?'Embargo até ':'TCC sob embargo de publicação até '}{embargoEndLabel(date)}
  </span>;
}
