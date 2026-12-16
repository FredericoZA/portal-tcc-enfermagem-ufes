import test from 'node:test';
import assert from 'node:assert/strict';
import {institutionalClosingRequests,institutionalClosingStyleRequests,assertInvitationIdentification,assertDeclarationIdentification} from './institutionalClosing';
import {DOCUMENT_ISSUER_LINES} from '../../src/utils/institutionalIdentity';
import {adaptDocumentLanguage} from '../../src/utils/documentLanguage';
import {DEMO_PROCESSES} from '../../src/services/demoSeed';
import {previewProcess} from '../workflow/modelPreview';
import {coadvisorIdentificationRequests,declarationDateLayoutRequests} from './documentPresentation';
import {officialParticipantLines} from '../../src/utils/officialParticipants';

function document(text:string){
 let at=1;return {tabs:[{tabProperties:{tabId:'main'},documentTab:{body:{content:text.split('\n').map(line=>{
  const startIndex=at;at+=line.length+1;return {startIndex,endIndex:at,paragraph:{elements:[{textRun:{content:line+'\n'}}]}};
 })}}}]};
}
function apply(text:string,requests:Array<Record<string,any>>){
 let value=text+'\n';
 for(const request of requests){
  if(request.deleteContentRange){const {startIndex,endIndex}=request.deleteContentRange.range;value=value.slice(0,startIndex-1)+value.slice(endIndex-1);}
  if(request.insertText){const {location,text}=request.insertText;value=value.slice(0,location.index-1)+text+value.slice(location.index-1);}
 }
 return value.replace(/\n$/,'');
}
const issued=new Date('2026-11-04T15:00:00Z');

test('invitation moves the date after Atenciosamente and keeps one complete issuer block',()=>{
 const source=['UNIVERSIDADE FEDERAL DO ESPÍRITO SANTO','CARTA-CONVITE','Vitória-ES, quarta-feira, 4 de novembro de 2026.','Título: Exemplo','Atenciosamente,',...DOCUMENT_ISSUER_LINES].join('\n');
 const output=apply(source,institutionalClosingRequests(document(source),'CONVITE',issued));
 assert.ok(output.indexOf('Título:')<output.indexOf('Atenciosamente,'));
 assert.match(output,/Atenciosamente,\n\nVitória-ES, quarta-feira, 4 de novembro de 2026\.\n\nComissão/);
 assert.equal(output.match(/Vitória/g)?.length,1);
 assert.equal(output.match(/Comissão de Trabalho de Conclusão de Curso/g)?.length,1);
 assert.ok(output.endsWith(DOCUMENT_ISSUER_LINES.join('\n')));
 assert.deepEqual(institutionalClosingRequests(document(output),'CONVITE',issued),[]);
 const styles=institutionalClosingStyleRequests(document(output));
 assert.equal(styles.length,5);
 for(const request of styles as any[]){assert.equal(request.updateParagraphStyle.paragraphStyle.alignment,'END');assert.equal(request.updateParagraphStyle.paragraphStyle.indentStart.magnitude,0);assert.equal(request.updateParagraphStyle.range.tabId,'main');}
});

test('ata removes the duplicate date and issuer after the closing, retaining signatures and letterhead',()=>{
 const closing='Nada mais havendo a tratar, às quinze horas foi encerrada a sessão e lavrada a presente ata, que segue para ser assinada.';
 const opening=['Departamento de Enfermagem','ATA','Aos seis dias do mês de novembro de 2026, foi realizada a defesa.',closing];
 const signatures=['Professora Maria','Orientadora','Professor João','Examinador','Professora Ana','Examinadora','Autora Clara','Aluna autora','Professora Paula','Coorientadora'];
 const footer='Av. Marechal Campos 1468, Maruípe';
 const source=[...opening,'Vitória - ES, sexta-feira, 6 de novembro de 2026.',...signatures,...DOCUMENT_ISSUER_LINES,footer].join('\n');
 const output=apply(source,institutionalClosingRequests(document(source),'ATA',issued));
 assert.equal(output,[...opening,...signatures,footer].join('\n'));
 assert.deepEqual(institutionalClosingRequests(document(output),'ATA',issued),[]);
 assert.deepEqual(institutionalClosingRequests(document([...opening,...signatures].join('\n')),'ATA',issued),[]);
});

