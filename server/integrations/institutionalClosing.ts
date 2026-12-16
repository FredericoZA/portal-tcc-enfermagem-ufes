import {academicName,facultyRole,recordedAcademicName} from '../../src/utils/personPresentation';
import {DOCUMENT_ISSUER_LINES} from '../../src/utils/institutionalIdentity';
import {formatDateWithWeekday} from '../../src/utils/formatters';
import {officialParticipantLines} from '../../src/utils/officialParticipants';
import type {ProcessData} from '../../src/types';

type Paragraph = {hasObject:boolean;startIndex:number;endIndex:number;text:string;tabId?:string};
type Edit = {start:number;end:number;text:string;tabId?:string};

/** Match converted declaration text without modifying the original runs or Docs indices. */
export function declarationLayoutText(text:string):string{
  return text.normalize('NFC').replace(/[\u200b\ufeff]/g,'').replace(/[ \t\u00a0\u202f]+/g,' ').replace(/[\u00ad\u2010\u2011]/g,'-');
}

/** Main-body paragraphs only: never rewrite source models, headers or signatures. */
function paragraphsOf(document:any,type?:string):Paragraph[]{
  const bodies:Array<{body:any;tabId?:string}>=[];
  const tabs=(items:any[])=>{for(const tab of items||[]){
    if(tab.documentTab?.body||tab.body)bodies.push({body:tab.documentTab?.body||tab.body,tabId:tab.tabProperties?.tabId});
    tabs(tab.childTabs);
  }};
  tabs(document.tabs);
  const target=bodies[0]||(document.body?{body:document.body,tabId:undefined}:undefined);
  const compareText=type==='DECLARACAO'?declarationLayoutText:(text:string)=>text;
  return (target?.body.content||[]).filter((item:any)=>item.paragraph&&Number.isInteger(item.startIndex)&&Number.isInteger(item.endIndex)).map((item:any)=>({
    startIndex:item.startIndex,endIndex:item.endIndex,tabId:target?.tabId,
    hasObject:item.paragraph.elements.some((run:any)=>!run.textRun)||Boolean(item.paragraph.positionedObjectIds?.length),
    text:compareText(item.paragraph.elements.map((run:any)=>run.textRun?.content||'').join('').trim()),
  }));
}

const isIssuer=(text:string)=>/^(?:Comissão (?:de |dos? )?Trabalhos? de Conclusão de Curso(?: do)?|Departamento de Enfermagem|Curso (?:de Graduação em|de) Enfermagem e Obstetrícia(?:\s*[·—–-]?\s*CCS\s*[/—–-]\s*UFES)?|Curso de Enfermagem e Obstetrícia(?:\s*[·—–-]?\s*CCS\s*[/—–-]\s*UFES)?)$/iu.test(text);
const isCombinedIssuer=(text:string)=>/^Comissão (?:de |dos? )?Trabalhos? de Conclusão de Curso do\s+Departamento de Enfermagem$/iu.test(text);
const isIssuerRow=(text:string)=>Boolean(text)&&(isCombinedIssuer(text.replace(/\s+/gu,' '))||
  text.split(/[\r\n\u000b\u2028]+/).every(line=>isIssuer(line.trim())||isCombinedIssuer(line.trim())));
const isCommission=(text:string)=>/^Comissão (?:de |dos? )?Trabalhos? de Conclusão de Curso(?: do)?$/iu.test(text);
const isDate=(text:string)=>/^Vitória\s*(?:[-–—,]\s*)?(?:ES|Espírito Santo)\s*,\s*.+\d/iu.test(text);

/** One closing block, at the end of the letter. Editing actual indices preserves
 * unrelated runs, images, participant signature blocks and the final Docs newline. */
