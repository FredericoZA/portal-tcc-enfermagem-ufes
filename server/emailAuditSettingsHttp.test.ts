import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,type ChildProcess} from 'node:child_process';
import {createHmac,randomBytes} from 'node:crypto';
import {createServer} from 'node:net';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DEMO_PROCESSES,INITIAL_SETTINGS} from '../src/services/demoSeed';
import {initialEmailDelivery} from './integrations/trackedGmail';
import {MANAGED_DEFENSE_LOCATIONS} from '../src/utils/reservationLocation';

const master='master@audit-settings.invalid';
const president='president@audit-settings.invalid';
const student='student@audit-settings.invalid';
const registrationAuthor='cadastro-teste@edu.ufes.br';
const examiner='examiner@audit-settings.invalid';
const advisor='advisor@audit-settings.invalid';
const previousMaster='former-master@audit-settings.invalid';
const recipient='recipient@audit-settings.invalid';
const preservedEmailConfig={roomReservationDepartmentEmail:'department@audit-settings.invalid',senderLabel:'Preserved sender',replyTo:'reply@audit-settings.invalid'};

const isolatedRuntime=String.raw`
import dotenv from 'dotenv';
dotenv.config=()=>({parsed:{}});
let messages=0;
globalThis.fetch=async(input,init={})=>{
  const url=new URL(typeof input==='string'||input instanceof URL?String(input):input.url);
  if(url.href==='https://oauth2.googleapis.com/token')return Response.json({access_token:'synthetic-access-token',expires_in:3600});
  if(url.href==='https://gmail.googleapis.com/gmail/v1/users/me/messages/send'){
    const body=JSON.parse(String(init.body));
    const raw=Buffer.from(body.raw,'base64url').toString('utf8');
    process.send?.({kind:'gmail',raw});
    if(raw.includes('To: rejeitado-teste@example.invalid\r\n'))return Response.json({error:{message:'Synthetic Gmail rejection'}},{status:550});
    return Response.json({id:'synthetic-message-'+(++messages),threadId:'synthetic-thread'});
  }
  process.send?.({kind:'unexpected-network',origin:url.origin});
  throw new Error('External providers are blocked in this fixture.');
};
const {saveIntegrationSecret}=await import('./server/integrations/integrationSecrets.ts');
await saveIntegrationSecret('google_workspace','synthetic-refresh-token',{email:'sender@audit-settings.invalid'});
await import('./server.ts');
`;