test('existing issuer is standardized without changing the model header or actual signatures',()=>{
 const source='CURSO DE GRADUAÇÃO EM ENFERMAGEM E OBSTETRÍCIA\nDECLARAÇÃO\nAssinatura da presidência\nComissão dos Trabalhos de Conclusão de Curso\nDepartamento de Enfermagem\nCurso de Graduação em Enfermagem e Obstetrícia · CCS/UFES';
 const output=apply(source,institutionalClosingRequests(document(source),'DECLARACAO',issued));
 assert.ok(output.startsWith(source.split('\nComissão')[0]));assert.ok(output.endsWith(DOCUMENT_ISSUER_LINES.join('\n')));
});

test('merged invitation fields split each author and examiner without requiring the original markers',()=>{
 const p=structuredClone(DEMO_PROCESSES[0]);p.aluno2={...p.aluno1,nome:'Ana da Silva',email:'ana@example.invalid'};
 const rows=officialParticipantLines(p);const authors=rows.filter(person=>person.key.startsWith('ALUNO_')),examiners=rows.filter(person=>person.key.startsWith('EXAMINADOR_'));
 const source=`Autoria: ${authors.map(person=>person.name).join(' e ')}\nMembros convidados para a banca: ${examiners.map(person=>person.name).join(' e ')}`;
 const output=adaptDocumentLanguage(source,p,'CONVITE');
 for(const person of [...authors,...examiners])assert.ok(output.split('\n').some(line=>line===`${person.role}: ${person.name}`));
 assert.equal(output.split('\n').length,4);
 assert.equal(adaptDocumentLanguage(output,p,'CONVITE'),output,'a second pass must not duplicate the board');
 p.aluno2=null;
 assert.ok(!adaptDocumentLanguage(`Autoria: ${p.aluno1.nome}`,p,'CONVITE').includes('Ana da Silva'));
});

test('invitation validation rejects a missing or repeated identification instead of exporting an incomplete letter',()=>{
 const p=structuredClone(DEMO_PROCESSES[0]);const rows=officialParticipantLines(p).map(person=>`${person.role}: ${person.name}`);
 assert.doesNotThrow(()=>assertInvitationIdentification(document(rows.join('\n')),p));
 assert.throws(()=>assertInvitationIdentification(document(rows.slice(1).join('\n')),p),/linhas separadas/);
 assert.throws(()=>assertInvitationIdentification(document([...rows,rows[0]].join('\n')),p),/linhas separadas/);
});

test('declaration removes the old issuer block and keeps the date and signature',()=>{
 const date='Vitória - ES, segunda-feira, 9 de novembro de 2026.';
 const source=['DECLARAÇÃO','Declaro para os devidos fins.',date,
  'Comissão de Trabalho de Conclusão de Curso do','Departamento de Enfermagem',
  'Curso de Enfermagem e Obstetrícia CCS - UFES','Assinatura da presidência',...DOCUMENT_ISSUER_LINES].join('\n');
 const output=apply(source,institutionalClosingRequests(document(source),'DECLARACAO',issued));
 assert.equal(output,['DECLARAÇÃO','Declaro para os devidos fins.',date,'Assinatura da presidência',...DOCUMENT_ISSUER_LINES].join('\n'));
 assert.deepEqual(institutionalClosingRequests(document(output),'DECLARACAO',issued),[]);
 const styles=institutionalClosingStyleRequests(document(output),'DECLARACAO') as any[];
 assert.equal(styles.length,4);
 assert.ok(styles.every(style=>style.updateParagraphStyle.paragraphStyle.alignment==='END'));
 assert.equal(styles[0].updateParagraphStyle.paragraphStyle.spaceAbove.magnitude,0);
});


