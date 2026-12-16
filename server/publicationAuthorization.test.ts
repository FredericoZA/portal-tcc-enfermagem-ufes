import {createProfessionalPdf} from './documents/simplePdf';
import {buildProcessVariables} from './workflow/runtime';
import test from 'node:test';
import assert from 'node:assert/strict';
import {DEMO_PROCESSES} from '../src/services/demoSeed';
import {publicationAuthorizationVariables,termMatchesAuthorization} from '../src/utils/publicationAuthorization';
import {documentVariables} from '../src/utils/documentVariables';
import {adaptDocumentLanguage} from '../src/utils/documentLanguage';
import {authorizationSignatureLayoutRequests,presentationEditRequests} from './integrations/documentPresentation';
import {academicName} from '../src/utils/personPresentation';
const fixture=()=>{const p=structuredClone(DEMO_PROCESSES[0]);p.aluno1.tratamento='Aluna';p.aluno2=null;p.orientador={...p.orientador,nome:'Maria Silva',tratamento:'Professora',titulacao:'Doutora'};return p;};
test('term states each persisted permission independently and never infers consent from attached files',()=>{
 for(const [work,abstract] of [[true,false],[false,true],[true,true],[false,false]]){
  const p=fixture();p.acervo={...p.acervo,publishFullWork:work,publishExpandedAbstract:abstract,trabalhoCompletoFileUrl:'private.pdf',resumoExpandidoFileUrl:'private-resumo.pdf'};
  const vars=publicationAuthorizationVariables(p);assert.equal(vars.PUBLICACAO_TRABALHO_MARCA,work?'☒':'');assert.equal(vars.PUBLICACAO_RESUMO_MARCA,abstract?'☒':'');
  assert.equal(documentVariables(p).AUTORIZACAO_PUBLICACAO_ITENS,vars.AUTORIZACAO_PUBLICACAO_ITENS);
  const trusted=buildProcessVariables({process:p,eventCode:'TEST',actorEmail:'master@portal.local',actorRoles:[],extraVariables:{AUTORIZACAO_PUBLICACAO_ITENS:'CONSENTIMENTO FALSO',PUBLICACAO_TRABALHO_MARCA:'X'}});assert.equal(trusted.AUTORIZACAO_PUBLICACAO_ITENS,vars.AUTORIZACAO_PUBLICACAO_ITENS);assert.equal(trusted.PUBLICACAO_TRABALHO_MARCA,vars.PUBLICACAO_TRABALHO_MARCA);
  const source='Eu, Ana Silva, e a orientadora Professora Doutora Maria Silva, AUTORIZAMOS a postagem da Monografia ou Resumo Expandido do Artigo produzido, em site do Curso de Graduação em Enfermagem do CCS/UFES.';
  const out=adaptDocumentLanguage(source,p,'TERMO');assert.match(out,/AUTORIZAMOS:\n/);assert.ok(out.includes(vars.AUTORIZACAO_PUBLICACAO_ITENS));assert.match(out,/no repositório público do Curso de Graduação em Enfermagem do CCS\/UFES/);assert.doesNotMatch(out,/Monografia ou|em site|Professora Doutora/);assert.match(out,/Prof\.ª Dr\.ª Maria Silva/);assert.equal(adaptDocumentLanguage(out,p,'TERMO'),out);
 }
});
test('signature compaction is bounded to the existing authorization names and retains both students',()=>{
 const p=fixture();p.aluno2={...p.aluno1,nome:'Bruno Lima',tratamento:'Aluno'};
 let offset=1;const texts=['CABEÇALHO\n','Texto da autorização\n','Vitória - ES, 15 de outubro de 2026.\n','\n','\n',academicName(p.orientador,'abbreviated')+'\n','Orientadora\n','\n','\n',p.aluno1.nome+'\n','Aluna\n','\n',p.aluno2.nome+'\n','Aluno\n'];
 const content=texts.map(text=>{const entry={startIndex:offset,endIndex:offset+text.length,paragraph:{elements:[{textRun:{content:text}}]}};offset+=text.length;return entry;});
 const requests=authorizationSignatureLayoutRequests({body:{content}},p);assert.ok(requests.some(r=>r.deleteContentRange));assert.ok(requests.some(r=>r.updateParagraphStyle?.range.startIndex===content[12].startIndex));
 assert.ok(requests.every(r=>(r.deleteContentRange?.range||r.updateParagraphStyle.range).startIndex>=content[3].startIndex));
 for(const r of requests.filter(r=>r.deleteContentRange)){const {startIndex,endIndex}=r.deleteContentRange.range;assert.equal(texts.join('').slice(startIndex-1,endIndex-1).trim(),'');}
 const order=requests.map(r=>(r.deleteContentRange?.range||r.updateParagraphStyle.range).startIndex);assert.deepEqual(order,[...order].sort((a,b)=>b-a));
});

test('local PDF preserves authorization check marks in the limited font fallback',()=>{
 const p=fixture();p.acervo={...p.acervo,publishFullWork:true,publishExpandedAbstract:false};
 const pdf=createProfessionalPdf({title:'TESTE TERMO',protocol:'TESTE',body:publicationAuthorizationVariables(p).AUTORIZACAO_PUBLICACAO_ITENS});
 assert.ok(pdf.toString('latin1').includes('[X]'));assert.ok(!pdf.toString('latin1').includes('[ ]'));
});

