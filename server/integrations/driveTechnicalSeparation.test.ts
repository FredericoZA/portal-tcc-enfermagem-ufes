import test from 'node:test';
import assert from 'node:assert/strict';
import {ensureProcessDriveStructure,bootstrapPortalDriveStructure} from '../../src/services/googleDriveOrganizer';
import {ensurePortalRenderFolder,resolvePortalTechnicalRoot,storePrivatePortalBackup} from './googleWorkspace';

const academic='academic_root_123456';
const technical='technical_root_123456';
const reply=(body:unknown)=>new Response(JSON.stringify(body),{status:200});
function configured(t:any){
 const previous=process.env.PORTAL_DRIVE_TECHNICAL_FOLDER_ID;
 process.env.PORTAL_DRIVE_TECHNICAL_FOLDER_ID=technical;
 t.after(()=>{if(previous===undefined)delete process.env.PORTAL_DRIVE_TECHNICAL_FOLDER_ID;else process.env.PORTAL_DRIVE_TECHNICAL_FOLDER_ID=previous;});
}

test('organizar processo cria apenas sua pasta e não recria formulários antigos ou resumo opcional',async t=>{
 const writes:any[]=[];
 t.mock.method(globalThis,'fetch',async(_input:unknown,init?:RequestInit)=>{
  if(init?.method==='POST'){const body=JSON.parse(String(init.body));writes.push(body);return reply({id:'process_folder',...body});}
  return reply({files:[]});
 });
 const result=await ensureProcessDriveStructure('test-token',academic,{id:'p1',protocolo:'TCC-2026-0001'});
 assert.equal(result.createdCount,1);
 assert.deepEqual(writes.map(item=>({name:item.name,parents:item.parents})),[{name:'TCC-2026-0001',parents:[academic]}]);
});

test('bootstrap da configuração cria somente documentos e processos na raiz acadêmica',async t=>{
 const writes:any[]=[];
 t.mock.method(globalThis,'fetch',async(_input:unknown,init?:RequestInit)=>{
  if(init?.method==='POST'){const body=JSON.parse(String(init.body));writes.push(body);return reply({id:`created_folder_${writes.length}`,name:body.name});}
  return reply({files:[]});
 });
 const result=await bootstrapPortalDriveStructure('test-token',academic);
 assert.deepEqual(writes.filter(item=>item.parents[0]===academic).map(item=>item.name),['Documentos','Processos']);
 assert.equal(result.folders.system,undefined);
 assert.equal(writes.some(item=>item.name==='00_SISTEMA'),false);
});

test('conversões e backups usam a raiz técnica sem criar outro Sistema',async t=>{
 configured(t);const writes:any[]=[];
 t.mock.method(globalThis,'fetch',async(input:unknown,init?:RequestInit)=>{
  const url=String(input);
  if(url.includes('/permissions?'))return reply({permissions:[{type:'user',role:'owner'}]});
  if(url.includes(`/files/${technical}?`))return reply({id:technical,mimeType:'application/vnd.google-apps.folder',parents:['owner_root'],capabilities:{canAddChildren:true}});
  if(url.includes('/files/owner_root?'))return reply({id:'owner_root',mimeType:'application/vnd.google-apps.folder',parents:[]});
  if(init?.method==='POST'){
   if(url.includes('uploadType=multipart'))return reply({id:'artifact',name:'file'});
   const body=JSON.parse(String(init.body));writes.push(body);return reply({id:`destination_${writes.length}`,name:body.name});
  }
  return reply({files:[]});
 });
 await ensurePortalRenderFolder('test-token',academic);
 await storePrivatePortalBackup({accessToken:'test-token',rootFolderId:academic,fileName:'PORTAL_TCC_BACKUP_2026-10-22T12-00-00Z.ptb',content:Buffer.from('encrypted fixture'),sha256:'a'.repeat(64)});
 assert.deepEqual(writes.map(item=>item.name),['03_TEMPORARIOS_DOCUMENTAIS','02_BACKUPS_CIFRADOS']);
 assert.ok(writes.every(item=>item.parents[0]===technical));
});

test('destino técnico público ou sem acesso limitado na raiz do Portal é recusado antes de gravar',async t=>{
 configured(t);let writes=0;
 const mock=t.mock.method(globalThis,'fetch',async(input:unknown,init?:RequestInit)=>{
  if(init?.method==='POST')writes++;
  if(String(input).includes('/permissions?'))return reply({permissions:[{type:'anyone',role:'reader'}]});
  if(String(input).includes('/files/owner_root?'))return reply({id:'owner_root',mimeType:'application/vnd.google-apps.folder',parents:[]});
  return reply({id:technical,mimeType:'application/vnd.google-apps.folder',parents:['owner_root'],capabilities:{canAddChildren:true}});
 });
 await assert.rejects(resolvePortalTechnicalRoot('test-token',academic),/compartilhada/);
 mock.mock.restore();
 t.mock.method(globalThis,'fetch',async()=>reply({id:technical,mimeType:'application/vnd.google-apps.folder',parents:[academic],capabilities:{canAddChildren:true}}));
 await assert.rejects(resolvePortalTechnicalRoot('test-token',academic),/ative o acesso limitado/i);
 assert.equal(writes,0);
});