test('declaration drops the centered issuer when the template stores it in one paragraph',()=>{
 const source=['DECLARAÇÃO','Vitória - ES, quinta-feira, 15 de outubro de 2026.',
  'Comissão de Trabalho de Conclusão de Curso do Departamento de Enfermagem',...DOCUMENT_ISSUER_LINES].join('\n');
 const output=apply(source,institutionalClosingRequests(document(source),'DECLARACAO',issued));
 assert.equal(output,['DECLARAÇÃO','Vitória - ES, quinta-feira, 15 de outubro de 2026.',...DOCUMENT_ISSUER_LINES].join('\n'));
});

test('declaration includes one separate coadvisor mention after the examiners when registered',()=>{
 const p=structuredClone(DEMO_PROCESSES[0]);
 p.coorientador={...p.orientador,nome:'Paula Souza',email:'paula@example.invalid',tratamento:'Professora',titulacao:'Doutora'};
 const board=p.banca.filter(person=>person.email!==p.orientador.email);
 assert.ok(board.length>0);
 const source=['DECLARAÇÃO',...board.map(person=>`Examinador ${person.nome}`),'Vitória - ES, quinta-feira, 15 de outubro de 2026.'].join('\n');
 const withMention=apply(source,coadvisorIdentificationRequests(document(source),p,'DECLARACAO'));
 assert.match(withMention,/\nParticipou também das atividades como coorientadora Prof\.ª Dr\.ª Paula Souza\.\nVitória/u);
 assert.deepEqual(coadvisorIdentificationRequests(document(withMention),p,'DECLARACAO'),[]);
 p.coorientador=null;
 assert.equal(apply(withMention,coadvisorIdentificationRequests(document(withMention),p,'DECLARACAO')),source);
});

for(const count of [1,2])test(`declaração de participação com ${count} autor(es) e menção opcional`,()=>{
 const {process:p}=previewProcess({},{
  TEM_ALUNO_2:count>1?'Sim':'Não',TEM_COORIENTADOR:'Sim',
  ALUNO_2_TRATAMENTO:'Aluna',
 });
 const authors=[p.aluno1,p.aluno2].flatMap(person=>person?[person.nome]:[]);
 const names=count===1?authors[0]:authors.slice(0,-1).join(', ')+' e '+authors.at(-1);
 const opening='Declaro, para os devidos fins, que a Banca de Trabalho de Conclusão de Curso ';
 const sentence=adaptDocumentLanguage(opening+'do(a)(s) graduando(a)(s) '+names+', intitulada: “Segurança do paciente” foi composta pelos seguintes membros:',p,'DECLARACAO');
 assert.equal(sentence,opening+(count===1?'da graduanda ':'das graduandas ')+names+', intitulada “Segurança do paciente”, foi composta pelos seguintes membros:');
 const board=p.banca.filter(person=>person.email!==p.orientador.email&&person.email!==p.coorientador?.email);
 const lines=['DECLARAÇÃO',sentence,...board.map(person=>'Examinador '+person.nome)];
 const closing=['Vitória - ES, quinta-feira, 15 de outubro de 2026.',...DOCUMENT_ISSUER_LINES];
 const mention='Participou também das atividades como coorientador Prof. Me. Paulo Henrique Souza.';
 const merge=(source:string)=>apply(source,coadvisorIdentificationRequests(document(source),p,'DECLARACAO'));
 const format=(source:string)=>apply(source,declarationDateLayoutRequests(document(source)));
 const legacy=[...lines,'','Coorientador: Antigo',mention,'',...closing].join('\n');
 const expected=[...lines,mention,...closing].join('\n');
 const noMention=[...lines,...closing].join('\n');
 const spaced=['',closing[0],'','',...DOCUMENT_ISSUER_LINES];
 const formatted=[...lines,mention,...spaced].join('\n');
 assert.equal(format(merge(legacy)),formatted);
 assert.equal(format(formatted),formatted);
 assert.equal(merge(noMention),expected);
 assert.equal(merge(expected),expected);
 const styles=declarationDateLayoutRequests(document(formatted)).map(item=>item.updateParagraphStyle);
 assert.deepEqual(styles.map(item=>item.paragraphStyle.alignment),['END','START']);
 assert.equal(styles[1].paragraphStyle.spaceAbove.magnitude,12);
 p.coorientador=null;
 assert.equal(format(merge(legacy)),[...lines,...spaced].join('\n'));
 assert.equal(merge(expected),noMention);
 assert.equal(merge(noMention),noMention);
});

