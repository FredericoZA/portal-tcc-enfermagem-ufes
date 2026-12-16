import {embargoNotice} from './publicationDate';
import type {ProcessData} from '../types';
/** Authorization follows persisted, independent choices; an attachment alone gives no permission. */
export function publicationAuthorizationVariables(p:Pick<ProcessData,'acervo'>):Record<string,string>{
 const work=p.acervo?.publishFullWork===true,abstract=p.acervo?.publishExpandedAbstract===true;
 const date=p.acervo?.publicationNotBefore;
 const approval=date!==undefined?embargoNotice(date).slice(0,-1):'publicação autorizada';
 const line=(allowed:boolean,label:string)=>`${allowed?'☒':'☐'} ${label} — ${allowed?approval:'publicação não autorizada'}.`;
 return {
  PUBLICACAO_TRABALHO_MARCA:work?'☒':'☐',PUBLICACAO_RESUMO_MARCA:abstract?'☒':'☐',
  AUTORIZACAO_PUBLICACAO_ITENS:[line(work,'Trabalho de Conclusão de Curso (monografia completa)'),line(abstract,'Resumo expandido do artigo produzido')].join('\n')
 };
}
export const PUBLICATION_AUTHORIZATION_VARIABLE_KEYS=['PUBLICACAO_TRABALHO_MARCA','PUBLICACAO_RESUMO_MARCA','AUTORIZACAO_PUBLICACAO_ITENS'];

/** Each permission must match its own item. Counting dates alone permits a swapped choice. */
export function termShowsScheduledChoices(p:Pick<ProcessData,'acervo'>,body?:string){
 if(p.acervo?.publicationNotBefore===undefined)return true;
 const normalize=(s:string)=>s.replace(/\s+/g,' ').trim();
 const text=normalize(body||'');
 return publicationAuthorizationVariables(p).AUTORIZACAO_PUBLICACAO_ITENS.split('\n')
   .every(item=>text.split(normalize(item)).length===2);
}