export function institutionalClosingRequests(document:unknown,type:string,issuedAt=new Date()):Array<Record<string,unknown>>{
  const paragraphs=paragraphsOf(document,type);
  if(!paragraphs.length)return [];
  const last=paragraphs.at(-1)!;
  const issuerStart=paragraphs.findIndex(row=>isCommission(row.text));
  let issuerEnd=issuerStart;
  if(issuerStart>=0)while(issuerEnd+1<paragraphs.length&&(isIssuer(paragraphs[issuerEnd+1].text)||!paragraphs[issuerEnd+1].text))issuerEnd++;
  const edits:Edit[]=[];
  const issuer=DOCUMENT_ISSUER_LINES.join('\n');
  const greeting=type==='CONVITE'?paragraphs.find(row=>/^Atenciosamente,?$/iu.test(row.text)):undefined;
  if(type==='ATA'){
    const sessionClosing=paragraphs.findIndex(row=>/Nada mais havendo a tratar,/iu.test(row.text));
    if(sessionClosing>=0){
      for(const row of paragraphs.slice(sessionClosing+1)){
        if(isDate(row.text)||row.text&&row.text.split(/\r?\n/).every(line=>isIssuer(line.trim()))){
          edits.push({start:row.startIndex,end:row===last?row.endIndex-1:row.endIndex,text:'',tabId:row.tabId});
        }
      }
    }
  }else if(type==='CONVITE'){
    const dates=paragraphs.filter(row=>isDate(row.text));
    const date=dates.at(-1)?.text||`Vitória - ES, ${formatDateWithWeekday(issuedAt.toISOString())}.`;
    const closing=`Atenciosamente,\n\n${date}\n\n${issuer}`;
    if(greeting){
      // Avoid accumulating spacer paragraphs after repeated render/readback passes.
      const start=paragraphs.indexOf(greeting);
      const end=issuerStart>start?issuerEnd:start;
      const closingRows=paragraphs.slice(start,end+1);
      if(closingRows.every(row=>row===greeting||isDate(row.text)||isIssuer(row.text)||!row.text)){
        const before=closingRows.map(row=>row.text).join('\n');
        if(before!==closing)edits.push({start:greeting.startIndex,end:paragraphs[end].endIndex-1,text:closing,tabId:greeting.tabId});
        for(const row of dates.filter(row=>row.startIndex<greeting.startIndex||row.startIndex>paragraphs[end].endIndex))edits.push({start:row.startIndex,end:row===last?row.endIndex-1:row.endIndex,text:'',tabId:row.tabId});
      }
    }else if(issuerStart<0){
      edits.push({start:last.endIndex-1,end:last.endIndex-1,text:`\n\n${closing}`,tabId:last.tabId});
      for(const row of dates)edits.push({start:row.startIndex,end:row===last?row.endIndex-1:row.endIndex,text:'',tabId:row.tabId});
    }
  }else if(type==='DECLARACAO'){
    const dateIndex=paragraphs.findIndex(row=>isDate(row.text));
    const declarationIssuerStart=paragraphs.findIndex(row=>isCommission(row.text)||isCombinedIssuer(row.text)||isCommission(row.text.split(/[\r\n\u000b]/)[0]));
    const issuerRows=paragraphs.slice(dateIndex>=0?dateIndex+1:Math.max(declarationIssuerStart,0)).filter(row=>isIssuerRow(row.text));
    if(!issuerRows.length){
      edits.push({start:last.endIndex-1,end:last.endIndex-1,text:`\n\n${issuer}`,tabId:last.tabId});
    }else if(issuerRows.map(row=>row.text).join('\n')!==issuer){
      for(const row of issuerRows.slice(0,-1))edits.push({start:row.startIndex,end:row.endIndex,text:'',tabId:row.tabId});
      const finalIssuer=issuerRows.at(-1)!;
      edits.push({start:finalIssuer.startIndex,end:finalIssuer.endIndex-1,text:issuer,tabId:finalIssuer.tabId});
    }
  }else if(type==='TERMO'){
    // Preserve the signature lines and leave exactly two blank paragraphs.
    let boundary=issuerStart<0?paragraphs.length:issuerStart;
    // A visually empty line may still hold an image. Never cross an object
    // or a non-paragraph element (for example a table) when trimming spacers.
    while(boundary>0&&!paragraphs[boundary-1].text&&!paragraphs[boundary-1].hasObject
      &&(boundary===paragraphs.length||paragraphs[boundary-1].endIndex===paragraphs[boundary].startIndex))boundary--;
    if(boundary>0){
      const signature=paragraphs[boundary-1];
      const tail=paragraphs.slice(boundary,issuerStart<0?paragraphs.length:issuerEnd+1);
      if(tail.some((row,i)=>row.hasObject||row.startIndex!==paragraphs[boundary+i-1].endIndex))return [];
      const end=tail.at(-1)||signature;
      const closing='\n\n\n'+issuer;
      if('\n'+tail.map(row=>row.text).join('\n')!==closing)
        edits.push({start:signature.endIndex-1,end:end.endIndex-1,text:closing,tabId:signature.tabId});
    }
  }else if(issuerStart>=0){
    if(paragraphs.slice(issuerStart,issuerEnd+1).map(row=>row.text).join('\n').trim()!==issuer)edits.push({start:paragraphs[issuerStart].startIndex,end:paragraphs[issuerEnd].endIndex-1,text:issuer,tabId:paragraphs[issuerStart].tabId});
  }else{
    edits.push({start:last.endIndex-1,end:last.endIndex-1,text:`\n\n${issuer}`,tabId:last.tabId});
  }
  return edits.sort((a,b)=>b.start-a.start).flatMap(edit=>{
    const scope=edit.tabId?{tabId:edit.tabId}:{};
    return [...(edit.end>edit.start?[{deleteContentRange:{range:{startIndex:edit.start,endIndex:edit.end,...scope}}}]:[]),...(edit.text?[{insertText:{location:{index:edit.start,...scope},text:edit.text}}]:[])];
  });
}

