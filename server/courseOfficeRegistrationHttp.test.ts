import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {INITIAL_SETTINGS} from '../src/services/demoSeed';
const validAnswers = () => ({
  ALUNO_1_NOME: '  MARIA   DAS DORES SILVA  ',
  ALUNO_1_MATRICULA: '2026-00123',
  ALUNO_1_EMAIL: '  MARIA@EDU.UFES.BR ',
  TEM_ALUNO_2: 'Não',
  ORIENTADOR_NOME: 'JOÃO DE SOUZA',
  ORIENTADOR_EMAIL: 'JOAO@UFES.BR',
  ORIENTADOR_SIAPE: '1234567',
  TEM_COORIENTADOR: 'Não',
  EXAMINADOR_2_DOCENTE_ATIVO: 'Não',
  EXAMINADOR_2_NOME: 'ANA PAULA LIMA',
  EXAMINADOR_2_EMAIL: 'ANA@UFES.BR',
  EXAMINADOR_2_INSTITUICAO: 'UFES',
  EXAMINADOR_3_DOCENTE_ATIVO: 'Não',
  EXAMINADOR_3_NOME: 'Beatriz Ferreira Mendes',
  EXAMINADOR_3_EMAIL: 'BEATRIZ@FIOCRUZ.BR',
  EXAMINADOR_3_INSTITUICAO: 'Fiocruz',
  TITULO: 'Impacto do cuidado de enfermagem na UTI',
  DEFESA_DATA_HORA: '2026-09-21T14:00',
  DEFESA_LOCAL: 'Auditório do Prédio do Departamento de Enfermagem - CCS/UFES',
  LOCAL_ALTERNATIVO: ''
});
test('HTTP registration enforces institutional email by role and preserves authorization and uniqueness', {timeout:45000},async()=>{
 const directory=await mkdtemp(path.join(tmpdir(),'portal-office-registration-'));
 const email='tccenfermagemufes@gmail.com';
 const student='cadastro-teste@edu.ufes.br';
 const facultyDomain='docente-teste@ufes.br';
 const personal='aluno@outlook.com';
 const inactive='inativo@gmail.com';
 const settings={...structuredClone(INITIAL_SETTINGS),masterEmail:email,
  featureFlags:[{key:'ACADEMIC_CYCLES',enabled:true}],
  academicCycles:[{id:'cycle-test',label:'Período de teste',year:2020,term:'1',submissionOpenAt:'2020-01-01',submissionCloseAt:'2020-01-31',defenseStartAt:'2020-02-01',defenseEndAt:'2020-06-30',status:'OPEN',active:true,createdAt:'2020-01-01',updatedAt:'2020-01-01'}],
 };
 await writeFile(path.join(directory,'portal-state.json'),JSON.stringify({settings,processes:[],memberships:[],authorizedStudents:[student,facultyDomain,personal,inactive].map((student,index)=>({id:`authorized-${index}`,email:student,nome:'Pessoa de teste',active:student!==inactive,processIds:[],roles:['STUDENT'],accessType:'STUDENT',origin:'MASTER_LIST',createdBy:email,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}))}));
 const port=45900+Math.floor(Math.random()*200),base=`http://127.0.0.1:${port}`;
 const child=spawn(process.execPath,['--import','tsx','server.ts'],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),PORTAL_DATA_DIR:directory,PORTAL_PERSISTENCE_PROVIDER:'local_file',PORTAL_LOCAL_REVIEW_DATA:'true',PORTAL_LOCAL_REVIEW_DATA_CUSTOM_DIR:'false',PORTAL_ALLOW_INSECURE_DEMO_AUTH:'true',PORTAL_TEST_DOCUMENT_RENDERER:'true',PORTAL_ALLOW_LOCAL_OTP_STORE:'true',PORTAL_ALLOW_LOCAL_SECRET_STORE:'true',PORTAL_OTP_DELIVERY_MODE:'log',PORTAL_SESSION_SECRET:'office-registration-test-0123456789abcdef-0123456789',PORTAL_OTP_PEPPER:'office-registration-pepper-0123456789abcdef',ASTEN_INTEGRATION_ENABLED:'false',SUPABASE_URL:'',SUPABASE_SERVICE_ROLE_KEY:'',SUPABASE_SECRET_KEY:'',VERCEL:''},stdio:'ignore'});
 try{
  const deadline=Date.now()+20000;while(true){try{if((await fetch(base+'/api/health')).ok)break;}catch{}if(Date.now()>deadline||child.exitCode!==null)throw Error('Servidor não iniciou');await new Promise(r=>setTimeout(r,100));}
  const send=(overrides:Record<string,unknown>={},actor=email)=>fetch(base+'/api/processes',{
   method:'POST',
   headers:{'content-type':'application/json',...(actor?{'x-demo-user-email':actor}:{})},
   body:JSON.stringify({registrationAnswers:{...validAnswers(),ALUNO_1_EMAIL:student,DEFESA_DATA_HORA:'2030-10-30T08:10',...overrides}}),
  });
  const expectFieldError=async(response:Response,code:string,fieldKey:string,domain:RegExp)=>{
   assert.equal(response.status,400,await response.clone().text());
   const issue=await response.json();
   assert.equal(issue.code,code);
   assert.equal(issue.fieldKey,fieldKey);
   assert.match(issue.issues[fieldKey],domain);
  };
  assert.equal((await send({},'')).status,401);
  assert.equal((await send({},'naocadastrado@gmail.com')).status,403);
  assert.equal((await send({ALUNO_1_EMAIL:inactive},inactive)).status,403);
  assert.equal((await send({ALUNO_1_EMAIL:'outro@edu.ufes.br'},student)).status,403);
  assert.equal((await send({ALUNO_1_EMAIL:'email-invalido'})).status,400);
  const getMe=async(actor:string)=>(await (await fetch(base+'/api/me',{headers:{'x-demo-user-email':actor}})).json());
  assert.equal((await getMe(student)).canRegisterProcess,true);
  for(const address of [personal,facultyDomain,'aluno@edu.ufes.br.example.invalid']){
   assert.equal((await getMe(address)).canRegisterProcess,false);
   const denied=await send({ALUNO_1_EMAIL:address},address);
   assert.equal(denied.status,403,await denied.clone().text());
   assert.equal((await denied.json()).code,'STUDENT_REGISTRATION_REQUIRED');
   await expectFieldError(await send({ALUNO_1_EMAIL:address}),'STUDENT_EMAIL_NOT_ALLOWED','ALUNO_1_EMAIL',/@edu\.ufes\.br/);
  }
  for (const address of ['qa-orientador@gmail.com','qa-orientador@edu.ufes.br','qa-orientador@ufes.br.example.invalid']) {
   await expectFieldError(await send({ORIENTADOR_EMAIL:address}),'ADVISOR_EMAIL_NOT_ALLOWED','ORIENTADOR_EMAIL',/@ufes\.br/);
  }
  const coadvisor={TEM_COORIENTADOR:'Sim',COORIENTADOR_NOME:'Coorientador de Teste',COORIENTADOR_INSTITUICAO:'UFES',COORIENTADOR_DOCENTE_ATIVO:'Sim',COORIENTADOR_EMAIL:'coorientador@example.invalid'};
  const twoAuthors={ALUNO_1_EMAIL:'aluna+primeira@edu.ufes.br',TEM_ALUNO_2:'Sim',ALUNO_2_NOME:'Segunda Autora de Teste',ALUNO_2_EMAIL:'aluna+segunda@edu.ufes.br',ALUNO_2_MATRICULA:'202600124',DEFESA_DATA_HORA:'2030-10-30T14:00'};
  await expectFieldError(await send({...twoAuthors,ALUNO_2_EMAIL:'aluna@gmail.com'}),'STUDENT_EMAIL_NOT_ALLOWED','ALUNO_2_EMAIL',/@edu\.ufes\.br/);
  const created=await send({EXAMINADOR_2_DOCENTE_ATIVO:undefined,EXAMINADOR_3_DOCENTE_ATIVO:undefined},student);
  assert.ok([201,202].includes(created.status),await created.clone().text());
  const process=await created.json();
  assert.equal(process.aluno1.email,student);
  assert.equal(process.createdByEmail,student);
  assert.equal(process.orientador.email,'joao@ufes.br');
  assert.equal(process.banca[0].email,'ana@ufes.br');
  assert.equal(process.banca[1].email,'beatriz@fiocruz.br');
  assert.equal((await send({},student)).status,409);
  assert.equal((await getMe(student)).canRegisterProcess,false);
  const paired=await send({
   ...twoAuthors,...coadvisor,
   EXAMINADOR_2_DOCENTE_ATIVO:'Sim',EXAMINADOR_2_EMAIL:'examinador@example.invalid',
   EXAMINADOR_3_DOCENTE_ATIVO:'Sim',EXAMINADOR_3_EMAIL:'examinadora@example.invalid',
  });
  assert.ok([201,202].includes(paired.status),await paired.clone().text());
  const pairedProcess=await paired.json();
  assert.equal(pairedProcess.aluno1.email,twoAuthors.ALUNO_1_EMAIL);
  assert.equal(pairedProcess.aluno2.email,twoAuthors.ALUNO_2_EMAIL);
  assert.equal(pairedProcess.coorientador.email,coadvisor.COORIENTADOR_EMAIL);
  assert.deepEqual(pairedProcess.banca.map((member:{email:string})=>member.email),['examinador@example.invalid','examinadora@example.invalid']);
  const disk=JSON.parse(await readFile(path.join(directory,'portal-state.json'),'utf8'));
  assert.equal(disk.processes.length,2);
 }finally{const exit=new Promise(r=>child.once('exit',r));if(child.exitCode===null){child.kill('SIGTERM');await exit;}await rm(directory,{recursive:true,force:true});}
});
