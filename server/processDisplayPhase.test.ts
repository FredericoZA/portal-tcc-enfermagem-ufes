import test from 'node:test';
import assert from 'node:assert/strict';
import {processPhase,processWithDisplayPhase} from '../src/utils/documentSignatureState';
import {getProcessProgress} from '../src/utils/formatters';

test('andamento acompanha os arquivos da revisão corrente e dispensa o termo sem publicação',()=>{
 const process:any={id:'p',etapaAtual:'ASSINATURA',dataRevision:3,avaliacao:{status:'CONCLUIDO'}};
 const jobs:any[]=[];
 const phase=()=>processPhase(process,jobs);
 assert.equal(phase(),6);
 jobs.push({processId:'p',documentType:'ATA',sourceDataRevision:2,status:'ARCHIVED',driveSignedFileId:'arquivo'});
 assert.equal(phase(),7);
 process.acervo={submittedAt:'2026-12-15',publishFullWork:true};
 jobs.push({processId:'p',documentType:'TERMO',sourceDataRevision:2,status:'SENT'});
 assert.equal(phase(),8);
 jobs[1].sourceDataRevision=3;
 assert.equal(phase(),9);
 Object.assign(jobs[1],{status:'ARCHIVED',driveSignedFileId:'arquivo'});
 assert.equal(phase(),10);
 process.acervo.publishFullWork=false;
 jobs.pop();
 assert.equal(phase(),10);
 assert.equal(processWithDisplayPhase(process,jobs).termWaived,true);
 jobs.push({processId:'p',documentType:'DECLARACAO',sourceDataRevision:3,status:'SENT'});
 assert.equal(phase(),11);
 assert.match(getProcessProgress(processWithDisplayPhase(process,jobs)).label,/11\/12: Assinatura da declaração/);
 jobs[1].status='SIGNED';
 assert.equal(phase(),12);
 process.status='CONCLUIDO';
 assert.equal(phase(),12);
});

test('encerramento pendente e concluído compartilham a fase 12 sem antecipar os 100%',()=>{
 const pending = {status:'CONCLUIDO' as const, etapaAtual:'CONCLUIDO' as const, displayPhase:12, closureEmailPending:true};
 assert.equal(getProcessProgress(pending).label,'Em encerramento');
 assert.equal(getProcessProgress({...pending, displayPhase:13}).label,'Em encerramento');
 assert.equal(getProcessProgress({status:'AGUARDANDO_ASSINATURA', etapaAtual:'ASSINATURA', displayPhase:12}).label,'Em encerramento');
 assert.ok(getProcessProgress(pending).percent<100);
 for (const displayPhase of [12,13]) {
   const done = getProcessProgress({...pending, displayPhase, closureEmailPending:undefined});
   assert.equal(done.percent,100);
   assert.equal(done.label,'Processo concluído');
 }
});

import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {EtapaProgressBar} from '../src/components/EtapaProgressBar';

test('a faixa termina em Concluído e nunca oferece o envio automático como etapa',()=>{
 const render=(phase:number,closed:boolean)=>renderToStaticMarkup(createElement(EtapaProgressBar,{
   currentEtapa:phase===11?'ASSINATURA':'CONCLUIDO',phase,closed,termWaived:true
 }));
 const signing=render(11,false);
 const closing=render(12,false);
 const finished=render(12,true);
 for(const html of [signing,closing,finished,render(13,true)]){
   assert.equal(html.match(/<li /g)?.length,12);
   assert.equal(html.match(/data-progress-state="skipped"/g)?.length,2);
   assert.doesNotMatch(html,/E-mail final|E-mail de encerramento/i);
   assert.equal(html.match(/>Concluído<\/span>/g)?.length,1);
 }
 assert.match(signing,/Etapa 11 de 12 · Assinatura da declaração/);
 assert.match(closing,/Em encerramento/);
 assert.doesNotMatch(closing,/aria-current="step"|Processo concluído/);
 assert.match(finished,/Processo concluído/);
 assert.match(finished,/aria-current="step" aria-label="Concluído\./);
});

import {repositoryStage} from '../src/components/ProgressIndicator';
import {PROCESS_PHASES} from '../src/utils/processStagePresentation';
import {DEMO_PROCESSES} from '../src/services/demoSeed';
import {projectPublicCalendarData} from './publicCalendarData';
import {buildPublicRepository} from './publicViews';

test('as três tabelas acompanham a mesma revisão em todas as 12 etapas',()=>{
 const p=structuredClone(DEMO_PROCESSES[0]);
 p.defesa.localStatus='CONFIRMADO';
 p.status='AGUARDANDO_ASSINATURA';
 p.avaliacao={status:'CONCLUIDO'};
 p.dataRevision=3;
 delete p.acervo.submittedAt;
 const jobs:any[]=[];
 const check=(phase:number)=>{
  const repository=buildPublicRepository([p],[],jobs)[0] as unknown as typeof p;
  const calendar=projectPublicCalendarData({processes:[p],signatureJobs:jobs}).processes[0];
  const mine=processWithDisplayPhase(p,jobs);
  const stage=repositoryStage(repository);
  assert.equal(repository.displayPhase,phase);
  assert.deepEqual(repositoryStage(mine),stage);
  assert.deepEqual(repositoryStage(calendar),stage);
  if(phase<12)assert.equal(stage.text,phase+' · '+PROCESS_PHASES[phase-1].label);
  return stage.text;
 };
 for(const [index,stage] of (['CADASTRO','AGENDAMENTO','CONVITE','DEFESA','AVALIACAO','ASSINATURA'] as const).entries()){
  p.etapaAtual=stage;
  check(index+1);
 }
 jobs.push({processId:p.id,documentType:'ATA',sourceDataRevision:2,status:'ARCHIVED',driveSignedFileId:'arquivo'});
 check(7);
 p.acervo={...p.acervo,submittedAt:'2026-12-15',publishFullWork:true};
 check(8);
 jobs.push({processId:p.id,documentType:'TERMO',sourceDataRevision:3,status:'SENT'});
 check(9);
 Object.assign(jobs[1],{status:'ARCHIVED',driveSignedFileId:'arquivo'});
 check(10);
 jobs.push({processId:p.id,documentType:'DECLARACAO',sourceDataRevision:3,status:'SENT'});
 check(11);
 jobs[2].status='SIGNED';
 assert.equal(check(12),'Em encerramento');
 p.status='CONCLUIDO';
 assert.equal(check(12),'Concluído');
 assert.equal(repositoryStage({...p,legacyRecord:true}).text,'Registro histórico');
});