/** True right alignment, without the old fixed 260pt indent. */
export function institutionalClosingStyleRequests(document:unknown,type?:string):Array<Record<string,unknown>>{
  const paragraphs=paragraphsOf(document,type);
  const issuerStart=paragraphs.findIndex(row=>isCommission(row.text));
  const spacers=new Set<Paragraph>();
  if(type==='DECLARACAO'){
    const date=paragraphs.findIndex(row=>isDate(row.text));
    if(date>0&&paragraphs[date-1].text==='')spacers.add(paragraphs[date-1]);
    if(date>=0&&isCommission(paragraphs[date+3]?.text||'')&&!paragraphs[date+1].text&&!paragraphs[date+2].text){
      spacers.add(paragraphs[date+1]);
      spacers.add(paragraphs[date+2]);
    }
  }
  return paragraphs.filter((row,index)=>spacers.has(row)||isDate(row.text)||/^Atenciosamente,?$/iu.test(row.text)||(index>=issuerStart&&issuerStart>=0&&isIssuer(row.text))).map(row=>({updateParagraphStyle:{
    range:{startIndex:row.startIndex,endIndex:row.endIndex,...(row.tabId?{tabId:row.tabId}:{})},
    paragraphStyle:{alignment:'END',...(spacers.has(row)?{lineSpacing:150}:{}),indentStart:{magnitude:0,unit:'PT'},indentEnd:{magnitude:0,unit:'PT'},spaceAbove:{magnitude:0,unit:'PT'},spaceBelow:{magnitude:0,unit:'PT'}},
    fields:'alignment,indentStart,indentEnd,spaceAbove,spaceBelow'+(spacers.has(row)?',lineSpacing':''),
  }}));
}

export function declarationAcknowledgment(process:ProcessData):string {
  const co=process.coorientador;
  if(!co?.nome?.trim())return '';
  const role=facultyRole(recordedAcademicName(co),'coorientador').toLocaleLowerCase('pt-BR');
  return `Participou também das atividades como ${role} ${academicName(co,'abbreviated')}.`;
}

/** Check the merged copy before exporting either the preview or the official PDF. */
export function assertDeclarationIdentification(document:unknown,process:ProcessData):void {
  const rows=paragraphsOf(document,'DECLARACAO').map(row=>row.text).filter(Boolean);
  const date=rows.findIndex(isDate);
  const closing=rows.slice(date+1).filter(isIssuerRow);
  if(date<0||closing.join('\n')!==DOCUMENT_ISSUER_LINES.join('\n')){
    throw new Error('Confira a data e a identificação da comissão na declaração. O documento deve ter um único bloco institucional após a data.');
  }
  const expected=declarationLayoutText(declarationAcknowledgment(process));
  const mentions=rows.slice(0,date).filter(row=>/^(?:Participou também das atividades como )?coorientador(?:a)?\b/iu.test(row));
  if(expected ? mentions.length!==1||rows[date-1]!==expected : mentions.length>0){
    throw new Error('Confira a menção à coorientação após os examinadores na declaração de participação.');
  }
}

/** Fail closed if a changed model drops a person or joins the board again.
 * Validate the merged identification, rather than counting matches of old phrases. */
export function assertInvitationIdentification(document:unknown,process:ProcessData):void{
  const rows=paragraphsOf(document).flatMap(row=>row.text.split('\n')).map(row=>row.trim());
  for(const person of officialParticipantLines(process)){
    // Academic prefixes may be normalized by the presentation pass; the person's
    // actual name and role must still be a single independent field.
    const name=person.name.replace(/^(?:(?:Prof(?:essor(?:a)?)?\.?ª?\.?|Dr\.?ª?\.?|Dra\.?|Me\.?|Ma\.?)\s+)*/iu,'');
    const count=rows.filter(row=>{
      const colon=row.indexOf(':');if(colon<0)return false;
      const label=row.slice(0,colon).replace(/ e Presidente$/iu,'');
      return label===person.role&&row.slice(colon+1).trim().endsWith(name);
    }).length;
    if(count!==1)throw new Error('A carta-convite deve identificar cada autor, orientador, examinador e coorientador uma única vez, em linhas separadas. Confira os dados e o modelo antes de gerar.');
  }
}
