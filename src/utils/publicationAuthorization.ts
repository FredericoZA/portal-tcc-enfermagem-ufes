import {recordedRestriction} from './publicationRestriction';
import {embargoNotice} from './publicationDate';
import type {ProcessData} from '../types';

/** Consent comes from the saved choices, never from the presence of a file. */
export function publicationAuthorizationVariables(p:Pick<ProcessData,'acervo'>):Record<string,string>{
 const work=p.acervo?.publishFullWork===true,abstract=p.acervo?.publishExpandedAbstract===true;
 const date=p.acervo?.publicationNotBefore;
 const items:string[]=[];
 if(work){
  const notice=date===undefined?'Publicação autorizada sem embargo.':embargoNotice(date);
  items.push('☒ Trabalho de Conclusão de Curso (TCC completo) — '+notice);
 }
 if(abstract)items.push('☒ Resumo expandido do artigo produzido — Publicação autorizada.');
 const warning=recordedRestriction(p.acervo?.publicationChange);
 if(items.length&&warning)items.push('',warning.heading,warning.text);
 return {
  PUBLICACAO_TRABALHO_MARCA:work?'☒':'',PUBLICACAO_RESUMO_MARCA:abstract?'☒':'',
  AUTORIZACAO_PUBLICACAO_ITENS:items.join('\n')
 };
}
export const PUBLICATION_AUTHORIZATION_VARIABLE_KEYS=['PUBLICACAO_TRABALHO_MARCA','PUBLICACAO_RESUMO_MARCA','AUTORIZACAO_PUBLICACAO_ITENS'];

/** Verify the actual rendered list for every term, including immediate publication. */
export function termMatchesAuthorization(p:Pick<ProcessData,'acervo'>,body?:string){
 if(!body||(!p.acervo?.publishFullWork&&p.acervo?.publicationNotBefore!==undefined))return false;
 const items=publicationAuthorizationVariables(p).AUTORIZACAO_PUBLICACAO_ITENS;
 if(!items||/[☐□]|publicação não autorizada/iu.test(body))return false;
 const normalize=(s:string)=>s.replace(/\s+/g,' ').trim();
 const text=normalize(body),expected=normalize(items);
 if(text.split(expected).length!==2)return false;
 const outside=text.replace(expected,'');
 return !/☒|embargo de publicação até|acesso público permitido somente a partir|resumo expandido do artigo produzido|\(TCC completo\)/iu.test(outside);
}
