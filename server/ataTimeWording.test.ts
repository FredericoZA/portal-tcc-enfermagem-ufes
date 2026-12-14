import test from 'node:test';
import assert from 'node:assert/strict';
import {DEMO_PROCESSES} from '../src/services/demoSeed';
import {generateOfficialDocumentText} from '../src/utils/documentTemplateEngine';
import {adaptDocumentLanguage} from '../src/utils/documentLanguage';
import {presentationEditRequests} from './integrations/documentPresentation';

const fixture=(startAt:string)=>{
 const p=structuredClone(DEMO_PROCESSES[0]);
 p.defesa.startAt=startAt;
 return p;
};
const closing='Nada mais havendo a tratar, foi encerrada a sessão e lavrada a presente ata que será assinada.';

test('a ata escreve as duas horas por extenso e preserva a data e o parecer',()=>{
 const p=fixture('2026-12-09T12:00:00.000Z');
 const template='Às <<Hora de Início da Defesa>> do dia <<Data da Defesa (por extenso total)>>, foi instalada a sessão. A entrevista ocorreu às 08:45 do dia anterior. '+closing;
 const text=generateOfficialDocumentText('ATA',p,template);
 assert.equal(text,'Às nove horas do dia quarta-feira, nove de dezembro de dois mil e vinte e seis, foi instalada a sessão. A entrevista ocorreu às 08:45 do dia anterior. Nada mais havendo a tratar, às dez horas e trinta minutos foi encerrada a sessão e lavrada a presente ata, que segue para ser assinada.');
 assert.equal(adaptDocumentLanguage(text,p,'ATA'),text);
 assert.equal(generateOfficialDocumentText('CONVITE',p,'Horário: <<Hora de Início da Defesa>>'),'Horário: 09:00');
});

test('os marcadores atuais e antigos da ata concordam em horas e minutos',()=>{
 const p=fixture('2026-12-09T01:01:00');
 for(const marker of ['<<Hora de Início da Defesa (por extenso)>>','<<hora de inicio da defesa (extenso)>>','{{DEFESA_HORA}}']){
  const text=generateOfficialDocumentText('ATA',p,'Às '+marker+' do dia da defesa. '+closing);
  assert.match(text,/^À uma hora e um minuto do dia/);
  assert.match(text,/às duas horas e trinta e um minutos foi encerrada/);
 }
 assert.match(generateOfficialDocumentText('ATA',p,'-CAMPO_04-'),/à uma hora e um minuto$/);
 assert.match(generateOfficialDocumentText('ATA',p,'{{ATA_ENCERRAMENTO_DATA_HORA}}'),/às duas horas e trinta e um minutos$/);
});

test('a montagem no Google Docs corrige horários numéricos separados em trechos e mantém a redação editada',()=>{
 const p=fixture('2026-12-09T09:30:00-03:00');
 const runs=['Às 09',':30 do dia da defesa. Nada mais havendo a tratar, às ','10:30 foi encerrada a sessão e redigida esta ata.'];
 const doc=(values:string[])=>({body:{content:[{startIndex:1,paragraph:{elements:values.map(content=>({textRun:{content}}))}}]}});
 let text=runs.join('');
 for(const req of presentationEditRequests(doc(runs),p,'ATA')){
  if(req.deleteContentRange){
   const {startIndex,endIndex}=req.deleteContentRange.range;
   text=text.slice(0,startIndex-1)+text.slice(endIndex-1);
  }else{
   const i=req.insertText.location.index-1;
   text=text.slice(0,i)+req.insertText.text+text.slice(i);
  }
 }
 assert.equal(text,'Às nove horas e trinta minutos do dia da defesa. Nada mais havendo a tratar, às onze horas foi encerrada a sessão e redigida esta ata.');
 assert.deepEqual(presentationEditRequests(doc([text]),p,'ATA'),[]);
});

test('a prévia anterior acompanha o reagendamento e preserva o parecer e a redação do orientador',()=>{
 const p=fixture('2026-12-09T14:31:00-03:00');
 p.defesa.endAt='2026-12-09T15:31:00-03:00';
 const draft='Às nove horas do dia da defesa. Coleta às 09:15 do dia anterior. Nada mais havendo a tratar, às dez horas foi encerrada a sessão e redigida esta ata.';
 const updated=adaptDocumentLanguage(draft,p,'ATA');
 assert.equal(updated,'Às quatorze horas e trinta e um minutos do dia da defesa. Coleta às 09:15 do dia anterior. Nada mais havendo a tratar, às dezesseis horas e um minuto foi encerrada a sessão e redigida esta ata.');
 assert.equal(adaptDocumentLanguage(updated,p,'ATA'),updated);
});