import {finalDocumentsEmail} from '../src/utils/finalDocumentsEmail';
test('embargo somente no TCC completo no termo e no e-mail de encerramento',()=>{
 for(const [publishFullWork,publishExpandedAbstract] of [[true,false],[true,true]]){
  const p=fixture();
  p.acervo={...p.acervo,publishFullWork,publishExpandedAbstract,publicationNotBefore:'2028-01-01'};
  const source='Eu, Ana Silva, e a orientadora Professora Doutora Maria Silva, AUTORIZAMOS a postagem da Monografia ou Resumo Expandido do Artigo produzido, em site do Curso de Graduação em Enfermagem do CCS/UFES.';
  const text=adaptDocumentLanguage(source,p,'TERMO');
  const items=publicationAuthorizationVariables(p).AUTORIZACAO_PUBLICACAO_ITENS;
  assert.ok(text.includes(items));
  assert.match(items,/Embargo de publicação até 31\/12\/2027 \(inclusive\)/);
  assert.equal(termMatchesAuthorization(p,text.replace('31/12/2027','30/12/2027')),false);
  assert.ok(termMatchesAuthorization(p,text));
  assert.equal(termMatchesAuthorization(p,text.replace('01/01/2028','31/12/2027')),false);
  assert.equal(termMatchesAuthorization(p,text.replace('☒','☐')),false);
  items.split('\n').forEach((line,i)=>assert.equal(line.includes('a partir de 01/01/2028'),i===0));
  const message=finalDocumentsEmail({process:p,baseUrl:'https://example.invalid',recipient:'test@example.invalid',courseName:'Enfermagem'});
  assert.ok(message.bodyText.includes('a partir de 01/01/2028'));
  assert.doesNotMatch(text+message.bodyText,/após a assinatura do termo e a conclusão do processo/i);
  if(publishExpandedAbstract)assert.match(message.bodyText,/Resumo expandido — Acesso público autorizado sem embargo/);
 }
});

test('as seis combinações imprimem somente as autorizações assinaladas e rejeitam texto indevido',()=>{
 for(const full of ['private','public','embargo'])for(const abstract of [false,true]){
  const p=fixture();
  p.acervo={...p.acervo,publishFullWork:full!=='private',publishExpandedAbstract:abstract,
    publicationNotBefore:full==='embargo'?'2029-01-01':undefined};
  const items=publicationAuthorizationVariables(p).AUTORIZACAO_PUBLICACAO_ITENS;
  const count=Number(full!=='private')+Number(abstract);
  assert.equal((items.match(/☒/gu)||[]).length,count);
  assert.equal(items.includes('TCC completo'),full!=='private');
  assert.equal(items.includes('Resumo expandido'),abstract);
  assert.equal(items.includes('31/12/2028'),full==='embargo');
  assert.equal(items.includes('01/01/2029'),full==='embargo');
  assert.doesNotMatch(items,/☐|não autorizada/iu);
  assert.equal(termMatchesAuthorization(p,items),count>0);
  assert.equal(termMatchesAuthorization(p,items+'\n☐ Resumo expandido'),false);
  assert.equal(termMatchesAuthorization(p,items+'\n☒ Arquivo adicional'),false);
  assert.equal(termMatchesAuthorization(p,items+'\n'+items),false);
  assert.equal(termMatchesAuthorization(p,items.replace('☒','')),false);
  if(!count)assert.equal(items,'');
 }
});

test('o parágrafo institucional em trechos do Google Docs perde a alternativa genérica antes da assinatura',()=>{
 const runs=['Eu (nós), Ana Silva, e o(a) orientador(a) Maria Silva, ', 'AUTORIZO(amos)',
  ' a postagem da Monografia ou Resumo Expandido do Artigo produzido, em site do Curso de Graduação em Enfermagem do CCS/UFES.\n'];
 const source=runs.join('');
 const paragraph={elements:runs.map(content=>({textRun:{content}}))};
 const doc={body:{content:[{startIndex:1,endIndex:source.length+1,paragraph}]}};
 for(const full of ['private','public','embargo'])for(const abstract of [false,true]){
  if(full==='private'&&!abstract)continue;
  const p=fixture();
  p.acervo={...p.acervo,publishFullWork:full!=='private',publishExpandedAbstract:abstract,
    publicationNotBefore:full==='embargo'?'2029-01-01':undefined};
  let rendered=' '+source; // O primeiro índice editável no documento é 1.
  for(const request of presentationEditRequests(doc,p,'TERMO')){
   const range=request.deleteContentRange?.range,insert=request.insertText;
   if(range)rendered=rendered.slice(0,range.startIndex)+rendered.slice(range.endIndex);
   if(insert)rendered=rendered.slice(0,insert.location.index)+insert.text+rendered.slice(insert.location.index);
  }
  assert.doesNotMatch(rendered,/Monografia ou|não autorizada|☐/iu);
  assert.equal(rendered.includes('Resumo expandido'),abstract);
  assert.equal(rendered.includes('TCC completo'),full!=='private');
  assert.equal(rendered.includes('31/12/2028'),full==='embargo');
  assert.ok(termMatchesAuthorization(p,rendered));
 }
});
