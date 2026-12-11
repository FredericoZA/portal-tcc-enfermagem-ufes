import {createRequire} from 'node:module';
import {createHmac} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {DEMO_PROCESSES,INITIAL_SETTINGS} from '../src/services/demoSeed';
import {DEFAULT_DEFENSE_LOCATIONS} from '../src/utils/reservationLocation';
import {readDefenseVenueCatalog} from '../server/workflow/defenseVenueCatalog';
const {chromium}=createRequire(import.meta.url)(path.join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright'));
const dir=await mkdtemp(path.join(tmpdir(),'portal-browser-session-'));
const output=process.env.PORTAL_SCHEDULING_TEST_OUTPUT || '.portal-data';
await mkdir(output,{recursive:true});
const master='master-browser@edu.ufes.br',secret='browser-active-session-secret-0123456789abcdef';
const historicalName='Sala 2 no bloco de enfermagem';
const catalog=readDefenseVenueCatalog(undefined,[],Array.from({length:35},(_,index)=>`Local de histórico ${index+1}`));
const baseProcess={...structuredClone(DEMO_PROCESSES[0]),id:'browser-deletable',aluno1:{...DEMO_PROCESSES[0].aluno1,email:master},driveFolderId:undefined,defesa:{...structuredClone(DEMO_PROCESSES[0].defesa),invitationDriveFileId:undefined,local:historicalName}};
await writeFile(path.join(dir,'portal-state.json'),JSON.stringify({settings:{...INITIAL_SETTINGS,masterEmail:master,ownerEmail:master,defenseLocationCatalog:catalog},processes:[baseProcess,{...structuredClone(baseProcess),id:'browser-protected',driveFolderId:'institutional-record'}],memberships:[],signatureJobs:[]}));
const port=47000+Math.floor(Math.random()*500),base=`http://127.0.0.1:${port}`;
const child=spawn(process.execPath,['dist/server/server.cjs'],{cwd:process.cwd(),env:{...process.env,NODE_ENV:'development',HOST:'127.0.0.1',PORT:String(port),PORTAL_DATA_DIR:dir,PORTAL_PERSISTENCE_PROVIDER:'local_file',PORTAL_ALLOW_INSECURE_DEMO_AUTH:'false',PORTAL_TEST_DOCUMENT_RENDERER:'true',PORTAL_SERVE_COMPILED_CLIENT:'true',PORTAL_ALLOW_LOCAL_OTP_STORE:'true',PORTAL_ALLOW_LOCAL_SECRET_STORE:'true',PORTAL_SESSION_SECRET:secret,PORTAL_OTP_PEPPER:'browser-session-otp-pepper-0123456789abcdef',ASTEN_INTEGRATION_ENABLED:'false',SUPABASE_URL:'',SUPABASE_SECRET_KEY:'',SUPABASE_SERVICE_ROLE_KEY:'',VERCEL:''},stdio:'ignore'});
let browser,page;
try{
 const deadline=Date.now()+20000;while(true){try{if((await fetch(base+'/api/health')).ok)break;}catch{}if(Date.now()>deadline||child.exitCode!==null)throw Error('Test server did not start');await new Promise(r=>setTimeout(r,100));}
 const now=Math.floor(Date.now()/1000),issuedAt=now-3600;
 const value=Buffer.from(JSON.stringify({sessionId:'browser_session_fixture_1234567890',uid:`email:${master}`,email:master,emailVerified:true,authTime:issuedAt,issuedAt,expiresAt:now+3600,isDemo:false,method:'EMAIL_OTP'})).toString('base64url');
 browser=await chromium.launch({headless:true,ignoreDefaultArgs:['--hide-scrollbars'],executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});
 const context=await browser.newContext({viewport:{width:1440,height:1100}});
 await context.addCookies([{name:'portal_tcc_session',value:`${value}.${createHmac('sha256',secret).update(value).digest('base64url')}`,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);
 await context.route('**/*',r=>r.request().url().startsWith(base)||/^(blob|data):/.test(r.request().url())?r.continue():r.abort());
 page=await context.newPage();page.on('pageerror',e=>console.log('PAGEERROR',e.stack));page.on('console',m=>{if(m.type()==='error')console.log('CONSOLE',m.text());});let loginRequests=0;page.on('request',r=>{if(r.url().includes('/api/auth/request-code'))loginRequests++;});
 await page.goto(base+'/');
 await page.getByRole('button',{name:'Calendário',exact:true}).click();
 await page.getByRole('button',{name:'Filtrar locais do calendário'}).click();
 const locationFilter=page.getByRole('dialog',{name:'Locais exibidos no calendário'});
 for(const name of DEFAULT_DEFENSE_LOCATIONS)assert.equal(await locationFilter.getByRole('checkbox',{name,exact:true}).count(),1);
 await locationFilter.getByRole('button',{name:'Concluir',exact:true}).click();
 const renamed='Sala de Aula 2 — Bloco de Enfermagem';
 const alternateName='Sala de aula do bloco novo';
 await page.getByRole('button',{name:'Configurações',exact:true}).click();
 await page.getByRole('button',{name:/^Locais Edite e mescle/}).click();
 const places=page.getByRole('dialog',{name:'Locais',exact:true});
 const header=places.locator('header');
 const addControl=header.getByRole('button',{name:'Adicionar local',exact:true});
 const searchControl=header.getByRole('button',{name:/Buscar registros/});
 await searchControl.waitFor();
 assert.equal(await addControl.count(),1);
 const scrollHost=places.locator('[data-portal-scroll-host="true"]');
 await places.getByRole('rowheader',{name:'Local de histórico 35',exact:true}).waitFor();
 const tableHeader=scrollHost.locator('thead');
 const [headerBounds,sheetBounds]=await Promise.all([header.boundingBox(),tableHeader.boundingBox()]);
 assert.ok(headerBounds && sheetBounds && Math.abs(headerBounds.y+headerBounds.height-sheetBounds.y)<2);
 const desktopScroll=await scrollHost.evaluate(host=>{
  host.scrollTop=host.scrollHeight;
  return {top:host.scrollTop,barWidth:host.offsetWidth-host.clientWidth};
 });
 assert.ok(desktopScroll.top>0 && desktopScroll.barWidth>0,'The sheet reserves a visible vertical scrollbar');
 const scrolledHeader=await tableHeader.boundingBox();
 assert.ok(scrolledHeader && Math.abs(scrolledHeader.y-sheetBounds.y)<2,'The column header remains visible when the table scrolls');
 await scrollHost.evaluate(host=>{host.scrollTop=0;});
 await page.screenshot({path:path.join(output,'defense-locations-header.png')});
 await page.setViewportSize({width:390,height:720});
 const [mobileHeader,mobileTable]=await Promise.all([header.boundingBox(),tableHeader.boundingBox()]);
 assert.ok(mobileHeader && mobileTable && Math.abs(mobileHeader.y+mobileHeader.height-mobileTable.y)<2);
 const mobileScroll=await scrollHost.evaluate(host=>{
  host.scrollTop=host.scrollHeight;host.scrollLeft=host.scrollWidth;
  return {top:host.scrollTop,left:host.scrollLeft,barWidth:host.offsetWidth-host.clientWidth};
 });
 assert.ok(mobileScroll.top>0 && mobileScroll.left>0 && mobileScroll.barWidth>0,'The table scrolls within the modal on both axes on mobile');
 await scrollHost.evaluate(host=>{host.scrollTop=0;host.scrollLeft=0;});
 await page.screenshot({path:path.join(output,'defense-locations-header-mobile.png')});
 await page.setViewportSize({width:1440,height:1100});
 await places.getByRole('button',{name:`Editar ${DEFAULT_DEFENSE_LOCATIONS[2]}`,exact:true}).click();
 const edit=page.getByRole('dialog',{name:'Editar local',exact:true});
 await edit.getByLabel('Nome do local').fill(renamed);
 await edit.getByRole('button',{name:'Salvar local',exact:true}).click();
 await places.getByRole('rowheader',{name:renamed,exact:true}).waitFor();
 await places.getByRole('button',{name:'Adicionar local',exact:true}).click();
 const add=page.getByRole('dialog',{name:'Adicionar local',exact:true});
 const temporaryName='Sala sem TCC vinculado';
 await add.getByLabel('Nome do local').fill(temporaryName);
 await add.getByRole('button',{name:'Salvar local',exact:true}).click();
 const temporaryDelete=places.getByRole('button',{name:`Excluir ${temporaryName}`,exact:true});
 await temporaryDelete.click();
 const deletePlace=page.getByRole('dialog',{name:'Excluir local',exact:true});
 await deletePlace.getByRole('button',{name:'Cancelar',exact:true}).click();
 await temporaryDelete.waitFor();
 await temporaryDelete.click();
 await deletePlace.getByRole('button',{name:'Excluir',exact:true}).click();
 await temporaryDelete.waitFor({state:'hidden'});
 await places.getByText(`Local “${temporaryName}” excluído.`,{exact:true}).waitFor();
 await places.getByRole('button',{name:'Adicionar local',exact:true}).click();
 await add.getByLabel('Nome do local').fill(alternateName);
 await add.getByRole('button',{name:'Salvar local',exact:true}).click();
 const search=page.getByPlaceholder('Buscar por nome ou nome vinculado',{exact:true});
 async function searchLocations(value:string){
  await searchControl.click();
  await search.fill(value);
  await header.getByRole('heading',{name:'Locais',exact:true}).click();
  await search.waitFor({state:'hidden'});
 }
 await searchLocations(alternateName);
 assert.equal(await places.getByRole('rowheader',{name:historicalName,exact:true}).count(),0);
 await places.getByRole('checkbox',{name:`Selecionar ${alternateName}`,exact:true}).check();
 await searchLocations(historicalName);
 await places.getByRole('checkbox',{name:`Selecionar ${historicalName}`,exact:true}).check();
 await places.getByText('2 locais selecionados',{exact:true}).waitFor();
 await searchLocations('');
 await places.getByRole('button',{name:'Vincular selecionados',exact:true}).click();
 const merge=page.getByRole('dialog',{name:'Mesclar locais',exact:true});
 await merge.getByRole('listitem').filter({hasText:alternateName}).waitFor();
 await merge.getByRole('listitem').filter({hasText:historicalName}).waitFor();
 const targetSelect=merge.getByLabel('Local de destino');
 assert.equal(await targetSelect.getByRole('option',{name:alternateName,exact:true}).count(),0);
 assert.equal(await targetSelect.getByRole('option',{name:`${historicalName} (inativo)`,exact:true}).count(),0);
 await targetSelect.selectOption({label:renamed});
 await merge.screenshot({path:path.join(output,'defense-locations-merge.png')});
 const saved=page.waitForResponse(response=>response.request().method()==='PATCH' && response.url().endsWith('/api/admin/defense-locations'));
 await merge.getByRole('button',{name:'Confirmar mescla',exact:true}).click();
 const response=await saved;
 assert.equal(response.status(),200);
 assert.equal(response.request().postDataJSON().change.sourceIds.length,2);
 await merge.waitFor({state:'hidden'});
 const renamedRow=places.getByRole('row').filter({has:page.getByRole('rowheader',{name:renamed,exact:true})});
 await renamedRow.locator('summary').click();
 await renamedRow.getByText(alternateName,{exact:true}).waitFor();
 await renamedRow.getByText(historicalName,{exact:true}).waitFor();
 await places.getByText(`2 locais vinculados a ${renamed}.`,{exact:true}).waitFor();
 assert.equal(await places.getByRole('rowheader',{name:alternateName,exact:true}).count(),0);
 assert.equal(await places.getByRole('rowheader',{name:historicalName,exact:true}).count(),0);
 await places.getByRole('button',{name:`Excluir ${renamed}`,exact:true}).click();
 await deletePlace.getByRole('button',{name:'Excluir',exact:true}).click();
 await places.getByText(/Este local aparece no cadastro ou no histórico de um TCC/).waitFor();
 await places.getByRole('rowheader',{name:renamed,exact:true}).waitFor();
 const activePlace=places.getByRole('switch',{name:`${DEFAULT_DEFENSE_LOCATIONS[5]} ativo no cadastro`,exact:true});
 await activePlace.click();
 await activePlace.and(places.locator('[aria-checked="false"]')).waitFor();
 await places.screenshot({path:path.join(output,'defense-locations-admin.png')});
 await page.keyboard.press('Escape');
 await page.getByRole('button',{name:'Meus TCCs',exact:true}).click();
 const myTccSheet=page.locator('[data-portal-sheet="my-tccs"]');
 const authorCode=myTccSheet.locator('#process-row-browser-deletable .portal-role-process-button');
 await authorCode.waitFor();
 const tones={
  student:'rgb(22, 163, 74)',board:'rgb(70, 179, 107)',evaluator:'rgb(120, 198, 144)',coadvisor:'rgb(173, 219, 184)',
 };
 for(const [tone,color] of Object.entries(tones)){
  const marker=myTccSheet.locator(`[data-portal-role-tone="${tone}"] .portal-filter-dot`);
  assert.equal(await marker.evaluate(node=>getComputedStyle(node).backgroundColor),color);
 }
 assert.equal(await authorCode.evaluate(node=>getComputedStyle(node).backgroundColor),tones.student);
 await myTccSheet.locator('[data-portal-sheet-filter="true"]').screenshot({path:path.join(output,'meus-tccs-escala-de-verdes.png')});
 const myTccToolbar=page.locator('[data-portal-sheet="my-tccs"] .portal-sheet-toolbar');
 const registerTcc=myTccToolbar.getByRole('button',{name:'Cadastrar TCC',exact:true});
 await registerTcc.waitFor();
 const [registerBounds,linkBounds,searchBounds]=await Promise.all([
  registerTcc.boundingBox(),
  myTccToolbar.getByRole('button',{name:'Vincular e-mails',exact:true}).boundingBox(),
  myTccToolbar.getByRole('button',{name:/Buscar registros/}).boundingBox(),
 ]);
 assert.ok(registerBounds && linkBounds && searchBounds);
 const registerGap=linkBounds.x-registerBounds.x-registerBounds.width;
 const searchGap=searchBounds.x-linkBounds.x-linkBounds.width;
 assert.ok(registerGap>0 && Math.abs(registerGap-searchGap)<1,'Both action groups use the same separator spacing');
 await myTccToolbar.screenshot({path:path.join(output,'meus-tccs-separadores.png')});
 await page.setViewportSize({width:390,height:844});
 const mobileToolbar=await myTccToolbar.boundingBox();
 assert.ok(mobileToolbar && mobileToolbar.x+mobileToolbar.width<=390,'The separated toolbar fits the mobile viewport');
 await page.setViewportSize({width:1440,height:1100});
 await registerTcc.click();
 const notice=page.getByRole('note',{name:'Antes de solicitar o agendamento'});
 let reached=false;
 for(let step=0;step<12;step++){
  if(await page.getByRole('heading',{name:'Reserva do local',exact:true}).count()){reached=true;break;}
  const form=page.locator('form[aria-labelledby="registration-title"]');
  for(const select of await form.locator('select').all()){if(!await select.inputValue()){const value=await select.locator('option').evaluateAll(options=>options.map(o=>o.value).find(Boolean));if(value)await select.selectOption(value);}}
  for(const input of await form.locator('input:not([type="checkbox"]):not([type="hidden"])').all()){
   if(!await input.isVisible()||await input.getAttribute('readonly')!==null)continue;
   const type=await input.getAttribute('type')||'text';
   if(await input.inputValue())continue;
   const label=await input.evaluate(el=>(el as HTMLInputElement).labels?.[0]?.textContent?.toLowerCase() ?? '');
   const email=label.includes('orientador')?'orientacao@ufes.br':'amostra@edu.ufes.br';
   await input.fill(type==='email'?email:type==='date'?'2026-11-20':type==='time'?'14:10':type==='number'?'1234567':'Mariana Alves da Silva');
  }
  for(const textarea of await form.locator('textarea').all())if(!await textarea.inputValue())await textarea.fill('Trabalho demonstrativo para revisão do agendamento');
  await page.getByRole('button',{name:'Continuar',exact:true}).click();
 }
 assert.equal(reached,true,'scheduling section reached without creating a process');await notice.waitFor();
 assert.match(await notice.innerText(),/Bloqueio temporário/);
 assert.equal(await notice.locator('input').count(),0);
 const location=page.getByLabel(/Local da defesa/);
 const picker=page.getByRole('button',{name:'Ver calendário de horários'});
 const before=await notice.boundingBox(),venue=await location.boundingBox(),calendar=await picker.boundingBox();
 assert.ok(before&&venue&&calendar&&before.y<venue.y&&venue.x<calendar.x,'notice and location precede the calendar');
 assert.equal(await page.locator('form[aria-labelledby="registration-title"] input:is([type="date"],[type="time"])').count(),0);
 assert.equal(await picker.isEnabled(),false);
 const available=await location.locator('option').allTextContents().then(options=>options.slice(1,-1));
 assert.deepEqual(new Set(available),new Set(DEFAULT_DEFENSE_LOCATIONS.slice(0,-1).map(label=>label===DEFAULT_DEFENSE_LOCATIONS[2]?renamed:label)));
 await location.selectOption(DEFAULT_DEFENSE_LOCATIONS[3]);
 await page.getByText('O orientador recebe o pedido de confirmação do local.',{exact:true}).waitFor();
 await location.selectOption(DEFAULT_DEFENSE_LOCATIONS[0]);
 await page.getByText('A secretaria recebe o pedido de reserva.',{exact:true}).waitFor();
 assert.equal(await picker.isEnabled(),true);
 await picker.click();
 const month=page.getByRole('region',{name:'Calendário mensal de defesas'});
 await month.waitFor();
 const surfaces=await month.evaluate(element=>{
  const dialog=element.closest('[role="dialog"]')!;
  const reference=document.createElement('div');
  reference.style.backgroundColor='var(--portal-surface-panel)';
  dialog.append(reference);
  const lightGray=getComputedStyle(reference).backgroundColor;
  reference.remove();
  return {
   lightGray,
   chrome:[...dialog.querySelectorAll(':scope > :is(.portal-modal-divider,.portal-modal-body,.portal-modal-footer)')].map(part=>getComputedStyle(part).backgroundColor),
   month:getComputedStyle(element).backgroundColor,
  };
 });
 assert.deepEqual(surfaces.chrome,Array(3).fill(surfaces.lightGray));
 assert.notEqual(surfaces.month,surfaces.lightGray);
 await month.getByRole('button',{name:/^\d{1,2} de /}).first().click();
 const daily=page.getByRole('dialog',{name:/Horários da defesa/});
 await daily.getByRole('heading',{name:'Faixa de horários do local'}).waitFor();
 const dailyBackgrounds=await daily.locator(':scope > :is(.portal-modal-divider,.portal-modal-body,.portal-modal-footer)').evaluateAll(parts=>parts.map(part=>getComputedStyle(part).backgroundColor));
 assert.deepEqual(dailyBackgrounds,surfaces.chrome);
 await daily.getByRole('button',{name:'Voltar ao calendário'}).click();
 await page.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.screenshot({path:path.join(output,'scheduling-notice-agendamento.png'),fullPage:true});
 await page.setViewportSize({width:390,height:844});await notice.scrollIntoViewIfNeeded();assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);await page.screenshot({path:path.join(output,'scheduling-notice-mobile.png'),fullPage:true});
 assert.equal(loginRequests,0);console.log('PASS: catalog controls, protected and confirmed deletion, desktop and mobile scrolling, batch merge and registration scheduling.');

}catch(error){if(page){console.log(await page.locator('body').innerText());await page.screenshot({path:path.join(output,'scheduling-notice-failure.png')});}throw error;}finally{if(browser)await browser.close();if(child.exitCode===null){const stopped=new Promise(r=>child.once('exit',r));child.kill('SIGTERM');await stopped;}await rm(dir,{recursive:true,force:true});}
