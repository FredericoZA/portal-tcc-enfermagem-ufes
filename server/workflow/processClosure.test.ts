import test from 'node:test';
import assert from 'node:assert/strict';
import type { SignatureJob } from '../../src/types';
import { DEMO_PROCESSES } from '../../src/services/demoSeed';
import { finalProcessEmailKey } from '../../src/utils/consolidatedEmailNotifications';
import { processEmailMessage } from '../../src/utils/processEmailMessage';
import { publicCalendarView, publicRepositoryView } from '../publicViews';
import { dispatchTrackedEmail, MemoryEmailDeliveryJournal } from '../integrations/trackedGmail';
import { GmailDeliveryError } from '../integrations/gmailDeliveryError';
import { beginProcessClosure, confirmClosureEmail, closureDates } from './processClosure';

test('o encerramento aguarda um único aceite para o TCC e a revisão corretos', async () => {
  const process = structuredClone(DEMO_PROCESSES[0]);
  Object.assign(process,{status:'AGUARDANDO_ASSINATURA',etapaAtual:'ASSINATURA',dataRevision:4});
  beginProcessClosure(process,'2026-12-16T10:00:00Z');
  assert.equal(publicRepositoryView(process).displayPhase,12);
  assert.equal(publicRepositoryView(process).closureEmailPending,true);
  const journal = new MemoryEmailDeliveryJournal();
  const input = {processId:process.id, recipient:'autor@example.org', templateId:'email-conclusao',
    sourceDataRevision:4, idempotencyKey:finalProcessEmailKey(process),subject:'Encerramento',text:'Resumo'};
  let calls=0;
  let now=new Date('2026-12-16T10:00:00Z');
  const ports={journal,now:()=>now,send:async()=>{
    if (++calls===1) throw new GmailDeliveryError('Falha transitória','REJECTED',503);
    return {id:'gmail',threadId:'thread'};
  }};
  const failed=await dispatchTrackedEmail(input,ports);
  confirmClosureEmail(process,failed);
  assert.equal(publicCalendarView(process).closureEmailPending,true);
  assert.equal(process.closureEmailPending,true);
  now=new Date(failed.nextRetryAt!);
  const accepted=await dispatchTrackedEmail(input,ports);
  assert.equal(accepted.status,'ACCEPTED_BY_GMAIL');
  for(const patch of [{processId:'outro'},{templateId:'email-convite'},{sourceDataRevision:3},{idempotencyKey:'copy'}]){
    confirmClosureEmail(process,{...accepted,...patch});
    assert.equal(process.closureEmailPending,true);
  }
  confirmClosureEmail(process,accepted);
  assert.equal(publicRepositoryView(process).closureEmailPending,undefined);
  assert.equal(publicCalendarView(process).closureEmailPending,undefined);
  await dispatchTrackedEmail(input,ports);
  beginProcessClosure(process,now.toISOString());
  assert.equal(process.closureEmailPending,undefined);
  assert.equal(calls,2);
});

test('o resumo usa datas verificadas, a revisão vigente e o último dia inclusivo do embargo',()=>{
  const process = structuredClone(DEMO_PROCESSES[0]);
  process.dataRevision=4;
  process.avaliacao.documentRevision=2;
  process.acervo={...process.acervo,publishFullWork:true,publishExpandedAbstract:false,publicationNotBefore:'2029-01-01'};
  const jobs = ['ATA','TERMO','DECLARACAO'].map((documentType,i)=>({
    processId:process.id,documentType,sourceDataRevision:i===0?2:4,status:'ARCHIVED',driveSignedFileId:'privado',
    signedAt:'2026-12-1'+i+'T13:00:00Z',signers:[],
  })) as SignatureJob[];
  const dates=closureDates(process,jobs);
  const message=processEmailMessage({process,recipient:'autor@example.org',templateId:'email-conclusao',eventCode:'PROCESS_COMPLETED',
    subject:'Encerramento',text:'',baseUrl:'https://portal.example.org',courseName:'Enfermagem',closureDates:dates});
  for(const body of [message.text,message.html.replace(/<[^>]+>/g,'')]){
    for(const line of ['10/12/2026 — Ata assinada','11/12/2026 — Termo de autorização','12/12/2026 — Declaração de participação',
      'Embargo de publicação até 31/12/2028 (inclusive)','a partir de 01/01/2029'])assert.ok(body.includes(line),line);
    assert.doesNotMatch(body,/privado|autor@example.org/);
  }
  jobs[1].sourceDataRevision=3;
  jobs[2].status='SENT';
  assert.deepEqual(closureDates(process,jobs),{ATA:jobs[0].signedAt});
});