test('produção sem destino técnico configurado falha sem recriar pastas acadêmicas',async t=>{
 const previous=process.env.PORTAL_DRIVE_TECHNICAL_FOLDER_ID;const previousMode=process.env.NODE_ENV;
 delete process.env.PORTAL_DRIVE_TECHNICAL_FOLDER_ID;process.env.NODE_ENV='production';
 t.after(()=>{if(previous===undefined)delete process.env.PORTAL_DRIVE_TECHNICAL_FOLDER_ID;else process.env.PORTAL_DRIVE_TECHNICAL_FOLDER_ID=previous;if(previousMode===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=previousMode;});
 t.mock.method(globalThis,'fetch',async()=>{throw new Error('Não deve chamar o provedor.');});
 await assert.rejects(resolvePortalTechnicalRoot('test-token',academic),/PORTAL_DRIVE_TECHNICAL_FOLDER_ID/);
});

test('aceita suporte técnico como filho direto do Portal com acesso ao conteúdo só do proprietário',async t=>{
 configured(t);
 const folder='application/vnd.google-apps.folder';
 const owner={type:'user',role:'owner'};
 const metadataOnly={type:'user',role:'reader',view:'metadata'};
 let permissions:Array<{type:string;role:string;view?:string}>=[owner,metadataOnly];
 const mock=t.mock.method(globalThis,'fetch',async(input:unknown)=>{
  const url=new URL(String(input));
  if(url.pathname.endsWith('/permissions'))return reply({permissions});
  if(url.pathname.endsWith('/files/'+technical)){
   assert.match(url.searchParams.get('fields')||'',/inheritedPermissionsDisabled/);
   return reply({id:technical,mimeType:folder,parents:[academic],inheritedPermissionsDisabled:true,capabilities:{canAddChildren:true}});
  }
  throw new Error('A pasta técnica já é filha direta da raiz.');
 });
 assert.equal(await resolvePortalTechnicalRoot('test-token',academic),technical);
 assert.equal(mock.mock.callCount(),2);
 permissions=[owner,{type:'user',role:'reader'}];
 await assert.rejects(resolvePortalTechnicalRoot('test-token',academic),/somente à conta proprietária/);
 permissions=[owner,{type:'group',role:'reader',view:'metadata'}];
 await assert.rejects(resolvePortalTechnicalRoot('test-token',academic),/somente à conta proprietária/);
 permissions=[];
 await assert.rejects(resolvePortalTechnicalRoot('test-token',academic),/somente à conta proprietária/);
});

test('pasta técnica em Documentos exige o caminho direto e acesso limitado',async t=>{
 configured(t);
 const mimeType='application/vnd.google-apps.folder';
 const documents='documents_123456';
 const unrelated='unrelated_123456';
 let inheritedPermissionsDisabled=true;
 let nested=false;
 let parentPermission={type:'user',role:'owner'};
 t.mock.method(globalThis,'fetch',async(input:unknown,init?:RequestInit)=>{
  assert.ok(!init?.method||init.method==='GET');
  const path=new URL(String(input)).pathname;
  if(path.endsWith('/permissions'))return reply({permissions:[parentPermission]});
  if(path.endsWith('/files/'+technical))return reply({id:technical,mimeType,parents:[nested?unrelated:documents],inheritedPermissionsDisabled,capabilities:{canAddChildren:true}});
  if(path.endsWith('/files/'+documents))return reply({id:documents,name:'Documentos',mimeType,parents:[academic]});
  if(path.endsWith('/files/'+unrelated))return reply({id:unrelated,name:'Documentos',mimeType,parents:[documents]});
  throw new Error('Chamada inesperada ao Google Drive.');
 });
 assert.equal(await resolvePortalTechnicalRoot('test-token',academic),technical);
 inheritedPermissionsDisabled=false;
 await assert.rejects(resolvePortalTechnicalRoot('test-token',academic),/ative o acesso limitado/i);
 inheritedPermissionsDisabled=true;
 parentPermission={type:'user',role:'reader'};
 await assert.rejects(resolvePortalTechnicalRoot('test-token',academic),/somente à conta proprietária/);
 nested=true;
 await assert.rejects(resolvePortalTechnicalRoot('test-token',academic),/use Documentos como pasta mãe direta/);
});