test('termo separa o último signatário da Comissão por duas linhas, sem acumular espaços',()=>{
 const issuer=DOCUMENT_ISSUER_LINES.join('\n');
 for(const signature of ['Maria Silva\nAluna autora','Maria Silva\nAluna autora\nJoão Lima\nAluno autor']){
  for(const suffix of ['', '\n', '\n'+issuer, '\n\n'+issuer, '\n\n\n\n'+issuer]){
   const source=signature+suffix;
   const output=apply(source,institutionalClosingRequests(document(source),'TERMO'));
   assert.equal(output,signature+'\n\n\n'+issuer);
   assert.deepEqual(institutionalClosingRequests(document(output),'TERMO'),[]);
   assert.ok((institutionalClosingStyleRequests(document(output),'TERMO') as any[]).every(item=>item.updateParagraphStyle.paragraphStyle.alignment==='END'));
  }
 }
});

test('termo preserva imagem no último parágrafo ao separar a Comissão',()=>{
 const model=document('Maria\n\uFFFC');
 const image=model.tabs[0].documentTab.body.content[1];
 image.paragraph.elements=[{inlineObjectElement:{inlineObjectId:'assinatura'}},{textRun:{content:'\n'}}] as any;
 assert.deepEqual(institutionalClosingRequests(model,'TERMO'),[
  {insertText:{location:{index:image.endIndex-1,tabId:'main'},text:'\n\n\n'+DOCUMENT_ISSUER_LINES.join('\n')}}
 ]);
});

test('declaration normalizes one line before the date and two before the commission on readback',()=>{
 const date='Vitória - ES, quarta-feira, 9 de dezembro de 2026.';
 const board='Examinadora Prof.ª Ma. Ana Silva';
 const mention='Participou também das atividades como coorientadora Prof.ª Dr.ª Maria da Silva.';
 for(const body of [board,board+'\n'+mention]){
  const expected=[body,'',date,'','',...DOCUMENT_ISSUER_LINES].join('\n');
  for(const blanks of [0,1,2,4]){
   const gap=Array(blanks).fill('');
   const source=[body,...gap,date,...gap,...DOCUMENT_ISSUER_LINES].join('\n');
   const requests=declarationDateLayoutRequests(document(source));
   for(const r of requests)assert.equal((r.insertText?.location??r.deleteContentRange?.range??r.updateParagraphStyle.range).tabId,'main');
   assert.equal(apply(source,requests),expected);
  }
  const missing=[body,date].join('\n');
  const closed=apply(missing,institutionalClosingRequests(document(missing),'DECLARACAO'));
  assert.equal(apply(closed,declarationDateLayoutRequests(document(closed))),expected);
  assert.ok(declarationDateLayoutRequests(document(expected)).every(r=>r.updateParagraphStyle));
  const styles=institutionalClosingStyleRequests(document(expected),'DECLARACAO') as any[];
  assert.equal(styles.filter(r=>r.updateParagraphStyle.paragraphStyle.lineSpacing===150).length,3);
  assert.ok(styles.every(r=>r.updateParagraphStyle.paragraphStyle.spaceAbove.magnitude===0&&r.updateParagraphStyle.paragraphStyle.spaceBelow.magnitude===0));
 }
});

test('declaration leaves a signature between the date and the issuer intact',()=>{
 const source=['Examinador','','Vitória - ES, 9 de dezembro de 2026.','','Assinatura da presidência',...DOCUMENT_ISSUER_LINES].join('\n');
 assert.equal(apply(source,declarationDateLayoutRequests(document(source))),source);
});