async function fixture(options:{registrationContactCheck?:boolean;auditEmailsEnabled?:boolean;installationId?:string;otpDeliveryMode?:'gmail'|'log';recoveryScope?:boolean}={}){
  const directory=await mkdtemp(path.join(tmpdir(),'portal-email-audit-http-'));
  const stateFile=path.join(directory,'portal-state.json');
  const secret=randomBytes(40).toString('hex');
  const process=structuredClone(DEMO_PROCESSES[0]);process.id='audit-settings-process';process.aluno1.email=student;process.aluno2=null;process.orientador.email=advisor;
  const mail=(key:string,text='Aviso operacional de teste sem credenciais.')=>initialEmailDelivery({processId:process.id,protocol:process.protocolo,recipient,cc:[advisor],subject:`Aviso de Teste ${key}`,text,templateId:'fixture-audit-operational',idempotencyKey:`audit-setting-${key}`},new Date('2026-01-01T12:00:00Z'));
  const oldMail=(key:string)=>{const record={...mail(key),cc:[advisor,previousMaster],auditCopyEmail:previousMaster,auditCopyMode:'operational' as const};delete record.workflowCc;return record;};
  const deliveries=[mail('on'),mail('off'),oldMail('old-off'),oldMail('old-on'),mail('sensitive','Seu código de acesso é 123456. Ele expira em 10 minutos.'),
    mail('type-selection')];
  const state={settings:{...structuredClone(INITIAL_SETTINGS),masterEmail:master,ownerEmail:master,commissionPresidentEmail:president,calendarId:'',driveRootFolderId:'',
      ...(options.installationId?{installationProfile:{...structuredClone(INITIAL_SETTINGS.installationProfile),installationId:options.installationId}}:{}),
      emailConfig:{...preservedEmailConfig,...(options.auditEmailsEnabled===undefined?{}:{auditEmailsEnabled:options.auditEmailsEnabled})}},
    processes:[process],memberships:[{id:'student-membership',processId:process.id,email:student,roles:['STUDENT'],active:true},{id:'examiner-membership',processId:process.id,email:examiner,roles:['EXAMINER'],active:true}],
    authorizedStudents:[student,examiner].map((email,index)=>({id:`audit-access-${index}`,email,nome:'Pessoa de Teste',active:true,roles:[index?'EXAMINER':'STUDENT'],accessType:index?'EXAMINER':'STUDENT',origin:'MASTER_LIST',processIds:[process.id],createdBy:master,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()})),
    signatureJobs:[],emailDeliveries:deliveries,auditLogs:[false,true].map(enabled=>({id:`historical-audit-${enabled}`,action:'ALTERACAO_CONFIGURACOES',entityType:'settings',entityId:'global',actorEmail:master,actorRoles:['MASTER_ADMIN'],timestamp:'2026-01-01T12:00:00Z',before:{emailConfig:{...preservedEmailConfig,auditEmailsEnabled:enabled}}}))};
  if(options.registrationContactCheck){
    state.authorizedStudents.push({id:'registration-contact-fixture',email:registrationAuthor,nome:'Aluno teste',active:true,roles:['STUDENT'],accessType:'STUDENT',origin:'MASTER_LIST',processIds:[],createdBy:master,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()});
  }
  if(options.recoveryScope){
    const other={...structuredClone(process),id:'other-recovery-process',protocolo:'TCC - 00999'};
    state.processes.push(other);
    const scopedState=state as typeof state & {reminders:unknown[]};
    scopedState.reminders=[process,other].map(p=>({id:'reminder-'+p.id,processId:p.id,status:'FAILED',recipient,ordinal:1,dueDate:'2026-01-01',policyId:'fixture',milestone:'fixture'}));
    for(const p of [process,other])state.emailDeliveries.push({...mail('reminder-'+p.id),id:'delivery-'+p.id,processId:p.id,idempotencyKey:'reminder:reminder-'+p.id,status:'ACCEPTED_BY_GMAIL'});
    state.emailDeliveries.push({...mail('other-process'),id:'other-pending-email',processId:other.id});
  }
  await writeFile(stateFile,JSON.stringify(state));
  const inherited=Object.fromEntries(['PATH','HOME','TMPDIR','LANG','TZ'].filter(key=>globalThis.process.env[key]).map(key=>[key,globalThis.process.env[key]]));
  let child:ChildProcess|undefined;
  let base='',output='';
  const sent:string[]=[],unexpected:string[]=[];
  const stop=async()=>{if(child&&child.exitCode===null&&child.signalCode===null){const ended=new Promise<void>(resolve=>child!.once('exit',()=>resolve()));child.kill('SIGTERM');await ended;}};
  const start=async()=>{
    const socket=createServer();await new Promise<void>(resolve=>socket.listen(0,'127.0.0.1',resolve));
    const port=(socket.address() as {port:number}).port;await new Promise<void>((resolve,reject)=>socket.close(error=>error?reject(error):resolve()));
    base=`http://127.0.0.1:${port}`;
    child=spawn(globalThis.process.execPath,['--import','tsx','--input-type=module','-e',isolatedRuntime],{cwd:globalThis.process.cwd(),env:{...inherited,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),VERCEL:'',PORTAL_DATA_DIR:directory,
      PORTAL_PUBLIC_URL:base,APP_URL:base,PORTAL_PERSISTENCE_PROVIDER:'local_file',PORTAL_LOCAL_REVIEW_DATA:'false',PORTAL_ALLOW_INSECURE_DEMO_AUTH:'false',PORTAL_TEST_DOCUMENT_RENDERER:'false',
      PORTAL_ALLOW_LOCAL_OTP_STORE:'true',PORTAL_ALLOW_LOCAL_SECRET_STORE:'true',PORTAL_SESSION_SECRET:secret,PORTAL_OTP_PEPPER:randomBytes(40).toString('hex'),PORTAL_SECRET_ENCRYPTION_KEY:randomBytes(32).toString('hex'),
      PORTAL_OTP_DELIVERY_MODE:options.otpDeliveryMode||'log',ASTEN_INTEGRATION_ENABLED:'false',SUPABASE_URL:'',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:'',GOOGLE_OAUTH_CLIENT_ID:'synthetic-client',GOOGLE_OAUTH_CLIENT_SECRET:'synthetic-client-secret'},stdio:['ignore','pipe','pipe','ipc']});
    child.stdout?.on('data',chunk=>{output=(output+chunk).slice(-4000);});child.stderr?.on('data',chunk=>{output=(output+chunk).slice(-4000);});
    child.on('message',(message:unknown)=>{if(!message||typeof message!=='object')return;const event=message as {kind?:string;raw?:string;origin?:string};if(event.kind==='gmail'&&event.raw)sent.push(event.raw);if(event.kind==='unexpected-network'&&event.origin)unexpected.push(event.origin);});
    const deadline=Date.now()+20000;
    while(Date.now()<deadline){try{if((await fetch(base+'/api/health')).ok)return;}catch{}if(child.exitCode!==null)break;await new Promise(resolve=>setTimeout(resolve,100));}
    throw new Error('Email audit fixture did not start: '+output);
  };
  const session=(email:string)=>{const issuedAt=Math.floor(Date.now()/1000),payload=Buffer.from(JSON.stringify({sessionId:randomBytes(24).toString('base64url'),uid:`email:${email}`,email,emailVerified:true,authTime:issuedAt,issuedAt,expiresAt:issuedAt+3600,isDemo:false,method:'EMAIL_OTP'})).toString('base64url');return `portal_tcc_session=${payload}.${createHmac('sha256',secret).update(payload).digest('base64url')}`;};
  try{await start();}catch(error){await stop();await rm(directory,{recursive:true,force:true});throw error;}
  const request=(route:string,email=master,method='GET',body?:unknown)=>fetch(base+route,{method,headers:{'Content-Type':'application/json',Origin:base,...(email?{cookie:session(email)}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {request,sent,unexpected,deliveries,
    state:async()=>JSON.parse(await readFile(stateFile,'utf8')),
    settings:async()=>{const response=await request('/api/settings');assert.equal(response.status,200);return response.json();},
    toggle:async(enabled:boolean)=>{const response=await request('/api/admin/settings',master,'PATCH',{emailConfig:{auditEmailsEnabled:enabled}});assert.equal(response.status,200,await response.clone().text());},
    retry:async(index:number)=>{const response=await request(`/api/admin/email-deliveries/${deliveries[index].id}/retry`,master,'POST',{auditCopyEmail:'ignored-destination@audit-settings.invalid'});assert.equal(response.status,200,await response.clone().text());return response.json();},
    messages:async(count:number)=>{const deadline=Date.now()+5000;while(sent.length<count&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,20));assert.equal(sent.length,count);return sent;},
    restart:async()=>{await stop();await start();},
    close:async()=>{await stop();await rm(directory,{recursive:true,force:true});},
  };
}

const directTo=(raw:string)=>raw.match(/^To: (.*)\r?$/m)?.[1].trim().split(/,\s*/)||[];
const cc=(raw:string)=>raw.match(/^Cc: (.*)\r?$/m)?.[1].trim().split(/,\s*/)||[];
const decodedMessage=(raw:string)=>[...raw.matchAll(/Content-Transfer-Encoding: base64\r?\n\r?\n([A-Za-z0-9+/=\r\n]+)/g)]
  .map(part=>Buffer.from(part[1].replace(/\s/g,''),'base64').toString('utf8')).join('\n');

test('registration contact links confirm only the exact current address, including after the TCC is created', {timeout:45_000}, async()=>{
  const f=await fixture({auditEmailsEnabled:true,registrationContactCheck:true});
  try{
    const schema=await f.request('/api/forms/registration-schema',registrationAuthor).then(response=>response.json());
    const draftPath='/api/registration/draft';
    const requestPath='/api/registration/contact-check';
    const addresses={ORIENTADOR_EMAIL:'orientador-teste@ufes.br',EXAMINADOR_2_EMAIL:'externa-teste@example.invalid',EXAMINADOR_3_EMAIL:'rejeitado-teste@example.invalid'};
    const answers={ALUNO_1_NOME:'Aluno Teste',ALUNO_1_EMAIL:registrationAuthor,TEM_ALUNO_2:'Não',TEM_COORIENTADOR:'Não',
      ORIENTADOR_NOME:'Orientador Teste',EXAMINADOR_2_DOCENTE_ATIVO: 'Não',EXAMINADOR_2_NOME:'Examinadora Teste',EXAMINADOR_2_INSTITUICAO:'Instituição de Teste',
      EXAMINADOR_3_DOCENTE_ATIVO: 'Não',
      EXAMINADOR_3_NOME:'Examinador Teste',EXAMINADOR_3_INSTITUICAO:'Instituição de Teste',
      TITULO:'Trabalho de teste',DEFESA_DATA_HORA:'2030-10-30T14:00',DEFESA_LOCAL:MANAGED_DEFENSE_LOCATIONS[0],...addresses};
    const saveDraft=(expectedRevision:number,extra:Record<string,unknown>={})=>f.request(draftPath,registrationAuthor,'PUT',{
      expectedRevision,schemaRevision:schema.revision,section:2,answers:{...answers,...extra},
    });
    const send=(fieldKey:keyof typeof addresses,email=addresses[fieldKey],actor=registrationAuthor)=>f.request(requestPath,actor,'POST',{fieldKey,email});
    const getDraft=()=>f.request(draftPath,registrationAuthor).then(response=>response.json());
    const linkFrom=(raw:string)=>new URL(decodedMessage(raw).match(/https?:\/\/[^\s]+\/api\/registration\/confirm-contact\/[A-Za-z0-9_-]+/)![0]).pathname;

    const saved=await saveDraft(0);
    assert.equal(saved.status,200,await saved.clone().text());
    assert.equal((await send('ORIENTADOR_EMAIL',addresses.ORIENTADOR_EMAIL,'')).status,401);
    assert.equal((await send('ORIENTADOR_EMAIL','other@example.invalid')).status,400);
    assert.equal((await send('ORIENTADOR_EMAIL')).status,200);
    const firstMail=(await f.messages(1))[0];
    const firstLink=linkFrom(firstMail);
    assert.deepEqual(directTo(firstMail),[addresses.ORIENTADOR_EMAIL]);
    assert.deepEqual(cc(firstMail),[]);
    assert.doesNotMatch(decodedMessage(firstMail),/Trabalho de teste|Aluno Teste/);
    assert.ok(!JSON.stringify(await f.state()).includes(firstLink));
    assert.equal((await send('ORIENTADOR_EMAIL')).status,429);
    const opened=await f.request(firstLink,'');
    assert.equal(opened.status,200);
    assert.match(opened.headers.get('cache-control')||'',/no-store/);
    assert.equal(opened.headers.get('referrer-policy'),'origin');
    const confirmationHtml=await opened.text();
    assert.match(confirmationHtml,/<form method="post"><button type="submit">Confirmar meu e-mail/);
    assert.ok(!confirmationHtml.includes(firstLink));
    assert.equal((await getDraft()).contactChecks.ORIENTADOR_EMAIL.confirmedAt,undefined);
    const confirmed=await f.request(firstLink,'','POST');
    assert.equal(confirmed.status,200);
    assert.match(await confirmed.text(),/E-mail confirmado no Portal/);
    assert.ok((await getDraft()).contactChecks.ORIENTADOR_EMAIL.confirmedAt);
    assert.match(await (await f.request(firstLink,'','POST')).text(),/já está confirmado/);

    assert.equal((await send('EXAMINADOR_2_EMAIL')).status,200);
    const staleLink=linkFrom((await f.messages(2))[1]);
    const corrected='endereco-corrigido@example.invalid';
    const edited=await saveDraft(1,{EXAMINADOR_2_EMAIL:corrected});
    assert.equal(edited.status,200,await edited.clone().text());
    assert.equal((await f.request(staleLink,'','POST')).status,404);
    assert.equal((await send('EXAMINADOR_2_EMAIL',corrected)).status,200);
    const finalLink=linkFrom((await f.messages(3))[2]);

    const registered=await f.request('/api/processes',registrationAuthor,'POST',{registrationAnswers:{...answers,EXAMINADOR_2_EMAIL:corrected}});
    assert.ok([201,202].includes(registered.status),await registered.clone().text());
    const process=(await f.state()).processes.find((entry:any)=>entry.aluno1.email===registrationAuthor);
    assert.ok(process.contactChecks.ORIENTADOR_EMAIL.confirmedAt);
    assert.ok(process.contactChecks.ALUNO_1_EMAIL.confirmedAt);
    assert.equal(process.contactChecks.EXAMINADOR_2_EMAIL.confirmedAt,undefined);
    assert.equal((await f.request(finalLink,'','POST')).status,200);
    const final=(await f.state()).processes.find((entry:any)=>entry.id===process.id);
    assert.ok(final.contactChecks.EXAMINADOR_2_EMAIL.confirmedAt);
    assert.equal(final.dataRevision,process.dataRevision);
    const verifyFromProcess={processId:process.id,fieldKey:'EXAMINADOR_3_EMAIL',email:addresses.EXAMINADOR_3_EMAIL};
    assert.equal((await f.request(requestPath,examiner,'POST',verifyFromProcess)).status,404);
    const failed=await f.request(requestPath,registrationAuthor,'POST',verifyFromProcess);
    assert.equal(failed.status,503);
    const failure=(await f.state()).processes.find((entry:any)=>entry.id===process.id).contactChecks.EXAMINADOR_3_EMAIL;
    assert.equal(failure.deliveryFailed,true);
    assert.equal(failure.confirmedAt,undefined);
    const publicResponse=await f.request('/api/processes/'+process.id,'');
    assert.equal(publicResponse.status,200);
    assert.doesNotMatch(await publicResponse.text(),/contactChecks|tokenDigest|endereco-corrigido/);
    assert.deepEqual(f.unexpected,[]);
  }finally{await f.close();}
});

test('HTTP: login sends the OTP only to the account holder with auditing enabled or disabled',{timeout:45000},async()=>{
  const f=await fixture({auditEmailsEnabled:true,otpDeliveryMode:'gmail'});
  try{
    const requestCode=async(email:string)=>{
      const response=await f.request('/api/auth/request-code','','POST',{email,auditCopyEmail:'foreign-auditor@audit-settings.invalid',cc:['foreign-auditor@audit-settings.invalid']});
      assert.equal(response.status,200,await response.clone().text());
      assert.equal((await response.json()).sent,true);
    };
    await requestCode(student);
    const message=(await f.messages(1))[0];
    assert.deepEqual(cc(message),[]);
    assert.match(message,new RegExp(`^To: ${student.replaceAll('.','\\.')}\\r?$`,'m'));
    const body=decodedMessage(message);
    const code=body.match(/Seu código de acesso é (\d{6})/)?.[1];
    assert.ok(code);assert.ok(body.includes(`>${code}</div>`));
    const recorded=(await f.state()).auditLogs.find((log:any)=>log.action==='EMAIL_CODIGO_ACESSO_ACEITO_GMAIL');
    assert.equal(recorded,undefined,'OTP delivery does not add routine Portal history');
    await f.toggle(false);
    await requestCode(examiner);
    assert.deepEqual(cc((await f.messages(2))[1]),[]);
    await f.toggle(true);
    await requestCode(master);
    assert.deepEqual(cc((await f.messages(3))[2]),[],'o Master já recebe a mensagem como destinatário');
    assert.ok(f.sent.every(raw=>!cc(raw).includes('foreign-auditor@audit-settings.invalid')));
    assert.deepEqual(f.unexpected,[]);
  }finally{await f.close();}
});

test('HTTP: opt-in access notice reports delivery without sharing the code or copying the sender',{timeout:45000},async()=>{
  const f=await fixture({otpDeliveryMode:'gmail'});
  try{
    const requestCode=async(email:string)=>{
      const response=await f.request('/api/auth/request-code','','POST',{email});
      assert.equal(response.status,200);
      assert.equal((await response.json()).sent,true);
    };
    const save=(auditCopyEmail:string)=>f.request('/api/admin/settings',master,'PATCH',{emailConfig:{
      auditEmailsEnabled:true, auditCopyEmail, auditEmailTypes:['access-code'],
    }});
    const auditor='auditor@audit-settings.invalid';
    assert.equal((await save(auditor)).status,200);
    await requestCode(student);
    const [original,notice]=await f.messages(2);
    assert.deepEqual(directTo(original),[student]);
    assert.deepEqual(cc(original),[]);
    const code=decodedMessage(original).match(/Seu código de acesso é (\d{6})/)?.[1];
    assert.ok(code);
    assert.deepEqual(directTo(notice),[auditor]);
    assert.deepEqual(cc(notice),[]);
    assert.match(decodedMessage(notice),/Gmail aceitou o envio/);
    assert.ok(!decodedMessage(notice).includes(code));
    await f.retry(5);
    assert.deepEqual(cc((await f.messages(3))[2]),[],'access-code selection excludes operational mail');
    assert.equal((await save('sender@audit-settings.invalid')).status,200);
    await requestCode(examiner);
    assert.deepEqual(directTo((await f.messages(4))[3]),[examiner]);
    assert.deepEqual(f.unexpected,[]);
  }finally{await f.close();}
});

test('HTTP: only Master can change the boolean audit switch, preserving configuration and persisted choice',{timeout:45000},async()=>{
  const f=await fixture({auditEmailsEnabled:false});
  try{
    for(const [email,status]of [['',401],[student,403],[examiner,403],[president,403]] as const){
      const response=await f.request('/api/admin/settings',email,'PATCH',{emailConfig:{auditEmailsEnabled:true}});assert.equal(response.status,status,email||'guest');
      assert.equal((await f.settings()).emailConfig.auditEmailsEnabled,false);
    }
    await f.toggle(true);
    for(const body of [null,[],false,'disabled',0])assert.equal((await f.request('/api/admin/settings',master,'PATCH',body)).status,400);
    for(const value of [null,'false',0,1,[],{}])assert.equal((await f.request('/api/admin/settings',master,'PATCH',{emailConfig:{auditEmailsEnabled:value}})).status,400);
    for(const value of [null,'all',['unknown'],[{}]])assert.equal((await f.request('/api/admin/settings',master,'PATCH',{emailConfig:{auditEmailTypes:value}})).status,400);
    assert.equal((await f.request('/api/admin/settings',student,'PATCH',{emailConfig:{auditEmailTypes:['signed-minutes']}})).status,403);
    for(const value of [null,[],false,'disabled',0])assert.equal((await f.request('/api/admin/settings',master,'PATCH',{emailConfig:value})).status,400);
    for(const value of ['',null,false,[],0,'invalid','one@ufes.br,two@ufes.br','one@ufes.br\r\nBcc:two@ufes.br'])assert.equal((await f.request('/api/admin/settings',master,'PATCH',{emailConfig:{auditCopyEmail:value}})).status,400);
    assert.deepEqual((await f.settings()).emailConfig,{...preservedEmailConfig,auditEmailsEnabled:true});
    const normal=await f.request('/api/admin/settings',president,'PATCH',{emailConfig:{senderLabel:'Updated sender'}});assert.equal(normal.status,403);
    await f.toggle(false);await f.restart();
    assert.deepEqual((await f.settings()).emailConfig,{...preservedEmailConfig,auditEmailsEnabled:false});
    assert.equal((await f.state()).settings.emailConfig.auditEmailsEnabled,false);
    assert.deepEqual(f.sent,[]);assert.deepEqual(f.unexpected,[]);
  }finally{await f.close();}
});

test('HTTP: destino de auditoria é editável somente pelo Master, durável e separado da identidade de acesso',{timeout:45000},async()=>{
 const f=await fixture({auditEmailsEnabled:true});
 try{
  for(const email of ['',student,examiner,president])assert.equal((await f.request('/api/admin/settings',email,'PATCH',{emailConfig:{auditCopyEmail:'auditor@audit-settings.invalid'}})).status,email?403:401);
  const response=await f.request('/api/admin/settings',master,'PATCH',{emailConfig:{auditCopyEmail:' Auditor@audit-settings.invalid '}});assert.equal(response.status,200);
  await f.restart();const saved=await f.settings();assert.equal(saved.emailConfig.auditCopyEmail,'auditor@audit-settings.invalid');assert.equal(saved.masterEmail,master);assert.equal(saved.emailConfig.roomReservationDepartmentEmail,preservedEmailConfig.roomReservationDepartmentEmail);
  await f.retry(0);assert.deepEqual(cc((await f.messages(1))[0]),['auditor@audit-settings.invalid']);
  assert.equal((await f.state()).settings.masterEmail,master);assert.deepEqual(f.unexpected,[]);
 }finally{await f.close();}
});

test('HTTP: audit ON and OFF control MIME copies of operational messages and keep personal codes exclusive',{timeout:45000},async()=>{
  const f=await fixture({auditEmailsEnabled:true});
  try{
    await f.retry(0);assert.deepEqual(cc((await f.messages(1))[0]),[master]);
    await f.toggle(false);
    await f.retry(1);assert.deepEqual(cc((await f.messages(2))[1]),[]);
    const oldOff=await f.retry(2);assert.deepEqual(cc((await f.messages(3))[2]),[]);assert.equal(oldOff.auditCopyEmail,undefined);
    await f.retry(0);assert.equal(f.sent.length,3,'a policy change does not resend an already accepted message');
    await f.toggle(true);
    const oldOn=await f.retry(3);assert.deepEqual(cc((await f.messages(4))[3]),[master]);assert.equal(oldOn.auditCopyEmail,master);
    const sensitive=await f.retry(4);assert.deepEqual(cc((await f.messages(5))[4]),[]);assert.equal(sensitive.auditCopyMode,'sensitive');assert.match(decodedMessage(f.sent[4]),/Seu código de acesso é 123456/);
    for(const raw of f.sent.slice(0,4))assert.deepEqual(directTo(raw).sort(),[recipient,advisor].sort());
    assert.deepEqual(directTo(f.sent[4]),[recipient],'personal access content stays exclusive to its addressee');
    assert.ok(f.sent.every(raw=>!directTo(raw).includes(previousMaster)&&!cc(raw).includes(previousMaster)&&!cc(raw).includes('ignored-destination@audit-settings.invalid')));
    assert.deepEqual(f.unexpected,[]);
  }finally{await f.close();}
});

test('HTTP: replicated installations default to no audit copy and opt in only to their own Master mailbox',{timeout:45000},async()=>{
  const f=await fixture({installationId:'another-course'});
  try{
    await f.retry(0);assert.deepEqual(cc((await f.messages(1))[0]),[]);
    await f.toggle(true);await f.retry(1);assert.deepEqual(cc((await f.messages(2))[1]),[master]);
    assert.ok(f.sent.every(raw=>!cc(raw).includes('tccenfermagemufes@gmail.com')));
    for(const raw of f.sent)assert.deepEqual(directTo(raw).sort(),[recipient,advisor].sort());
    assert.deepEqual(f.unexpected,[]);
  }finally{await f.close();}
});

test('HTTP: restoring history or a backup cannot change the current audit policy indirectly',{timeout:45000},async()=>{
  const f=await fixture({auditEmailsEnabled:false});
  const restoreBackup=async(enabled:boolean)=>{
    const exported=await f.request('/api/admin/backup');assert.equal(exported.status,200);
    const backup=await exported.json();backup.settings.emailConfig.auditEmailsEnabled=enabled;backup.settings.emailConfig.roomReservationDepartmentEmail='historical@ufes.br';backup.settings.emailConfig.roomReservationEmailCentralized=false;
    const preview=await f.request('/api/admin/restore-full-backup',master,'POST',backup);assert.equal(preview.status,200,await preview.clone().text());
    const confirmation=await preview.json();assert.equal(confirmation.requiresConfirmation,true);
    const restored=await f.request('/api/admin/restore-full-backup',master,'POST',{...backup,confirmHash:confirmation.confirmHash});assert.equal(restored.status,200,await restored.clone().text());
  };
  try{
    assert.equal((await f.request('/api/admin/settings',master,'PATCH',{emailConfig:{roomReservationDepartmentEmail:'current@ufes.br'}})).status,200);
    assert.equal((await f.request('/api/admin/rollback-log/historical-audit-true',master,'POST',{})).status,200);
    assert.equal((await f.settings()).emailConfig.auditEmailsEnabled,false);
    await restoreBackup(true);assert.equal((await f.settings()).emailConfig.auditEmailsEnabled,false);
    await f.toggle(true);
    assert.equal((await f.request('/api/admin/rollback-log/historical-audit-false',master,'POST',{})).status,200);
    assert.equal((await f.settings()).emailConfig.auditEmailsEnabled,true);
    await restoreBackup(false);assert.equal((await f.settings()).emailConfig.auditEmailsEnabled,true);
    assert.equal((await f.settings()).emailConfig.roomReservationDepartmentEmail,'current@ufes.br');
    assert.equal((await f.settings()).emailConfig.roomReservationEmailCentralized,true);
    await f.restart();assert.equal((await f.state()).settings.emailConfig.auditEmailsEnabled,true);
    assert.deepEqual(f.sent,[]);assert.deepEqual(f.unexpected,[]);
  }finally{await f.close();}
});

test('HTTP: shared reservation contact is Master-only, durable and cannot fall back through an invalid edit',{timeout:45000},async()=>{
  const f=await fixture();
  try{
    for(const email of ['',student,examiner,president])assert.equal((await f.request('/api/admin/settings',email,'PATCH',{emailConfig:{roomReservationDepartmentEmail:'new@ufes.br'}})).status,email?403:401);
    for(const email of ['',student,examiner,president])assert.equal((await f.request('/api/admin/settings',email,'PATCH',{emailConfig:{roomReservationDepartmentEnabled:false}})).status,email?403:401);
    const toggle=async(value:unknown)=>f.request('/api/admin/settings',master,'PATCH',{emailConfig:{roomReservationDepartmentEnabled:value}});
    for(const value of [null,'false',0,[],{}])assert.equal((await toggle(value)).status,400);
    assert.equal((await toggle(false)).status,200);
    await f.restart();
    assert.equal((await f.settings()).emailConfig.roomReservationDepartmentEnabled,false);
    assert.equal((await f.state()).settings.emailConfig.roomReservationDepartmentEmail,preservedEmailConfig.roomReservationDepartmentEmail);
    assert.equal((await toggle(true)).status,200);
    assert.equal((await f.settings()).emailConfig.roomReservationDepartmentEnabled,true);
    const patch=async(value:unknown)=>f.request('/api/admin/settings',master,'PATCH',{emailConfig:{roomReservationDepartmentEmail:value}});
    for(const value of ['',null,[],false,'invalid','one@ufes.br\r\nBcc:two@ufes.br'])assert.equal((await patch(value)).status,400);
    assert.equal((await patch(' New@ufes.br ')).status,200);
    assert.equal((await f.settings()).emailConfig.roomReservationDepartmentEmail,'new@ufes.br');
    assert.equal((await f.settings()).emailConfig.roomReservationEmailCentralized,true);
    await f.request('/api/admin/settings',master,'PATCH',{emailConfig:{auditEmailsEnabled:false,roomReservationEmailCentralized:false}});
    await f.restart();
    assert.equal((await f.settings()).emailConfig.roomReservationEmailCentralized,true);
    assert.equal((await f.state()).settings.emailConfig.roomReservationDepartmentEmail,'new@ufes.br');
    assert.equal((await patch('next@ufes.br')).status,200);
    assert.equal((await f.settings()).emailConfig.roomReservationDepartmentEmail,'next@ufes.br');
    assert.deepEqual(f.sent,[]);assert.deepEqual(f.unexpected,[]);
  }finally{await f.close();}
});

test('HTTP: contato de reserva desativado rejeita novas solicitações gerenciadas antes de registrar processo ou reagendamento',{timeout:45000},async()=>{
 const f=await fixture();
 try{
  assert.equal((await f.request('/api/admin/settings',master,'PATCH',{emailConfig:{roomReservationDepartmentEnabled:false}})).status,200);
  const before=await f.state();
  for(const local of MANAGED_DEFENSE_LOCATIONS){
   const body={registrationAnswers:{ALUNO_1_NOME:'Aluno Fictício Novo',ALUNO_1_EMAIL:'new-author@edu.ufes.br',TEM_ALUNO_2:'Não',TEM_COORIENTADOR:'Não',ORIENTADOR_NOME:'Orientador Fictício',ORIENTADOR_EMAIL:'qa-orientador-reserva@ufes.br',ORIENTADOR_TRATAMENTO:'Professor',ORIENTADOR_TITULACAO:'Doutor',EXAMINADOR_2_DOCENTE_ATIVO: 'Não',EXAMINADOR_2_NOME:'Examinador Primeiro',EXAMINADOR_2_EMAIL:'one@audit-settings.invalid',EXAMINADOR_2_INSTITUICAO:'UFES',EXAMINADOR_2_TRATAMENTO:'Professor',EXAMINADOR_2_TITULACAO:'Doutor',EXAMINADOR_3_DOCENTE_ATIVO: 'Não',EXAMINADOR_3_NOME:'Examinador Segundo',EXAMINADOR_3_EMAIL:'two@audit-settings.invalid',EXAMINADOR_3_INSTITUICAO:'UFES',EXAMINADOR_3_TRATAMENTO:'Professor',EXAMINADOR_3_TITULACAO:'Doutor',TITULO:'Práticas de cuidado em enfermagem',DEFESA_DATA_HORA:'2099-01-02T14:00',DEFESA_LOCAL:local}};
   const created=await f.request('/api/processes',master,'POST',body);assert.equal(created.status,409,await created.clone().text());assert.equal((await created.json()).code,'ROOM_RESERVATION_CONTACT_DISABLED');
   const current=before.processes[0];
   const changed=await f.request(`/api/processes/${current.id}/reservation-change`,student,'POST',{expectedDataRevision:current.dataRevision,date:'2099-01-02',time:'14:00',locationChoice:local});
   assert.equal(changed.status,409,await changed.clone().text());assert.equal((await changed.json()).code,'ROOM_RESERVATION_CONTACT_DISABLED');
  }
  const after=await f.state();assert.deepEqual(after.processes,before.processes);assert.deepEqual(after.emailDeliveries,before.emailDeliveries);assert.deepEqual(after.processProtocolCounters,before.processProtocolCounters);assert.deepEqual(after.auditLogs,before.auditLogs);assert.deepEqual(f.sent,[]);assert.deepEqual(f.unexpected,[]);
 }finally{await f.close();}
});


test('Master recovery overview and maintenance are restricted to the requested process',async()=>{
  const f=await fixture({recoveryScope:true});
  try{
    const route='/api/admin/workflow/operations';
    assert.equal((await f.request(route+'?processId=audit-settings-process','')).status,401);
    for(const email of [student,advisor,examiner,president])assert.equal((await f.request(route+'?processId=audit-settings-process',email)).status,403);
    assert.equal((await f.request(route+'?processId=missing')).status,404);
    assert.equal((await f.request(route+'?processId=')).status,400);
    assert.equal((await f.request('/api/admin/workflow/maintenance',master,'POST',{processId:null})).status,400);
    const response=await f.request(route+'?processId=audit-settings-process');assert.equal(response.status,200);
    assert.match(response.headers.get('cache-control')||'',/no-store/);
    const data=await response.json();assert.equal(data.processId,'audit-settings-process');assert.ok(data.queue.length>0);
    assert.ok(data.queue.every((item:any)=>item.processId==='audit-settings-process'));
    assert.ok(data.reminders.every((item:any)=>item.processId==='audit-settings-process'));
    const reminders=await(await f.request(route+'?view=reminders')).json();assert.deepEqual(reminders.queue,[]);assert.equal(reminders.queueTotal,0);assert.equal(reminders.reminders.length,2);assert.ok(reminders.reminders.every((item:any)=>item.protocol));
    assert.equal((await f.request(route+'?view=unknown')).status,400);
    const auditRoute='/api/admin/audit-logs?paginated=true';
    const allAudit=await(await f.request(auditRoute)).json();
    const mirrorResponse=await f.request(auditRoute+'&processId=audit-settings-process');assert.equal(mirrorResponse.status,200);
    const mirror=await mirrorResponse.json();assert.ok(mirror.items.length>0);assert.ok(mirror.items.every((item:any)=>item.processId==='audit-settings-process'));
    assert.deepEqual(mirror.items,allAudit.items.filter((item:any)=>item.processId==='audit-settings-process'));
    for(const email of [student,advisor,examiner,president])assert.equal((await f.request(auditRoute+'&processId=audit-settings-process',email)).status,403);
    assert.equal((await f.request(auditRoute+'&processId=missing')).status,404);
    assert.equal((await f.request(auditRoute+'&processId=')).status,400);
    const foreignFocus=await(await f.request(auditRoute+'&processId=audit-settings-process&focusId=email-delivery:other-pending-email')).json();assert.equal(foreignFocus.focused,null);
    const global=await(await f.request(route)).json();assert.ok(global.queue.some((item:any)=>item.processId==='other-recovery-process'));
    const result=await f.request('/api/admin/workflow/maintenance',master,'POST',{processId:'audit-settings-process'});assert.equal(result.status,200,await result.clone().text());
    const state=await f.state();
    assert.equal(state.reminders.find((item:any)=>item.processId==='audit-settings-process').status,'SENT');
    assert.equal(state.reminders.find((item:any)=>item.processId==='other-recovery-process').status,'FAILED');
    assert.equal(f.sent.length,0);assert.deepEqual(f.unexpected,[]);
  }finally{await f.close();}
});
