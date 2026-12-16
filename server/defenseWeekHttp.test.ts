import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DEMO_PROCESSES,DEMO_MEMBERSHIPS,INITIAL_SETTINGS} from '../src/services/demoSeed';
import {MANAGED_DEFENSE_LOCATIONS} from '../src/utils/reservationLocation';

import {DEFAULT_OPERATIONAL_CONFIG} from '../src/utils/operationalConfig';
test('HTTP: semana de defesas exige motivo e gera comprovante sem enviar pedido à secretaria',{timeout:45000},async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),'portal-department-confirm-'));
 const p=structuredClone(DEMO_PROCESSES[0]);p.acervo.submittedAt=undefined;p.avaliacao={status:'PENDENTE'};p.status='AGUARDANDO_CONFIRMACAO_LOCAL';p.etapaAtual='CONFIRMACAO_LOCAL';p.defesa={...p.defesa,local:'Auditório',alternateLocation:'Sala de reuniões',localStatus:'PENDENTE',invitationDriveFileId:undefined,invitationSentAt:undefined,locationProof:undefined};
 p.aluno2={...p.aluno1,nome:'Segundo autor',email:'second-author@example.invalid'};
 const custom=structuredClone(p);custom.id='custom-room';custom.protocolo='TCC-2026-9000';custom.defesa.local='Auditório do Hospital Universitário — prédio externo';custom.defesa.alternateLocation=undefined;custom.defesa.startAt='2027-12-02T12:00:00Z';custom.defesa.endAt='2027-12-02T13:30:00Z';
 custom.defesa.localStatus='RECUSADO';
 custom.defesa.defenseWeek={weekStart:'2027-12-13',weekEnd:'2027-12-17',preapproved:false,justification:'Reunião da banca'};
 custom.defesa.departmentResponse={decision:'UNAVAILABLE',revision:0,respondedAt:'2027-12-01T14:00:00Z',respondedBy:'department@example.invalid',startAt:custom.defesa.startAt,endAt:custom.defesa.endAt};
 const defensePeriods=[{start:'2027-08-01',end:'2027-12-17',weekStart:'2027-12-13',weekEnd:'2027-12-17',approvedVenueIds:['venue-1']}];
 const settings={...INITIAL_SETTINGS,integrationStudio:{revision:1,brandKit:{},workflowStages:[],formTemplates:[],docTemplates:[],emailTemplates:[],
   operationalConfig:{...DEFAULT_OPERATIONAL_CONFIG,reservation:{...DEFAULT_OPERATIONAL_CONFIG.reservation,defensePeriods}}},emailConfig:{...INITIAL_SETTINGS.emailConfig,roomReservationDepartmentEmail:'department@example.invalid'},documentModels:{CONVITE:{driveFileId:'fixture-model'}}};
 const memberships=DEMO_MEMBERSHIPS.filter(m=>m.processId===p.id);
 await writeFile(path.join(directory,'portal-state.json'),JSON.stringify({settings,processes:[p,custom],memberships:[...memberships,...memberships.map(m=>({...m,id:`${m.id}-custom`,processId:custom.id}))],signatureJobs:[]}));
 const port=46700+Math.floor(Math.random()*500),base=`http://127.0.0.1:${port}`,secret='department-test-secret-0123456789abcdef';
 const child=spawn(process.execPath,['--import','tsx','server.ts'],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),PORTAL_PUBLIC_URL:base,APP_URL:base,PORTAL_DATA_DIR:directory,PORTAL_PERSISTENCE_PROVIDER:'local_file',PORTAL_ALLOW_INSECURE_DEMO_AUTH:'true',PORTAL_ALLOW_LOCAL_OTP_STORE:'true',PORTAL_ALLOW_LOCAL_SECRET_STORE:'true',PORTAL_SESSION_SECRET:secret,PORTAL_OTP_PEPPER:'department-otp-secret-0123456789abcdef',ASTEN_INTEGRATION_ENABLED:'false',SUPABASE_URL:'',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:'',VERCEL:''},stdio:'ignore'});
 const disk=async()=>JSON.parse(await readFile(path.join(directory,'portal-state.json'),'utf8'));
 try{
  const deadline=Date.now()+25000;
  while(true){
    try{if((await fetch(base+'/api/health')).ok)break;}catch{}
    if(Date.now()>deadline||child.exitCode!==null)throw Error('Servidor não iniciou');
    await new Promise(resolve=>setTimeout(resolve,150));
  }
  const propose=(date:string)=>fetch(base+'/api/processes/'+p.id+'/reservation-change',{
    method:'POST',headers:{'content-type':'application/json','x-demo-user-email':p.aluno1.email},
    body:JSON.stringify({date,time:'09:00',locationChoice:MANAGED_DEFENSE_LOCATIONS[0],expectedDataRevision:p.dataRevision})
  });
  const missing=await propose('2027-12-06');
  assert.equal(missing.status,400);
  assert.equal((await missing.json()).code,'DEFENSE_WEEK');
  const approved=await propose('2027-12-13');
  assert.equal(approved.status,202);
  const saved=await approved.json();
  assert.equal(saved.defesa.departmentResponse?.attribution,'DEFENSE_WEEK');
  assert.equal(saved.defesa.localStatus,'CONFIRMADO');
  const until=Date.now()+10000;
  let state=await disk();
  while(Date.now()<until&&!(state.emailDeliveries||[]).some((j:any)=>j.templateId==='email-comprovante-reserva')){
    await new Promise(resolve=>setTimeout(resolve,150));state=await disk();
  }
  assert.equal((state.formArchiveJobs||[]).filter((j:any)=>j.formType==='CONFIRMACAO_LOCAL').length,1);
  const emails=(state.emailDeliveries||[]).filter((e:any)=>e.processId===p.id);
  assert.ok(!emails.some((e:any)=>e.templateId==='email-reserva'));
  assert.ok(!state.auditLogs.some((row:any)=>row.action==='COMPROVANTE_AGUARDA_CONVERSA_ORIGINAL'));
  const receipts=emails.filter((e:any)=>e.templateId==='email-comprovante-reserva');
  assert.equal(receipts.length,1);
  assert.deepEqual([receipts[0].recipient,...receipts[0].additionalRecipients].sort(),
    [p.aluno1.email,p.aluno2.email,p.orientador.email].sort());
  const replay=await propose('2027-12-13');
  assert.equal(replay.status,409);
  const replaceRoom=(email:string)=>fetch(base+'/api/processes/'+custom.id+'/reservation-change',{
    method:'POST',headers:{'content-type':'application/json','x-demo-user-email':email},
    body:JSON.stringify({date:'2027-12-06',time:'14:30',locationChoice:'__OUTRO_LOCAL__',
      customLocation:'Sala do Hospital Escola',justification:'Banca externa',expectedDataRevision:custom.dataRevision})
  });
  assert.equal((await replaceRoom(custom.aluno1.email)).status,400);
  const reassigned=await replaceRoom(custom.orientador.email);
  assert.equal(reassigned.status,202);
  const update=await reassigned.json();
  assert.equal(update.protocolo,custom.protocolo);
  assert.equal(update.defesa.defenseWeek.justification,'Banca externa');
  assert.equal(update.defesa.reservationHistory.at(-1).departmentResponse.decision,'UNAVAILABLE');
  assert.equal(update.defesa.reservationHistory.at(-1).defenseWeek.justification,'Reunião da banca');
  assert.equal((await disk()).formArchiveJobs.filter((j:any)=>j.formType==='CONFIRMACAO_LOCAL').length,1);
 }finally{
  child.kill();await rm(directory,{recursive:true,force:true});
 }
});
