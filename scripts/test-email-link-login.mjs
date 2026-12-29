// Local browser regression: no production access or real email delivery.
import {createRequire} from 'node:module';
import {spawn} from 'node:child_process';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {OPERATIONAL_EMAIL_ROUTING} from '../src/utils/studioOperationalCatalog.ts';
import {DEMO_PROCESSES,INITIAL_SETTINGS} from '../src/services/demoSeed.ts';
let chromium;
try{({chromium}=createRequire(import.meta.url)('playwright'));}catch{
 const dependencies=process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES;
 if(dependencies)({chromium}=createRequire(path.join(dependencies,'__portal_resolver.cjs'))('playwright'));
}
if(!chromium)throw new Error('Playwright não está disponível no ambiente de verificação.');
const output=path.resolve(process.env.PORTAL_LINK_TEST_OUTPUT||'.portal-data/email-link-review');await mkdir(output,{recursive:true});

const dir=await mkdtemp(path.join(tmpdir(),'portal-browser-session-'));
const master='master-browser@portal.local',secret='browser-active-session-secret-0123456789abcdef';
const participant='pessoa@ufes.br',secondAddress='pessoa@example.invalid';
const eligibleStudent='estudante-novo@edu.ufes.br';
const secondGroup=['professora@ufes.br','professora@example.invalid'];
const skippedGroup=['outra-pessoa@ufes.br','outra-pessoa@example.invalid'];
const linkFixtures=[
 ...[participant,secondAddress].map(email=>[email,'Pessoa de Teste']),
 ...secondGroup.map(email=>[email,'Docente da Comissão']),
 ...skippedGroup.map(email=>[email,'Pessoa Não Selecionada']),
];
const testAccess=linkFixtures.map(([email,nome],index)=>({
 id:'link-browser-'+index,email,nome,active:true,origin:'MASTER_LIST',roles:['ADVISOR'],processIds:[],
 createdAt:'2026-10-01T00:00:00Z',updatedAt:'2026-10-01T00:00:00Z',createdBy:master,
}));
testAccess.push({
 id:'link-browser-eligible-student',email:eligibleStudent,nome:'Estudante sem TCC',active:true,origin:'MASTER_LIST',roles:['STUDENT'],processIds:[],
 createdAt:'2026-10-01T00:00:00Z',updatedAt:'2026-10-01T00:00:00Z',createdBy:master,
});
const baseProcess={...structuredClone(DEMO_PROCESSES[0]),id:'browser-deletable',driveFolderId:undefined,defesa:{...structuredClone(DEMO_PROCESSES[0].defesa),invitationDriveFileId:undefined}};
const presidencyProcess={
 ...structuredClone(baseProcess),id:'browser-presidency',protocolo:'TCC-2026-9021',
 status:'AGUARDANDO_ASSINATURA',etapaAtual:'ASSINATURA',orientador:{nome:'Docente da Comissão',email:secondGroup[0]},
 avaliacao:{...structuredClone(baseProcess.avaliacao),status:'CONCLUIDO',reviewedAta:{fileId:'browser-example',version:1,verificationCode:'browser-example'}},
};
const presidencyMembership={id:'browser-presidency-advisor',processId:presidencyProcess.id,email:secondGroup[0],roles:['ADVISOR'],active:true,createdAt:baseProcess.createdAt,updatedAt:baseProcess.updatedAt};
await writeFile(path.join(dir,'portal-state.json'),JSON.stringify({settings:{...INITIAL_SETTINGS,masterEmail:master,ownerEmail:master,commissionPresidentEmail:secondGroup[0],masterRecoveryEmails:[secondGroup[0]]},processes:[baseProcess,{...structuredClone(baseProcess),id:'browser-protected',protocolo:'TCC-2026-9001',status:'CONCLUIDO',etapaAtual:'CONCLUIDO',driveFolderId:'institutional-record'},presidencyProcess],memberships:[presidencyMembership],signatureJobs:[],authorizedStudents:testAccess}));
const port=40700+Math.floor(Math.random()*500),base=`http://127.0.0.1:${port}`;
const child=spawn(process.execPath,['dist/server/server.cjs'],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),PORTAL_DATA_DIR:dir,PORTAL_PUBLIC_URL:base,APP_URL:base,PORTAL_PERSISTENCE_PROVIDER:'local_file',PORTAL_ALLOW_INSECURE_DEMO_AUTH:'false',PORTAL_TEST_DOCUMENT_RENDERER:'true',PORTAL_SERVE_COMPILED_CLIENT:'true',PORTAL_OTP_DELIVERY_MODE:'log',PORTAL_ALLOW_LOCAL_OTP_STORE:'true',PORTAL_ALLOW_LOCAL_SECRET_STORE:'true',PORTAL_SESSION_SECRET:secret,PORTAL_OTP_PEPPER:'browser-session-otp-pepper-0123456789abcdef',ASTEN_INTEGRATION_ENABLED:'false',SUPABASE_URL:'',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:'',VERCEL:''},stdio:['ignore','pipe','pipe']});
let browser,page;let serverOutput='';child.stdout?.on('data',chunk=>{serverOutput+=chunk.toString();});
try{
 const deadline=Date.now()+20000;while(true){try{if((await fetch(base+'/api/health')).ok)break;}catch{}if(Date.now()>deadline||child.exitCode!==null)throw Error('Test server did not start');await new Promise(r=>setTimeout(r,100));}
 browser=await chromium.launch({headless:true,...(process.env.PORTAL_VISUAL_BROWSER_EXECUTABLE?{executablePath:process.env.PORTAL_VISUAL_BROWSER_EXECUTABLE}:{})});
 const context=await browser.newContext({viewport:{width:1440,height:1100}});
 await context.route('**/*',r=>r.request().url().startsWith(base)||/^(blob|data):/.test(r.request().url())?r.continue():r.abort());
 page=await context.newPage();page.on('pageerror',e=>console.log('PAGEERROR',e.stack));page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text());});let loginRequests=0;page.on('request',r=>{if(r.url().includes('/api/auth/request-code'))loginRequests++;});
 const login=page.getByRole('dialog',{name:'Acesso ao Portal',exact:true});
 const googleButton=login.getByRole('button',{name:'Entrar com e-mail UFES ou Google',exact:true});
 const codeOption=login.getByRole('button',{name:'Entrar com código por e-mail',exact:true});
 const emailField=login.getByPlaceholder('nome@exemplo.com');
 const googleAttempts=[];
 await page.route('**/api/setup/status',route=>route.fulfill({json:{
  otp:{configured:true},google:{oauthConfigured:true,connected:true,signInAvailable:true},bootstrapMasterConfigured:true,
 }}));
 await page.route('**/api/auth/google/start',route=>{
  googleAttempts.push(route.request().postDataJSON());
  return route.fulfill({json:{url:base+'/?loginGoogle=falhou'}});
 });
 await page.goto(base+'/');
 await page.getByRole('button',{name:'Entrar no Portal',exact:true}).click();
 await googleButton.waitFor();
 assert.equal(await codeOption.getAttribute('aria-expanded'),'false');
 assert.equal(await emailField.count(),0);
 assert.equal(await login.getByRole('button',{name:'Enviar código',exact:true}).count(),0);
 assert.equal(await login.getByRole('button',{name:'Já tenho um código',exact:true}).count(),0);
 assert.equal(await login.getByText('Meu e-mail cadastrado tem +',{exact:true}).count(),0);
 const guidance=login.getByRole('region',{name:'Orientações para identificação',exact:true});
 const guidanceText=await guidance.innerText();
 assert.match(guidanceText,/Entre com o endereço cadastrado no Portal/);
 assert.match(guidanceText,/Para novos TCCs, alunos devem usar o e-mail institucional de estudante\s*\(@edu\.ufes\.br\)/);
 assert.match(guidanceText,/orientadores devem usar o e-mail institucional de docente\s*\(@ufes\.br\)/);
 assert.match(guidanceText,/Para coorientadores e examinadores em atividade na UFES, prefira o e-mail institucional/);
 const [guidanceBox,googleBox,codeBox]=await Promise.all([guidance.boundingBox(),googleButton.boundingBox(),codeOption.boundingBox()]);
 assert.ok(guidanceBox && googleBox && codeBox,'Guidance and both access choices are visible');
 assert.ok(guidanceBox.y+guidanceBox.height<=googleBox.y && googleBox.y+googleBox.height<=codeBox.y,'Guidance appears above Google and the email code option');
 assert.equal(await login.getByRole('button',{name:'Cancelar',exact:true}).count(),0);
 await login.screenshot({path:path.join(output,'google-first-login.png')});
 await page.mouse.click(4,4);
 await login.waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Entrar no Portal',exact:true}).click();
 await googleButton.waitFor();
 await codeOption.click();
 await emailField.fill('nao-usar@example.invalid');
 await googleButton.click();
 await login.getByText('Use a conta Google do e-mail cadastrado no Portal ou entre com o código.').waitFor();
 assert.deepEqual(googleAttempts,[{returnTo:'/',email:''}]);
 assert.equal(await emailField.count(),0);
 await codeOption.click();
 await emailField.fill(master);
 await login.getByRole('button',{name:'Já tenho um código',exact:true}).click();
 await login.getByPlaceholder('000000').waitFor();
 assert.equal(loginRequests,0);
 await login.getByRole('button',{name:'Trocar e-mail',exact:true}).click();
 assert.equal(await login.getByRole('button',{name:'Continuar com Google',exact:true}).count(),0);
 await emailField.fill('portal+master@example.invalid');
 await login.getByRole('button',{name:'Continuar com Google',exact:true}).click();
 await login.getByText('Use a conta Google do e-mail cadastrado no Portal ou entre com o código.').waitFor();
 assert.deepEqual(googleAttempts[1],{returnTo:'/',email:'portal+master@example.invalid'});
 assert.equal(loginRequests,0);
 await page.unroute('**/api/setup/status');
 await page.unroute('**/api/auth/google/start');

 let privateRequests=0;page.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/api/processes/'))privateRequests++;});
 await page.goto(base+'/');await page.getByRole('button',{name:'Repositório',exact:true}).click();
 const repositoryCode=page.locator('#home-page-container td[title="Clique aqui no Nº do Processo para abrir o TCC"]').filter({hasText:/TCC\s*-\s*2026\s*-\s*9001/}).first();
 await repositoryCode.click();
 const tcc=page.getByRole('dialog',{name:/^Detalhe do TCC /});
 await tcc.getByRole('heading',{name:'Detalhe do TCC 2026-9001',exact:true}).waitFor();
 await tcc.getByRole('button',{name:'Dados do processo',exact:true}).click();
 assert.equal(privateRequests,0);
 assert.equal(await login.count(),0);
 assert.match(await tcc.innerText(),new RegExp(baseProcess.aluno1.nome));
 assert.ok(!(await tcc.innerText()).includes(baseProcess.aluno1.email));
 assert.ok(!(await tcc.innerText()).includes(baseProcess.aluno1.matricula));
 await page.screenshot({path:path.join(output,'email-link-public-data.png')});

 const target=base+'/?tcc=TCC-2026-9001&secao=avaliacao';
 await page.goto(target);
 await emailField.waitFor();
 assert.equal(privateRequests,0);
 await tcc.waitFor();
 await page.screenshot({path:path.join(output,'email-link-public.png')});
 await page.mouse.click(4,4);
 await login.waitFor({state:'hidden'});
 await tcc.waitFor();
 assert.equal(page.url(),target);
 assert.equal(privateRequests,0);
 await page.reload();
 await emailField.fill(master);
 await login.getByRole('button',{name:'Enviar código',exact:true}).click();
 await login.getByPlaceholder('000000').waitFor();
 const code=serverOutput.match(/\[Portal OTP desenvolvimento\] master-browser@portal\.local: (\d{6})/)?.[1];
 assert.ok(code,'Development-only OTP was generated locally');
 await login.getByPlaceholder('000000').fill(code);
 await login.getByRole('button',{name:'Entrar',exact:true}).click();
 await login.waitFor({state:'hidden'});
 const concept=tcc.getByRole('button',{name:'Conceito e Ata',exact:true});
 await concept.waitFor();
 assert.equal(await concept.getAttribute('aria-pressed'),'true');
 assert.equal(new URL(page.url()).searchParams.get('secao'),'avaliacao');
 assert.ok(['TCC-2026-9001','browser-protected'].includes(new URL(page.url()).searchParams.get('tcc')));
 assert.equal(loginRequests,1);
 await page.screenshot({path:path.join(output,'email-link-authenticated.png')});
 await page.reload();
 await concept.waitFor();
 assert.equal(await emailField.count(),0);
 assert.equal(loginRequests,1);
 await page.goto(base+'/?tcc=browser-protected&secao=geral');
 const dataTab=tcc.getByRole('button',{name:'Dados do processo',exact:true});
 await dataTab.waitFor();
 assert.equal(await dataTab.getAttribute('aria-pressed'),'true');
 assert.equal(loginRequests,1);
 await page.getByRole('button',{name:'Excluir trabalho',exact:true}).click();
 const deleteDialog=page.getByRole('dialog',{name:'Exclusão de Trabalho de TCC',exact:true});await deleteDialog.waitFor();assert.ok(!(await deleteDialog.innerText()).includes('não pode ser excluído'));assert.ok(!(await deleteDialog.innerText()).includes('novo login'));
 assert.equal(await deleteDialog.getByRole('checkbox').count(),0);assert.match(await deleteDialog.innerText(),/Exclusão completa do TCC/);await deleteDialog.getByRole('textbox').fill('EXCLUIR');assert.equal(await deleteDialog.getByRole('button',{name:'Confirmar exclusão definitiva',exact:true}).isEnabled(),true);await page.screenshot({path:path.join(output,'master-delete-options.png')});await deleteDialog.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.goto(base+'/');await page.getByRole('button',{name:'Configurações',exact:true}).click();await page.getByRole('button',{name:'E-mails Mensagens institucionais',exact:false}).click();
 const emailSelect=page.getByRole('combobox',{name:'Selecionar e-mail',exact:true});await emailSelect.waitFor();
 const templateIds=await emailSelect.locator('option').evaluateAll(options=>options.map(option=>option.value));
 assert.deepEqual(templateIds.sort(),Object.keys(OPERATIONAL_EMAIL_ROUTING).sort());
 await page.screenshot({path:path.join(output,'settings-email-templates.png')});await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Formulários Formulários, campos',exact:false}).click();const formSelect=page.getByRole('combobox',{name:'Selecionar formulário',exact:true});await formSelect.waitFor();assert.equal(await formSelect.locator('option').count(),2);await formSelect.selectOption('form-reserva-departamento');await page.screenshot({path:path.join(output,'settings-department-form.png')});await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Meus TCCs',exact:true}).click();
 await page.getByRole('button',{name:'Vincular e-mails',exact:true}).click();
 const accessDialog=page.getByRole('dialog',{name:'Acesso',exact:true});
 const mergeDialog=page.getByRole('dialog',{name:'Vincular e-mails',exact:true});
 await accessDialog.waitFor();
 const accessActions=await accessDialog.locator('header [data-settings-workspace-header-actions] button')
  .evaluateAll(buttons=>buttons.slice(0,3).map(button=>button.getAttribute('aria-label')));
 assert.deepEqual(accessActions,['Adicionar acesso','Enviar lista de acessos','Vincular e-mails']);
 await mergeDialog.getByRole('heading',{name:'Sugestões de vinculação',exact:true}).waitFor();
 assert.equal(await mergeDialog.getByRole('checkbox').count(),3);
 assert.equal(await mergeDialog.getByRole('searchbox').count(),0);
 assert.equal(await mergeDialog.getByRole('button',{name:'Conferir seleção',exact:true}).isEnabled(),false);
 await mergeDialog.getByRole('checkbox',{name:/Pessoa de Teste/}).check();
 await mergeDialog.getByRole('checkbox',{name:/Docente da Comissão/}).check();
 await mergeDialog.screenshot({path:path.join(output,'master-vincular-emails.png')});
 await mergeDialog.getByRole('button',{name:'Conferir seleção',exact:true}).click();
 const proposed=mergeDialog.getByRole('listitem');
 assert.equal(await proposed.count(),2);
 assert.match(await proposed.filter({hasText:'Pessoa de Teste'}).innerText(),/pessoa@example\.invalid/);
 assert.match(await proposed.filter({hasText:'Docente da Comissão'}).innerText(),/professora@example\.invalid/);
 assert.match(await mergeDialog.innerText(),/Funções administrativas continuam no endereço cadastrado para o cargo/);
 await mergeDialog.screenshot({path:path.join(output,'master-conferir-vinculos.png')});
 await mergeDialog.getByRole('button',{name:'Confirmar vínculos',exact:true}).click();
 await mergeDialog.waitFor({state:'hidden'});
 const mergedRow=accessDialog.getByRole('row').filter({hasText:participant}).filter({hasText:secondAddress});
 await mergedRow.waitFor();
 assert.equal(await mergedRow.count(),1);
 const secondRow=accessDialog.getByRole('row').filter({hasText:secondGroup[0]}).filter({hasText:secondGroup[1]});
 assert.equal(await secondRow.count(),1);
 const linkedStatus=secondRow.getByRole('button',{name:/Gerenciar status.*2 de 2 ativos/});
 assert.equal(await linkedStatus.innerText(),'Ativo');
 assert.match(await linkedStatus.getAttribute('class'),/portal-sheet-status/);
 await linkedStatus.click();
 const linkedEmails=page.getByRole('dialog',{name:'E-mails vinculados',exact:true});
 const linkedAddressStatus=linkedEmails.getByRole('switch',{name:`Acesso de ${secondGroup[1]} ativo`,exact:true});
 await linkedAddressStatus.waitFor();
 assert.equal(await linkedAddressStatus.getAttribute('aria-checked'),'true');
 assert.equal(await linkedEmails.getByRole('button',{name:`Editar ${secondGroup[1]}`,exact:true}).count(),1);
 assert.equal(await linkedEmails.getByRole('button',{name:`Desvincular ${secondGroup[1]}`,exact:true}).count(),1);
 assert.equal(await linkedEmails.getByRole('button',{name:`Excluir ${secondGroup[1]}`,exact:true}).count(),1);
 await linkedEmails.getByRole('button',{name:'Fechar',exact:true}).last().click();
 const unlinkedStatus=accessDialog.getByRole('switch',{name:/Acesso de Pessoa Não Selecionada ativo/}).first();
 assert.equal(await unlinkedStatus.innerText(),'Ativo');
 assert.match(await unlinkedStatus.getAttribute('class'),/portal-sheet-status/);
 await accessDialog.screenshot({path:path.join(output,'acesso-controles-padronizados.png')});
 assert.doesNotMatch(await mergedRow.innerText(),/professora@/);
 assert.equal(await accessDialog.getByRole('row').filter({hasText:skippedGroup[0]}).filter({hasText:skippedGroup[1]}).count(),0);
 await accessDialog.getByRole('button',{name:'Vincular e-mails',exact:true}).click();
 await mergeDialog.getByRole('checkbox',{name:/Pessoa Não Selecionada/}).waitFor();
 assert.equal(await mergeDialog.getByRole('checkbox').count(),1);
 await mergeDialog.getByRole('button',{name:'Fechar',exact:true}).last().click();
 await accessDialog.getByRole('heading',{name:'Acesso',exact:true}).click();
 await accessDialog.waitFor();
 async function closeAccessFromBackdrop(viewport, minimumSides, minimumVertical, screenshot) {
  const bounds=await accessDialog.boundingBox();
  assert.ok(bounds);
  assert.ok(bounds.x>=minimumSides && viewport.width-bounds.x-bounds.width>=minimumSides);
  assert.ok(bounds.y>=minimumVertical && viewport.height-bounds.y-bounds.height>=minimumVertical);
  await page.screenshot({path:path.join(output,screenshot)});
  await page.mouse.click(bounds.x/2,bounds.y+bounds.height/2);
  await accessDialog.waitFor({state:'hidden'});
 }
 await closeAccessFromBackdrop({width:1440,height:1100},44,40,'acesso-margem-desktop.png');
 const mobileViewport={width:390,height:844};
 await page.setViewportSize(mobileViewport);
 await page.getByRole('button',{name:/^Acesso Autorizações/}).click();
 await accessDialog.waitFor();
 await closeAccessFromBackdrop(mobileViewport,21,31,'acesso-margem-mobile.png');
 await page.setViewportSize({width:1440,height:1100});
 await page.goto(base+'/?tcc=browser-protected&secao=avaliacao');await concept.waitFor();
 await context.clearCookies();await page.reload();await emailField.waitFor();assert.equal(new URL(page.url()).searchParams.get('tcc'),'browser-protected');assert.equal(new URL(page.url()).searchParams.get('secao'),'avaliacao');
 await page.screenshot({path:path.join(output,'email-link-login.png')});
 await writeFile(path.join(output,'email-link-result.json'),JSON.stringify({repositoryButtonOpensPublicDetail:true,anonymousShowsLogin:true,publicDetailBehindLogin:true,cancellationKeepsPublicView:true,publicViewHidesContactAndRegistration:true,noPrivateRequestBeforeLogin:true,cancellationPreservesDestination:true,realLocalOtpLogin:true,opensOriginalProcessAndSection:true,activeSessionSkipsOtp:true,expiredSessionPreservesDestination:true,otpRequests:loginRequests,productionTouched:false},null,2));
 await page.goto(base+'/');
 await page.getByRole('button',{name:'Entrar no Portal',exact:true}).click();
 await emailField.fill(participant);
 await login.getByRole('button',{name:'Enviar código',exact:true}).click();
 await login.getByPlaceholder('000000').waitFor();
 const participantCode=serverOutput.match(/\[Portal OTP desenvolvimento\] pessoa@ufes\.br: (\d{6})/)?.[1];
 assert.ok(participantCode,'Development-only participant OTP was generated locally');
 await login.getByPlaceholder('000000').fill(participantCode);
 await login.getByRole('button',{name:'Entrar',exact:true}).click();
 await login.waitFor({state:'hidden'});
 await page.getByRole('button',{name:'Meus TCCs',exact:true}).click();
 await page.getByRole('button',{name:'Vincular e-mails',exact:true}).click();
 await mergeDialog.getByText(secondAddress,{exact:true}).waitFor();
 const sendLinkCode=mergeDialog.getByRole('button',{name:'Enviar código',exact:true});
 await sendLinkCode.waitFor();
 assert.equal(await page.getByRole('button',{name:'Cadastrar TCC',exact:true}).count(),0);
 await mergeDialog.screenshot({path:path.join(output,'participante-vincular-emails.png')});
 const newEmail='endereco-adicional@example.invalid';
 await mergeDialog.getByLabel('E-mail a vincular').fill(newEmail);
 await sendLinkCode.click();
 const linkCodeField=mergeDialog.getByLabel('Código de confirmação');
 await linkCodeField.waitFor();
 const newEmailCode=serverOutput.split('\n').reverse().find(line=>line.startsWith(`[Portal OTP desenvolvimento] ${newEmail}: `))?.match(/(\d{6})$/)?.[1];
 assert.ok(newEmailCode,'Confirmation code issued to the additional address');
 await linkCodeField.fill(newEmailCode);
 await mergeDialog.getByRole('button',{name:'Confirmar vínculo',exact:true}).click();
 await mergeDialog.getByText(newEmail,{exact:true}).waitFor();
 await mergeDialog.getByRole('status').getByText(/vinculado/).waitFor();
 await mergeDialog.getByRole('button',{name:'Fechar',exact:true}).last().click();
 async function signInWithTestEmail(email){
  assert.ok((await page.request.post(base+'/api/auth/logout')).ok());
  await context.clearCookies();
  await page.goto(base+'/');
  await page.getByRole('button',{name:'Entrar no Portal',exact:true}).click();
  await emailField.fill(email);
  await login.getByRole('button',{name:'Enviar código',exact:true}).click();
  const otp=login.getByPlaceholder('000000');
  await otp.waitFor();
  const code=serverOutput.split('\n').reverse().find(line=>line.startsWith(`[Portal OTP desenvolvimento] ${email}: `))?.match(/(\d{6})$/)?.[1];
  assert.ok(code,'Local OTP generated for the selected login');
  await otp.fill(code);
  await login.getByRole('button',{name:'Entrar',exact:true}).click();
  await login.waitFor({state:'hidden'});
 }
 await signInWithTestEmail(eligibleStudent);
 await page.getByRole('button',{name:'Meus TCCs',exact:true}).click();
 await page.getByRole('button',{name:'Cadastrar TCC',exact:true}).waitFor();
 await page.getByRole('button',{name:'Vincular e-mails',exact:true}).waitFor();
 await page.screenshot({path:path.join(output,'estudante-pode-cadastrar.png')});

 async function openPresidencyProcessWith(email){
  await signInWithTestEmail(email);
  await page.getByRole('button',{name:'Meus TCCs',exact:true}).waitFor();
  const presidencyMenu=page.getByRole('button',{name:'Área do Presidente',exact:true});
  if(email===secondGroup[0])await presidencyMenu.waitFor();
  else {
   assert.equal(await presidencyMenu.count(),0);
   assert.equal(await page.getByRole('button',{name:'Configurações',exact:true}).count(),0);
  }
  await page.getByRole('button',{name:'Meus TCCs',exact:true}).click();
  await page.getByRole('button',{name:'Vincular e-mails',exact:true}).click();
  await mergeDialog.getByText('Solicite ao Master a vinculação de endereços para esta conta.',{exact:true}).waitFor();
  await mergeDialog.getByRole('button',{name:'Fechar',exact:true}).last().click();
  await page.goto(base+'/?tcc='+presidencyProcess.id+'&secao=docs');
  const docTab=tcc.getByRole('button',{name:'Documentos administrativos',exact:true});
  await docTab.waitFor();
  await docTab.click();
 }
 await openPresidencyProcessWith(secondGroup[1]);
 await tcc.getByText('Entre com o e-mail institucional para acessar as ações de assinatura.',{exact:true}).waitFor();
 assert.equal(await tcc.getByRole('button',{name:'Gov.br (apenas se a Asten falhar)',exact:true}).count(),0);
 await tcc.screenshot({path:path.join(output,'presidencia-email-alternativo.png')});
 await openPresidencyProcessWith(secondGroup[0]);
 const govbrFallback=tcc.getByRole('button',{name:'Gov.br (apenas se a Asten falhar)',exact:true}).first();
 await govbrFallback.waitFor();
 await page.setViewportSize({width:390,height:844});
 await govbrFallback.scrollIntoViewIfNeeded();
 assert.equal(await govbrFallback.evaluate(button=>button.scrollWidth<=button.clientWidth+1),true,'O aviso Gov.br deve caber no botão em telas estreitas.');
 assert.equal(await tcc.getByText('Entre com o e-mail institucional para acessar as ações de assinatura.',{exact:true}).count(),0);
 console.log('Acesso, vinculação por código, cadastro de aluno e assinatura institucional verificadas com dados locais.');

}catch(error){if(page){console.log(await page.locator('body').innerText());await page.screenshot({path:path.join(output,'email-link-failure.png')});}throw error;}finally{if(browser)await browser.close();if(child.exitCode===null){const stopped=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await stopped;}await rm(dir,{recursive:true,force:true});}