test('declaration without coadvisor separates the final examiner from a date with typographic spaces',()=>{
 const board=['Orientadora e Presidente Prof.ª Dr.ª Maria Silva','Examinador Prof. Me. João Silva','Examinadora Prof.ª Ma. Ana Silva'];
 const issuer=DOCUMENT_ISSUER_LINES.map(line=>line.replaceAll(' ','\u00a0'));
 for(const hyphen of ['-','\u00ad','\u2011']){
  const date='Vitória - ES, segunda-feira, 7 de dezembro de 2026.'.replaceAll(' ','\u00a0').replaceAll('-',hyphen);
  const source=[...board,date,'','',...issuer].join('\n');
  const expected=[...board,'',date,'','',...issuer].join('\n');
  const formatted=apply(source,declarationDateLayoutRequests(document(source)));
  assert.equal(formatted,expected);
  assert.deepEqual(institutionalClosingRequests(document(formatted),'DECLARACAO'),[]);
  const styles=institutionalClosingStyleRequests(document(formatted),'DECLARACAO') as any[];
  assert.equal(styles.filter(r=>r.updateParagraphStyle.paragraphStyle.lineSpacing===150).length,3);
  assert.equal(apply(formatted,declarationDateLayoutRequests(document(formatted))),expected);
 }
});

test('prévia da declaração mostra a coorientação por padrão, sem alterar as demais amostras',()=>{
 const sample=previewProcess({}, {}, 'DECLARACAO');
 assert.equal(sample.process.coorientador?.nome,'Paulo Henrique Souza');
 assert.equal(previewProcess({},{TEM_COORIENTADOR:'Não'},'DECLARACAO').process.coorientador,null);
 for(const type of ['ATA','TERMO','CONVITE'] as const)assert.equal(previewProcess({}, {}, type).process.coorientador,null);
});

test('a declaração conserva apenas o bloco à direita e a menção cadastrada após a banca',()=>{
 const date='Vitória - ES, quinta-feira, 15 de outubro de 2026.';
 const board=['DECLARAÇÃO','Orientadora e Presidente Prof.ª Dr.ª Maria Silva','Examinadora Prof.ª Ma. Beatriz Oliveira Santos','Examinador Prof. Dr. Rafael\u00a0Almeida Lima'];
 const legacy=['Comissão  de Trabalho de Conclusão de Curso do\u000bDepartamento\u200b de Enfermagem',...DOCUMENT_ISSUER_LINES];
 for(const registered of [true,false]){
  const {process:p}=previewProcess({},{TEM_COORIENTADOR:registered?'Sim':'Não',COORIENTADOR_NOME:'Paula Souza',COORIENTADOR_TRATAMENTO:'Professora',COORIENTADOR_TITULACAO:'Doutora'},'DECLARACAO');
  const mention='Participou também das atividades como coorientadora Prof.ª Dr.ª Paula Souza.';
  const source=[...board,date,'','',...legacy].join('\n');
  const merged=apply(source,coadvisorIdentificationRequests(document(source),p,'DECLARACAO'));
  assert.throws(()=>assertDeclarationIdentification(document(merged),p),/comissão/);
  const closed=apply(merged,institutionalClosingRequests(document(merged),'DECLARACAO'));
  const result=apply(closed,declarationDateLayoutRequests(document(closed)));
  const expected=[...board,...(registered?[mention]:[]),'',date,'','',...DOCUMENT_ISSUER_LINES].join('\n');
  assert.equal(result,expected);
  assert.doesNotThrow(()=>assertDeclarationIdentification(document(result),p));
  assert.throws(()=>assertDeclarationIdentification(document(registered?result.replace(mention,''):result.replace(date,mention+'\n'+date)),p),/coorientação/);
  assert.deepEqual(institutionalClosingRequests(document(result),'DECLARACAO'),[]);
  assert.deepEqual(coadvisorIdentificationRequests(document(result),p,'DECLARACAO'),[]);
 }
});
