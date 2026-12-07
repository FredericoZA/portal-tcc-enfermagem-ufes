import { createHash } from 'node:crypto';
import {readBoundedResponse,ResponseSizeError} from '../security/boundedResponse';
import {grantMissingDriveReaders} from './processDriveReaders';
import {buildDriveProcessFileName,buildDriveProcessFolderName,DRIVE_ACADEMIC_FOLDER_NAMES,DRIVE_ACADEMIC_FOLDER_ALIASES} from '../../src/utils/driveProcessLayout';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
const DRIVE_V2_API = 'https://www.googleapis.com/drive/v2';
const DRIVE_V2_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v2';

const escapeQuery = (value: string) => value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
export type ProcessFormArchiveType='CADASTRO_INICIAL'|'CONFIRMACAO_LOCAL'|'AVALIACAO'|'DADOS_FINAIS'|(string & {});

async function driveRequest(url: string, accessToken: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, signal:init.signal??AbortSignal.timeout(30_000), headers: { Authorization: `Bearer ${accessToken}`, ...(init.headers || {}) } });
  if (!response.ok) {
    const payload = await response.json().catch(() => ({}));
    throw Object.assign(new Error(String(payload?.error?.message || `Google Drive respondeu ${response.status}.`)),{status:response.status});
  }
  return response;
}

export function isUnsafePrivateContainerPermission(permission:any):boolean{
  const type=String(permission?.type||'').toLowerCase();
  const role=String(permission?.role||'').toLowerCase();
  if(type!=='user')return true;
  return !['owner','organizer','fileorganizer','writer','commenter','reader'].includes(role);
}

export async function listDriveFilePermissions(accessToken:string,fileId:string):Promise<any[]>{
  const permissions:any[]=[],seen=new Set<string>();
  let pageToken='';
  do{
    const params=new URLSearchParams({fields:'permissions(id,type,role,domain,emailAddress,view),nextPageToken',pageSize:'100',supportsAllDrives:'true',...(pageToken?{pageToken}:{})});
    const response=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions?${params}`,accessToken);
    const result=await response.json();
    if(result.permissions!==undefined&&!Array.isArray(result.permissions))throw new Error('Não foi possível conferir as permissões do Google Drive.');
    permissions.push(...(result.permissions||[]));
    if(result.nextPageToken!==undefined&&typeof result.nextPageToken!=='string')throw new Error('Paginação de permissões inválida no Google Drive.');
    pageToken=result.nextPageToken||'';
    if(pageToken){
      if(seen.has(pageToken)||seen.size>=100)throw new Error('Não foi possível concluir a conferência das permissões do Google Drive.');
      seen.add(pageToken);
    }
  }while(pageToken);
  return permissions;
}

async function assertPrivateContainer(accessToken:string,fileId:string){
  const permissions=await listDriveFilePermissions(accessToken,fileId);
  const unauthorized=permissions.filter(isUnsafePrivateContainerPermission);
  if(unauthorized.length)throw new Error('O destino no Google Drive possui compartilhamento público, por domínio, grupo ou permissão não reconhecida. Acesso nominal de usuários autorizados pode permanecer.');
}

async function updateProcessFolderMetadata(accessToken:string,id:string,metadata:{name?:string;properties?:Record<string,string>;inheritedPermissionsDisabled?:true}){
  const response=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,inheritedPermissionsDisabled&supportsAllDrives=true`,accessToken,{
    method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(metadata),
  });
  if(!metadata.inheritedPermissionsDisabled)return;
  const saved=await response.json();
  if(saved.id!==id||saved.inheritedPermissionsDisabled!==true)
    throw new Error('A pasta do processo ainda não tem o acesso limitado confirmado pelo Google Drive.');
}

async function ensureFolder(accessToken: string, parentId: string, name: string, aliases:readonly string[]=[name], appProperties:Record<string,string>={}, properties:Record<string,string>={}) {
  const names=[...new Set([name,...aliases])];
  const query = `(${names.map(value=>`name = '${escapeQuery(value)}'`).join(' or ')}) and mimeType = 'application/vnd.google-apps.folder' and '${escapeQuery(parentId)}' in parents and trashed = false`;
  const result = await driveRequest(`${DRIVE_API}/files?q=${encodeURIComponent(query)}&fields=files(id,name,webViewLink,appProperties,properties,inheritedPermissionsDisabled),nextPageToken&pageSize=2&supportsAllDrives=true&includeItemsFromAllDrives=true`, accessToken);
  const listing=await result.json(),files=listing.files||[];
  if (files.length > 1||listing.nextPageToken) throw new Error(`Há pastas duplicadas chamadas ${name}. Corrija a estrutura antes de arquivar.`);
  if (files[0]) { await assertPrivateContainer(accessToken,String(files[0].id)); return files[0]; }
  const created = await driveRequest(`${DRIVE_API}/files?fields=id,name,webViewLink,properties,inheritedPermissionsDisabled&supportsAllDrives=true`, accessToken, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentId], appProperties: { portal: 'portal-tcc', ...appProperties },properties,inheritedPermissionsDisabled:true })
  });
  const folder=await created.json();
  if(typeof folder.id!=='string'||!folder.id)throw new Error('O Google Drive não confirmou a criação da pasta do processo.');
  if(folder.inheritedPermissionsDisabled!==true){
    await updateProcessFolderMetadata(accessToken,folder.id,{inheritedPermissionsDisabled:true});
    folder.inheritedPermissionsDisabled=true;
  }
  return folder;
}

async function isWithinDriveFolder(accessToken:string,file:any,ancestorId:string):Promise<boolean>{
  let parents=file.parents;const visited=new Set<string>();
  for(let depth=0;depth<10;depth++){
    if(!Array.isArray(parents)||parents.length!==1||typeof parents[0]!=='string'||visited.has(parents[0]))return false;
    if(parents[0]===ancestorId)return true;
    const id=parents[0];visited.add(id);
    const parent=await(await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,mimeType,trashed,parents&supportsAllDrives=true`,accessToken)).json();
    if(parent.id!==id||parent.trashed||parent.mimeType!=='application/vnd.google-apps.folder')return false;
    parents=parent.parents;
  }
  return false;
}

async function findArchivedFiles(accessToken:string,query:string):Promise<any[]>{
  const response=await driveRequest(`${DRIVE_API}/files?q=${encodeURIComponent(query)}&fields=files(id,name,mimeType,trashed,parents,webViewLink,appProperties,properties,sha256Checksum,inheritedPermissionsDisabled),nextPageToken&pageSize=2&supportsAllDrives=true&includeItemsFromAllDrives=true`,accessToken);
  const result=await response.json();
  if(!Array.isArray(result.files)||result.nextPageToken||result.files.length>1)throw new Error('Há arquivos duplicados para o mesmo vínculo no Google Drive.');
  return result.files;
}

async function verifyProcessFolderBinding(input:{accessToken:string;rootFolderId:string;protocol:string;processId?:string;protocolAliases?:readonly string[]},folder:any):Promise<void>{
  const properties=folder.appProperties||{};
  const names=[input.protocol,...input.protocolAliases||[]];
  const matchesName=names.some(name=>folder.name===name||String(folder.name||'').startsWith(`${name} - `));
  const folderMime='application/vnd.google-apps.folder';
  if(folder.trashed||folder.mimeType!==folderMime||!Array.isArray(folder.parents)||folder.parents.length!==1||properties.portalProcessId&&properties.portalProcessId!==input.processId||!matchesName&&!(input.processId&&properties.portalProcessId===input.processId))throw new Error('A pasta não corresponde ao processo solicitado.');
  const read=async(id:string)=>(await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,trashed,parents&supportsAllDrives=true`,input.accessToken)).json();
  let parent=await read(folder.parents[0]);
  if(parent.mimeType===folderMime&&/^\d{4}$/.test(String(parent.name||''))&&parent.parents?.length===1)parent=await read(parent.parents[0]);
  if(parent.trashed||parent.mimeType!==folderMime||!DRIVE_ACADEMIC_FOLDER_ALIASES.processes.includes(parent.name)||parent.parents?.length!==1||parent.parents[0]!==input.rootFolderId)throw new Error('A pasta não pertence à árvore deste processo na raiz do Portal.');
}

export async function ensurePortalProcessDriveFolder(input:{accessToken:string;rootFolderId:string;protocol:string;processId:string;folderId?:string;studentNames?:readonly string[];legacy?:boolean;protocolAliases?:readonly string[]}){
  await assertPrivateContainer(input.accessToken,input.rootFolderId);
  const folderName=buildDriveProcessFolderName({protocol:input.protocol,studentNames:input.studentNames||[],legacy:input.legacy});
  let processFolder:any;
  if(input.folderId){
    processFolder=await(await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(input.folderId)}?fields=id,name,mimeType,trashed,parents,webViewLink,appProperties,properties,inheritedPermissionsDisabled&supportsAllDrives=true`,input.accessToken)).json();
    if(processFolder.id!==input.folderId)throw new Error('O Drive não confirmou a pasta vinculada ao processo.');
  }else{
    const query=`mimeType = 'application/vnd.google-apps.folder' and appProperties has { key='portalProcessId' and value='${escapeQuery(input.processId)}' } and trashed = false`;
    [processFolder]=await findArchivedFiles(input.accessToken,query);
  }
  if(processFolder){
    await verifyProcessFolderBinding(input,processFolder);
    await assertPrivateContainer(input.accessToken,String(processFolder.id));
  }else{
    const processes=await ensureFolder(input.accessToken,input.rootFolderId,DRIVE_ACADEMIC_FOLDER_NAMES.processes,DRIVE_ACADEMIC_FOLDER_ALIASES.processes);
    processFolder=await ensureFolder(input.accessToken,processes.id,folderName,[folderName,input.protocol],{portalProcessId:input.processId,protocol:input.protocol},{portalDriveLayout:'flat-v1'});
    if(processFolder.appProperties?.portalProcessId&&processFolder.appProperties.portalProcessId!==input.processId)throw new Error('A pasta encontrada pertence a outro processo.');
  }
  const updateName=Boolean(input.studentNames?.some(name=>name.trim())&&processFolder.name!==folderName);
  const updateLayout=processFolder.properties?.portalDriveLayout!=='flat-v1';
  const enableLimitedAccess=processFolder.inheritedPermissionsDisabled!==true;
  if(updateName||updateLayout||enableLimitedAccess)await updateProcessFolderMetadata(input.accessToken,String(processFolder.id),{
    ...(updateName?{name:folderName}:{}),
    ...(updateLayout?{properties:{...processFolder.properties,portalDriveLayout:'flat-v1'}}:{}),
    ...(enableLimitedAccess?{inheritedPermissionsDisabled:true}:{}),
  });
  return {id:String(processFolder.id),webViewLink:String(processFolder.webViewLink||`https://drive.google.com/drive/folders/${processFolder.id}`)};
}

/** Private, stable-ID mirror. Equal content performs no upload or permission change. */
function strongDriveETag(value: unknown): value is string {
  return typeof value === 'string' && /^"[^"\r\n]+"$/.test(value);
}

export async function syncProcessDataMarkdown(input:{accessToken:string;processFolderId:string;processId:string;fileName?:string;markdown:string;revision:number;fileId?:string;assertCurrent:()=>boolean|Promise<boolean>;bindFileId?:(id:string)=>Promise<void>}):Promise<{id:string;name:string;webViewLink?:string}>{
  const current=async()=>{if(!await input.assertCurrent())throw new Error('Os dados do processo mudaram durante a sincronização.');};
  await current();
  if(!Number.isSafeInteger(input.revision)||input.revision<1)throw new Error('Revisão dos dados inválida.');
  await assertPrivateContainer(input.accessToken,input.processFolderId);
  const bytes=Buffer.from(input.markdown,'utf8');
  if(!bytes.length||bytes.length>512*1024)throw new Error('O registro de dados ultrapassa o tamanho permitido.');
  const sha256=createHash('sha256').update(bytes).digest('hex');
  const fileName=String(input.fileName||'00 - Dados do processo.md').replace(/[\r\n/\\]/g,'_');
  const query=`'${escapeQuery(input.processFolderId)}' in parents and trashed = false and ((properties has { key='portalProcessData' and value='flat-v1' } and properties has { key='portalProcessId' and value='${escapeQuery(input.processId)}' }) or (appProperties has { key='portalProcessId' and value='${escapeQuery(input.processId)}' } and appProperties has { key='artifactType' and value='PROCESS_DATA' }) or name = '${escapeQuery(fileName)}')`;
  const [listed]=await findArchivedFiles(input.accessToken,query);
  if(input.fileId&&listed&&input.fileId!==listed.id)throw new Error('O arquivo de dados vinculado mudou.');
  let fileId=input.fileId||listed?.id,existing:any,etag:string|undefined;
  let useVersion2Upload=false;
  const fields='id,name,mimeType,trashed,parents,webViewLink,appProperties,properties,sha256Checksum,version';
  const read=async(id:string)=>{
    if(!/^[a-zA-Z0-9_-]{10,150}$/.test(id))throw new Error('Identificador do arquivo de dados inválido.');
    try{const response=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=${fields}&supportsAllDrives=true`,input.accessToken);return {file:await response.json(),etag:response.headers.get('etag')||undefined};}
    catch(error){if((error as {status?:number}).status===404)return undefined;throw error;}
  };
  if(fileId){const selected=await read(fileId);existing=selected?.file;etag=selected?.etag;if(listed&&!existing)throw new Error('O arquivo de dados mudou durante a consulta.');}
  if(existing){
    const properties=existing.properties||{},privateProperties=existing.appProperties||{};
    if(existing.id!==fileId||existing.trashed||!['text/markdown','text/plain'].includes(existing.mimeType)||properties.portalProcessId&&properties.portalProcessId!==input.processId||privateProperties.portalProcessId&&privateProperties.portalProcessId!==input.processId||!await isWithinDriveFolder(input.accessToken,existing,input.processFolderId))throw new Error('O registro de dados existente pertence a outro destino.');
    await assertPrivateContainer(input.accessToken,fileId);
    const storedRevision=Number(properties.portalProcessDataRevision||privateProperties.portalProcessDataRevision||0);
    if(!Number.isSafeInteger(storedRevision)||storedRevision<0||storedRevision>input.revision)throw new Error('O Drive já possui uma revisão mais recente dos dados.');
    const currentSha=existing.sha256Checksum||properties.portalProcessDataSha256||privateProperties.sha256;
    await current();
    if(currentSha===sha256&&storedRevision===input.revision&&properties.portalProcessData==='flat-v1'&&properties.portalProcessId===input.processId&&existing.name===fileName){
      if(input.fileId!==fileId&&input.bindFileId)await input.bindFileId(fileId);
      await current();return existing;
    }
    if(!strongDriveETag(etag)){
      if(!/^\d+$/.test(String(existing.version||'')))throw Error('O Drive não forneceu uma condição segura para atualizar os dados. A sincronização permanece pendente.');
      // Drive v2 exposes the file ETag as a resource field. Pair it with the
      // same provider version previously checked against the expected folder.
      const response=await driveRequest(`${DRIVE_V2_API}/files/${encodeURIComponent(fileId!)}?fields=id,version,etag&supportsAllDrives=true`,input.accessToken);
      const version=await response.json();
      if(version.id!==fileId||String(version.version)!==String(existing.version))throw Error('O arquivo de dados mudou no Drive. A sincronização permanece pendente.');
      if(!strongDriveETag(version.etag))throw Error('O Drive não forneceu uma condição segura para atualizar os dados. A sincronização permanece pendente.');
      etag=version.etag;
      useVersion2Upload=true;
    }
  }
  if(!fileId){
    if(!input.bindFileId)throw new Error('O ID do arquivo de dados precisa ser persistido antes da criação.');
    fileId=await reserveProcessFormPdfId(input.accessToken);
  }
  if(input.fileId!==fileId){
    if(!input.bindFileId)throw new Error('O vínculo do arquivo de dados precisa ser persistido antes da atualização.');
    await input.bindFileId(fileId);
  }
  await current();
  const publicProperties={...existing?.properties,portalProcessData:'flat-v1',portalProcessId:input.processId,portalProcessDataSha256:sha256,portalProcessDataRevision:String(input.revision)};
  const privateProperties={...existing?.appProperties,portal:'portal-tcc',schema:'10',portalProcessId:input.processId,artifactType:'PROCESS_DATA',sha256,portalProcessDataRevision:String(input.revision)};
  const metadata=useVersion2Upload
    ?{title:fileName,mimeType:'text/markdown',properties:[
        ...Object.entries(publicProperties).map(([key,value])=>({key,value,visibility:'PUBLIC'})),
        ...Object.entries(privateProperties).map(([key,value])=>({key,value,visibility:'PRIVATE'})),
      ]}
    :{...(!existing?{id:fileId,parents:[input.processFolderId]}:{}),name:fileName,mimeType:'text/markdown',appProperties:privateProperties,properties:publicProperties};
  const boundary=`portal_data_${Date.now().toString(36)}`;
  const body=Buffer.concat([Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: text/markdown; charset=UTF-8\r\n\r\n`),bytes,Buffer.from(`\r\n--${boundary}--`)]);
  const uploadApi=useVersion2Upload?DRIVE_V2_UPLOAD_API:DRIVE_UPLOAD_API;
  try{await driveRequest(`${uploadApi}/files${existing?`/${encodeURIComponent(fileId)}`:''}?uploadType=multipart&fields=id&supportsAllDrives=true`,input.accessToken,{method:useVersion2Upload?'PUT':existing?'PATCH':'POST',headers:{'Content-Type':`multipart/related; boundary=${boundary}`,...(existing?{'If-Match':etag!}:{})},body});}
  catch(error){const status=(error as {status?:number}).status;if(status===412)throw new Error('O arquivo de dados mudou no Drive. A sincronização permanece pendente.');if(status!==409||existing)throw error;}
  await current();
  const confirmed=(await read(fileId))?.file;
  const actualSha=confirmed?.sha256Checksum||confirmed?.properties?.portalProcessDataSha256||confirmed?.appProperties?.sha256;
  if(!confirmed||confirmed.id!==fileId||confirmed.trashed||actualSha!==sha256||confirmed.properties?.portalProcessDataRevision!==String(input.revision)||!await isWithinDriveFolder(input.accessToken,confirmed,input.processFolderId))throw new Error('A revisão dos dados no Drive não foi confirmada.');
  await current();return confirmed;
}


export function buildProcessArchiveFileName(input:{protocol:string;studentNames:string[];artifactLabel:string;version:number;title?:string;extension?:string}){
  return buildDriveProcessFileName({...input,kind:input.artifactLabel});
}

export async function reserveProcessFormPdfId(accessToken: string): Promise<string> {
  const response = await driveRequest(`${DRIVE_API}/files/generateIds?count=1&space=drive&type=files`, accessToken);
  const id = (await response.json()).ids?.[0];
  if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{10,}$/.test(id)) throw new Error('O Drive não confirmou o identificador do comprovante.');
  return id;
}

export async function readProcessFormPdfById(accessToken: string, fileId: string, expected: {processId: string; formType: string; formVersion: number; allowedHashes: readonly string[]}): Promise<{pdf: Buffer; fileName: string; sha256: string} | null> {
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(fileId)) throw new Error('Identificador do comprovante inválido.');
  const response = await fetch(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id&supportsAllDrives=true`, {
    headers:{Authorization:`Bearer ${accessToken}`}, signal:AbortSignal.timeout(15_000),
  });
  if (response.status === 404) return null;
  if (!response.ok || (await response.json()).id !== fileId) throw new Error('O Drive não confirmou o arquivo arquivado.');
  const {pdf,fileName} = await downloadDrivePdf(accessToken,fileId,expected);
  const sha256 = createHash('sha256').update(pdf).digest('hex');
  if (!expected.allowedHashes.includes(sha256)) throw new Error('O PDF arquivado não corresponde a uma tentativa registrada para este comprovante.');
  return {pdf,fileName,sha256};
}

export async function uploadProcessFormPdf(input:{accessToken:string;processFolderId:string;processId:string;protocol:string;studentNames:string[];formType:ProcessFormArchiveType;version:number;pdf:Buffer;sha256:string;reservedFileId?:string;readerEmails?:string[]}){
  if (input.reservedFileId && !/^[a-zA-Z0-9_-]{10,}$/.test(input.reservedFileId)) throw new Error('Identificador de arquivo reservado inválido.');
  await assertPrivateContainer(input.accessToken,input.processFolderId);
  if(!input.pdf.subarray(0,5).equals(Buffer.from('%PDF-')))throw new Error('O formulário gerado não é um PDF válido.');
  if(input.pdf.length>16*1024*1024)throw new Error('O PDF do formulário não pode ultrapassar 16 MB.');
  const destination={id:input.processFolderId};
  const version=String(Math.max(1,Math.floor(input.version||1)));
  const finish=async(file:any)=>{
    if(input.readerEmails?.length&&['CADASTRO_INICIAL','CONFIRMACAO_LOCAL'].includes(input.formType)){
      await resolvePrivateDriveBrowserLinks({accessToken:input.accessToken,fileId:String(file.id),email:input.readerEmails[0],readerEmails:input.readerEmails,processId:input.processId,artifactType:input.formType,formVersion:input.version,expectedSha256:input.sha256,allowPublicRead:input.formType==='CONFIRMACAO_LOCAL'});
    }
    return file;
  };
  const duplicateQuery=`appProperties has { key='portalProcessId' and value='${escapeQuery(input.processId)}' } and appProperties has { key='formType' and value='${escapeQuery(input.formType)}' } and appProperties has { key='formVersion' and value='${version}' } and trashed = false`;
  const existing=await findArchivedFiles(input.accessToken,duplicateQuery);
  if(existing.length>1)throw new Error('Foram encontrados PDFs duplicados para a mesma versão do formulário.');
  if(existing[0]){if((input.reservedFileId&&existing[0].id!==input.reservedFileId)||existing[0].appProperties?.sha256!==input.sha256||existing[0].sha256Checksum&&String(existing[0].sha256Checksum).toLowerCase()!==input.sha256.toLowerCase()||!await isWithinDriveFolder(input.accessToken,existing[0],input.processFolderId))throw new Error('Conflito de integridade na versão já arquivada do formulário.');return finish(existing[0]);}
  const fileName=buildProcessArchiveFileName({protocol:input.protocol,studentNames:input.studentNames,artifactLabel:`FORMULARIO_${input.formType}`,version:input.version});
  const boundary=`portal_form_${Date.now().toString(36)}`;
  const metadata=Buffer.from(JSON.stringify({...(input.reservedFileId?{id:input.reservedFileId}:{}),name:fileName,parents:[destination.id],mimeType:'application/pdf',appProperties:{portal:'portal-tcc',schema:'5',portalProcessId:input.processId,formType:input.formType,formVersion:version,sha256:input.sha256}}),'utf8');
  const body=Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,'ascii'),metadata,
    Buffer.from(`\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,'ascii'),input.pdf,
    Buffer.from(`\r\n--${boundary}--`,'ascii')
  ]);
  const upload=await driveRequest(`${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true`,input.accessToken,{method:'POST',headers:{'Content-Type':`multipart/related; boundary=${boundary}`},body});
  return finish(await upload.json());
}

async function uploadArtifactPdf(input:{rootFolderId?:string;protocol?:string;accessToken:string;processFolderId:string;processId:string;jobId:string;documentType:string;lifecycle:'GERADO'|'ASSINADO';fileName:string;pdf:Buffer;sha256:string;readerEmails?:string[]}){
  await assertPrivateContainer(input.accessToken,input.processFolderId);
  if (!input.pdf.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new Error('O artefato documental não é um PDF válido.');
  const destination={id:input.processFolderId};
  if(input.rootFolderId)await assertPrivateContainer(input.accessToken,input.rootFolderId);
  const duplicateQuery = `appProperties has { key='portalProcessId' and value='${escapeQuery(input.processId)}' } and appProperties has { key='portalSignatureJobId' and value='${escapeQuery(input.jobId)}' } and appProperties has { key='portalLifecycle' and value='${input.lifecycle}' } and trashed = false`;
  const existing = await findArchivedFiles(input.accessToken,duplicateQuery);
  const finish=async(file:any)=>{
    if(input.readerEmails?.length&&(input.lifecycle==='ASSINADO'||input.documentType==='CONVITE')){
      await resolvePrivateDriveBrowserLinks({accessToken:input.accessToken,fileId:String(file.id),email:input.readerEmails[0],readerEmails:input.readerEmails,processId:input.processId,artifactType:input.documentType,signatureJobId:input.jobId,expectedSha256:input.sha256,allowPublicRead:true});
    }
    return file;
  };
  if (existing.length > 1) throw new Error('Foram encontrados PDFs duplicados para o mesmo trabalho de assinatura.');
  if(existing[0]){if(existing[0].appProperties?.sha256!==input.sha256||existing[0].sha256Checksum&&String(existing[0].sha256Checksum).toLowerCase()!==input.sha256.toLowerCase()||existing[0].appProperties?.artifactType!==input.documentType||!await isWithinDriveFolder(input.accessToken,existing[0],input.rootFolderId||input.processFolderId))throw new Error('Conflito de integridade no arquivo já existente do Drive.');return finish(existing[0]);}

  const boundary = `portal_${Date.now().toString(36)}`;
  const metadata = Buffer.from(JSON.stringify({ name: input.fileName, parents: [destination.id], mimeType: 'application/pdf', appProperties: { portal: 'portal-tcc',schema:'7',portalProcessId:input.processId,portalSignatureJobId:input.jobId,portalLifecycle:input.lifecycle,artifactType:input.documentType,sha256:input.sha256 } }), 'utf8');
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`, 'ascii'), metadata,
    Buffer.from(`\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`, 'ascii'), input.pdf,
    Buffer.from(`\r\n--${boundary}--`, 'ascii')
  ]);
  const upload = await driveRequest(`${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true`, input.accessToken, {
    method: 'POST', headers: { 'Content-Type': `multipart/related; boundary=${boundary}` }, body
  });
  return finish(await upload.json());
}

/** Recover only an already created invitation belonging to this exact workflow action.
 * This is a readback after a lost upload ACK; no upload/conversion or ACL change. */
export async function readExistingGeneratedInvitation(input:{accessToken:string;rootFolderId:string;processId:string;jobId:string;expectedFileId?:string}):Promise<{id:string;fileName:string;sha256:string}|null>{
  const fields='id,name,mimeType,trashed,parents,appProperties';
  let file:any;
  if(input.expectedFileId){
    if(!/^[a-zA-Z0-9_-]{10,}$/.test(input.expectedFileId))throw new Error('Identificador do convite inválido.');
    const response=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(input.expectedFileId)}?fields=${fields}&supportsAllDrives=true`,input.accessToken);
    file=await response.json();
  }else{
    const query=`appProperties has { key='portalProcessId' and value='${escapeQuery(input.processId)}' } and appProperties has { key='portalSignatureJobId' and value='${escapeQuery(input.jobId)}' } and appProperties has { key='portalLifecycle' and value='GERADO' } and trashed = false`;
    const response=await driveRequest(`${DRIVE_API}/files?q=${encodeURIComponent(query)}&fields=files(${fields}),nextPageToken&pageSize=2&supportsAllDrives=true&includeItemsFromAllDrives=true`,input.accessToken);
    const result=await response.json();
    if(!Array.isArray(result.files)||result.files.length>1||result.nextPageToken)throw new Error('O Drive não confirmou uma única cópia do convite desta execução.');
    file=result.files[0];if(!file)return null;
  }
  const properties=file?.appProperties||{};
  if(!file?.id||(input.expectedFileId&&file.id!==input.expectedFileId)||file.trashed||file.mimeType!=='application/pdf'||properties.portal!=='portal-tcc'
    ||properties.portalProcessId!==input.processId||properties.portalSignatureJobId!==input.jobId
    ||properties.portalLifecycle!=='GERADO'||properties.artifactType!=='CONVITE'||!/^[a-f0-9]{64}$/.test(properties.sha256||'')){
    throw new Error('O convite existente não corresponde à revisão desta execução.');
  }
  let parents=file.parents;let inside=false;
  for(let depth=0;depth<8;depth++){
    if(!Array.isArray(parents)||parents.length!==1||typeof parents[0]!=='string')break;
    if(parents[0]===input.rootFolderId){inside=true;break;}
    const response=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(parents[0])}?fields=id,mimeType,trashed,parents&supportsAllDrives=true`,input.accessToken);
    const parent=await response.json();
    if(parent.trashed||parent.mimeType!=='application/vnd.google-apps.folder'||parent.id!==parents[0])break;
    parents=parent.parents;
  }
  if(!inside)throw new Error('O convite não pertence à raiz privada deste Portal.');
  const {pdf,fileName}=await downloadDrivePdf(input.accessToken,String(file.id),{processId:input.processId,artifactType:'CONVITE',signatureJobId:input.jobId,allowPublicRead:true,expectedSha256:properties.sha256});
  const sha256=createHash('sha256').update(pdf).digest('hex');
  if(sha256!==properties.sha256)throw new Error('O hash do convite existente não foi confirmado.');
  return {id:String(file.id),fileName,sha256};
}

export async function uploadGeneratedPdfToDrive(input:{rootFolderId?:string;protocol?:string;accessToken:string;processFolderId:string;processId:string;jobId:string;documentType:string;fileName:string;pdf:Buffer;sha256:string;readerEmails?:string[]}){return uploadArtifactPdf({...input,lifecycle:'GERADO'});}
export async function uploadSignedPdfToDrive(input:{rootFolderId?:string;protocol?:string;accessToken:string;processFolderId:string;processId:string;jobId:string;documentType:string;fileName:string;pdf:Buffer;sha256:string;previousFileId?:string;readerEmails?:string[]}){const uploaded=await uploadArtifactPdf({...input,lifecycle:'ASSINADO'});if(input.previousFileId&&input.previousFileId!==String(uploaded.id))await markDriveFileSuperseded(input.accessToken,input.previousFileId,String(uploaded.id));return uploaded;}

export function buildSupersededAppProperties(existing:Record<string,string>|undefined,supersededBy:string,supersededAt:string){
  return {...(existing||{}),lifecycle:'SUPERSEDED',supersededBy,supersededAt};
}

async function markDriveFileSuperseded(accessToken:string,fileId:string,supersededBy:string){
  if(!fileId||fileId===supersededBy)return;
  const currentResponse=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,appProperties&supportsAllDrives=true`,accessToken);
  const current=await currentResponse.json();
  const appProperties=buildSupersededAppProperties(current.appProperties,String(supersededBy),new Date().toISOString());
  await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id&supportsAllDrives=true`,accessToken,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({appProperties})});
}

export async function uploadProcessSourcePdf(input:{accessToken:string;processFolderId:string;processId:string;artifactType:'TRABALHO_COMPLETO'|'RESUMO_EXPANDIDO'|'COMPROVANTE_LOCAL';fileName:string;version:number;previousFileId?:string;pdf:Buffer;sha256:string}){
  await assertPrivateContainer(input.accessToken,input.processFolderId);
  if(!input.pdf.subarray(0,5).equals(Buffer.from('%PDF-')))throw new Error('Envie um arquivo PDF válido.');
  if(input.pdf.length>24*1024*1024)throw new Error('O PDF não pode ultrapassar 24 MB.');
  const destination={id:input.processFolderId};
  const duplicateQuery=`appProperties has { key='portalProcessId' and value='${escapeQuery(input.processId)}' } and appProperties has { key='artifactType' and value='${input.artifactType}' } and appProperties has { key='sha256' and value='${input.sha256}' } and trashed = false`;
  const existing=await findArchivedFiles(input.accessToken,duplicateQuery);
  if(existing.length>1)throw new Error('Foram encontrados arquivos duplicados para este TCC.');
  if(existing[0]){
    if(existing[0].sha256Checksum&&String(existing[0].sha256Checksum).toLowerCase()!==input.sha256.toLowerCase()||!await isWithinDriveFolder(input.accessToken,existing[0],input.processFolderId))throw new Error('O arquivo já arquivado não pertence à pasta deste processo ou difere do conteúdo registrado.');
    if(input.previousFileId&&input.previousFileId!==String(existing[0].id))await markDriveFileSuperseded(input.accessToken,input.previousFileId,String(existing[0].id));
    return existing[0];
  }
  const safeName=String(input.fileName||`${input.artifactType}.pdf`).replace(/[^a-zA-Z0-9À-ÿ._ -]/g,'_').slice(0,150);
  const fileName=safeName.toLowerCase().endsWith('.pdf')?safeName:`${safeName}.pdf`;
  const boundary=`portal_source_${Date.now().toString(36)}`;
  const metadata=Buffer.from(JSON.stringify({name:fileName,parents:[destination.id],mimeType:'application/pdf',appProperties:{portal:'portal-tcc',schema:'6',portalProcessId:input.processId,artifactType:input.artifactType,artifactVersion:String(Math.max(1,input.version)),lifecycle:'CURRENT',sha256:input.sha256}}),'utf8');
  const body=Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,'ascii'),metadata,
    Buffer.from(`\r\n--${boundary}\r\nContent-Type: application/pdf\r\n\r\n`,'ascii'),input.pdf,
    Buffer.from(`\r\n--${boundary}--`,'ascii')
  ]);
  const upload=await driveRequest(`${DRIVE_UPLOAD_API}/files?uploadType=multipart&fields=id,name,webViewLink&supportsAllDrives=true`,input.accessToken,{method:'POST',headers:{'Content-Type':`multipart/related; boundary=${boundary}`},body});
  const created=await upload.json();
  if(input.previousFileId&&input.previousFileId!==created.id)await markDriveFileSuperseded(input.accessToken,input.previousFileId,String(created.id));
  return created;
}

/** Bind publication to the original; anonymous access is granted only after completion. */
export async function preparePublicationSource(input:{accessToken:string;processFolderId:string;sourceFileId:string;processId:string;artifactType:'TRABALHO_COMPLETO'|'RESUMO_EXPANDIDO';sha256?:string;version?:number}){
  await assertPrivateContainer(input.accessToken,input.processFolderId);
  if(!/^[a-f0-9]{64}$/i.test(input.sha256||''))throw new Error('O arquivo autorizado precisa de um hash SHA-256 válido.');
  const source=await (await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(input.sourceFileId)}?fields=id,mimeType,trashed,appProperties,sha256Checksum&supportsAllDrives=true`,input.accessToken)).json();
  if(source.id!==input.sourceFileId||source.trashed||source.mimeType!=='application/pdf'||source.appProperties?.portal!=='portal-tcc'||source.appProperties?.portalProcessId!==input.processId||source.appProperties?.artifactType!==input.artifactType||String(source.sha256Checksum||'').toLowerCase()!==input.sha256!.toLowerCase())throw Error('O PDF difere do arquivo autorizado para publicação.');
  const kind=input.artifactType==='TRABALHO_COMPLETO'?'trabalho-completo':'resumo-expandido';
  return {id:input.sourceFileId,webViewLink:`/api/public/processes/${encodeURIComponent(input.processId)}/files/${kind}/download`,sha256:input.sha256!,version:input.version||1};
}

export async function withdrawDriveFilePublicAccess(accessToken:string,fileId:string):Promise<{removed:number}>{
  if(!fileId)return {removed:0};
  // Revoke the original/public reference and every derived repository copy.
  // This also finds copies made for installations whose public reference is the private source ID.
  const query=`trashed = false and appProperties has { key='portal' and value='portal-tcc' } and appProperties has { key='publicationSourceFileId' and value='${escapeQuery(fileId)}' }`;
  const ids=new Set([fileId]);let pageToken='';const seen=new Set<string>();
  do{
    const params=new URLSearchParams({q:query,fields:'files(id),nextPageToken',pageSize:'100',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})});
    const result=await (await driveRequest(`${DRIVE_API}/files?${params}`,accessToken)).json();
    if(!Array.isArray(result.files))throw Error('Inventário público não confirmado.');
    for(const file of result.files){if(!/^[\w-]{10,150}$/.test(String(file.id)))throw Error('Cópia pública inválida.');ids.add(file.id);}
    pageToken=result.nextPageToken||'';if(pageToken){if(seen.has(pageToken)||seen.size>=100)throw Error('Inventário público incompleto.');seen.add(pageToken);}
  }while(pageToken);
  let removed=0,pending=0;
  const absent=(error:unknown)=>[404,410].includes(Number((error as {status?:number})?.status));
  for(const targetId of ids){
    let permissions:any[];
    try{permissions=await listDriveFilePermissions(accessToken,targetId);}
    catch(error){if(!absent(error))pending++;continue;}
    for(const permission of permissions.filter((p:any)=>p.type==='anyone')){
      try{await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(targetId)}/permissions/${encodeURIComponent(permission.id)}?supportsAllDrives=true`,accessToken,{method:'DELETE'});removed++;}
      catch(error){if(!absent(error))pending++;}
    }
  }
  if(pending)throw Error('A retirada das cópias acessíveis foi executada, mas ainda há permissões pendentes no Drive. Repita a operação para concluir.');
  return {removed};
}

/** A failure for one source never prevents revoking the other authorized PDFs. */
export async function withdrawManyPublicDriveFiles(accessToken:string,fileIds:string[]):Promise<void>{
 const results=await Promise.allSettled([...new Set(fileIds.filter(Boolean))].map(id=>withdrawDriveFilePublicAccess(accessToken,id)));
 if(results.some(result=>result.status==='rejected'))throw Error('Há retiradas de acesso pendentes no Google Drive. Repita a operação para concluir.');
}

/** Exact PDF deletion; never recursively removes folders. A repeated deletion is safe. */
export async function deleteAuthorizationPdfs(accessToken:string,fileIds:string[]):Promise<void>{
  for(const id of new Set(fileIds)){
    if(!/^[a-zA-Z0-9_-]{10,150}$/.test(id))throw Error('Referência de termo inválida.');
    try{
      const file=await (await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,mimeType&supportsAllDrives=true`,accessToken)).json();
      if(file.id!==id||file.mimeType!=='application/pdf')throw Error('O termo anterior não é um PDF confirmado.');
      await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(id)}?supportsAllDrives=true`,accessToken,{method:'DELETE'});
    }catch(error){if(![404,410].includes(Number((error as {status?:number})?.status)))throw error;}
  }
}

export async function inspectPortalDriveArtifact(input:{accessToken:string;fileId:string;expectedSha256?:string;expectedVersion?:number;expectPublic:boolean;expectedSourceFileId?:string;publicReadOptional?:boolean}){
  if(!/^[a-zA-Z0-9_-]{10,}$/.test(input.fileId))return{ok:false,issues:['ID de arquivo inválido.']};
  const issues:string[]=[];
  try{
    const metadataResponse=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(input.fileId)}?fields=id,name,mimeType,trashed,appProperties&supportsAllDrives=true`,input.accessToken);
    const metadata=await metadataResponse.json();
    if(metadata.trashed)issues.push('Arquivo está na lixeira.');
    if(metadata.mimeType!=='application/pdf')issues.push('Arquivo não é PDF.');
    const properties=metadata.appProperties||{};
    if(input.expectedSha256&&properties.sha256&&properties.sha256!==input.expectedSha256)issues.push('Hash SHA-256 divergente.');
    if(input.expectedVersion&&properties.artifactVersion&&Number(properties.artifactVersion)!==Number(input.expectedVersion))issues.push('Versão divergente.');
    if(input.expectedSourceFileId&&properties.publicationSourceFileId!==input.expectedSourceFileId)issues.push('Cópia pública aponta para origem divergente.');
    const permissions=await listDriveFilePermissions(input.accessToken,input.fileId);
    const broad=permissions.filter(isUnsafePrivateContainerPermission);
    const hasPublicReader=permissions.some((permission:any)=>permission.type==='anyone'&&permission.role==='reader');
    if(input.expectPublic&&!input.publicReadOptional&&!hasPublicReader)issues.push('Cópia autorizada não possui leitura pública.');
    if(!input.expectPublic&&broad.length)issues.push('Arquivo privado possui compartilhamento amplo.');
    if(input.expectPublic&&broad.some((permission:any)=>permission.type!=='anyone'||permission.role!=='reader'))issues.push('Cópia pública possui permissão ampla além de anyone:reader.');
    return{ok:issues.length===0,issues,name:String(metadata.name||'')};
  }catch(error){return{ok:false,issues:[error instanceof Error?error.message:'Falha ao inspecionar arquivo no Drive.']};}
}

export async function trashReopenedAtaPdf(accessToken:string,fileId:string,processId:string,jobId:string):Promise<void>{
  const path=`${DRIVE_API}/files/${encodeURIComponent(fileId)}`;
  const file=await (await driveRequest(`${path}?supportsAllDrives=true&fields=id,mimeType,trashed,appProperties`,accessToken)).json();
  const properties=file.appProperties;
  if(file.id!==fileId||file.mimeType!=='application/pdf'||properties?.portal!=='portal-tcc'
    ||properties.portalProcessId!==processId||properties.portalSignatureJobId!==jobId
    ||properties.portalLifecycle!=='GERADO'||properties.artifactType!=='ATA')throw new Error('O Drive não confirmou o PDF gerado desta ata.');
  if(file.trashed)return;
  await driveRequest(`${path}?supportsAllDrives=true`,accessToken,{
    method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({trashed:true}),
  });
}

export async function downloadDrivePdf(accessToken:string,fileId:string,expected?:{processId?:string;artifactType?:string;signatureJobId?:string;formType?:string;formVersion?:number;allowPublicRead?:boolean;expectedSha256?:string},legacyAcademicSha256?:string):Promise<{pdf:Buffer;fileName:string}>{
  if(!/^[a-zA-Z0-9_-]{10,}$/.test(fileId))throw new Error('Identificador de arquivo inválido.');
  const legacyPublic=!expected&&/^[a-f0-9]{64}$/i.test(legacyAcademicSha256||'');
  const publicAcademic=legacyPublic||expected?.allowPublicRead===true&&Boolean(expected.processId)&&['TRABALHO_COMPLETO','RESUMO_EXPANDIDO'].includes(expected.artifactType||'')&&/^[a-f0-9]{64}$/i.test(expected.expectedSha256||'');
  const publicAdministrative=Boolean(expected?.processId)&&(expected?.allowPublicRead===true&&['CONVITE','ATA','TERMO','DECLARACAO'].includes(expected.artifactType||'')||expected?.formType==='CONFIRMACAO_LOCAL'&&expected.formVersion!==undefined);
  if(publicAcademic||publicAdministrative){
    const acl=await listDriveFilePermissions(accessToken,fileId);
    if(acl.some(p=>isUnsafePrivateContainerPermission(p)&&!(p.type==='anyone'&&p.role==='reader')))throw Error('Compartilhamento amplo não permitido no PDF.');
  }else await assertPrivateContainer(accessToken,fileId);
  const metadataResponse=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,trashed,appProperties,parents&supportsAllDrives=true`,accessToken);
  const metadata=await metadataResponse.json();
  if(metadata.trashed||metadata.mimeType!=='application/pdf')throw new Error('O arquivo solicitado não é um PDF disponível.');
  if(expected){
    const properties=metadata.appProperties||{};
    if(properties.portal!=='portal-tcc')throw new Error('O arquivo não pertence ao Portal de TCC.');
    if(expected.processId&&properties.portalProcessId!==expected.processId)throw new Error('O arquivo não pertence a este processo de TCC.');
    if(expected.artifactType&&properties.artifactType!==expected.artifactType)throw new Error('O tipo do arquivo não corresponde ao documento solicitado.');
    if(expected.signatureJobId&&properties.portalSignatureJobId!==expected.signatureJobId)throw new Error('O arquivo não pertence a esta solicitação de assinatura.');
    if(expected.formType&&(properties.formType!==expected.formType||Number(properties.formVersion)!==expected.formVersion))throw new Error('A versão do formulário não corresponde ao comprovante solicitado.');
  }
  const contentResponse=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,accessToken);
  let pdf:Buffer;
  try{pdf=await readBoundedResponse(contentResponse,50*1024*1024);}
  catch(error){if(error instanceof ResponseSizeError)throw new Error('O PDF armazenado ultrapassa o limite seguro de 50 MB ou possui tamanho inválido.');throw error;}
  const authorizedSha=legacyPublic?legacyAcademicSha256:expected?.expectedSha256;
  if(authorizedSha&&createHash('sha256').update(pdf).digest('hex')!==authorizedSha.toLowerCase())throw Error('O PDF difere do arquivo autorizado para publicação.');
  if(!pdf.subarray(0,5).equals(Buffer.from('%PDF-')))throw new Error('O arquivo armazenado não é um PDF válido.');
  const storedSha256=String(metadata.appProperties?.sha256||'').toLowerCase();
  if(storedSha256&&createHash('sha256').update(pdf).digest('hex')!==storedSha256)throw new Error('O conteúdo do PDF no Drive diverge do hash registrado pelo portal.');
  return{pdf,fileName:String(metadata.name||'documento.pdf').replace(/[\r\n"]/g,'_')};
}

/** Resolve browser links without downloading PDF bytes or changing Drive permissions. */
/** Metadata-only inventory of replaced academic originals for reader revocation. */
export async function listSupersededProcessAcademicFiles(accessToken:string,processId:string):Promise<Array<{fileId:string;artifactType:string;expectedSha256:string}>>{
  const q=`trashed = false and mimeType = 'application/pdf' and appProperties has { key='portal' and value='portal-tcc' } and appProperties has { key='portalProcessId' and value='${escapeQuery(processId)}' } and appProperties has { key='lifecycle' and value='SUPERSEDED' } and (appProperties has { key='artifactType' and value='TRABALHO_COMPLETO' } or appProperties has { key='artifactType' and value='RESUMO_EXPANDIDO' })`;
  const files:Array<{fileId:string;artifactType:string;expectedSha256:string}>=[],seen=new Set<string>(),ids=new Set<string>();let pageToken='';
  do{
    const params=new URLSearchParams({q,fields:'files(id,mimeType,trashed,appProperties,sha256Checksum),nextPageToken',pageSize:'100',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})});
    const result=await(await driveRequest(`${DRIVE_API}/files?${params}`,accessToken)).json();
    if(!Array.isArray(result.files))throw Error('O Drive não confirmou as versões anteriores do repositório.');
    for(const file of result.files){
      const props=file.appProperties||{},sha=String(props.sha256||'').toLowerCase();
      if(!/^[a-zA-Z0-9_-]{10,150}$/.test(file.id||'')||ids.has(file.id)||file.trashed||file.mimeType!=='application/pdf'||props.portal!=='portal-tcc'||props.portalProcessId!==processId||props.lifecycle!=='SUPERSEDED'||!['TRABALHO_COMPLETO','RESUMO_EXPANDIDO'].includes(props.artifactType)||!/^[a-f0-9]{64}$/.test(sha)||(file.sha256Checksum&&String(file.sha256Checksum).toLowerCase()!==sha))throw Error('Uma versão anterior não corresponde ao acervo do processo.');
      ids.add(file.id);files.push({fileId:file.id,artifactType:props.artifactType,expectedSha256:sha});
    }
    pageToken=result.nextPageToken||'';
    if(pageToken){if(seen.has(pageToken)||seen.size>=5)throw Error('A lista de versões anteriores excedeu o lote permitido.');seen.add(pageToken);}
  }while(pageToken);
  return files;
}

export async function resolvePrivateDriveBrowserLinks(input:{accessToken:string;fileId:string;email:string;processId:string;artifactType:string;signatureJobId?:string;expectedSha256?:string;allowPublicRead?:boolean;readerEmails?:string[];formVersion?:number;reconcileReaders?:boolean}):Promise<{view:string;download:string}|null>{
  if(!/^[a-zA-Z0-9_-]{10,}$/.test(input.fileId))return null;
  const permissions=await listDriveFilePermissions(input.accessToken,input.fileId);
  const publicAcademic=input.allowPublicRead===true&&['TRABALHO_COMPLETO','RESUMO_EXPANDIDO'].includes(input.artifactType)&&/^[a-f0-9]{64}$/i.test(input.expectedSha256||'');
  const publicAdministrative=input.allowPublicRead===true&&['CONVITE','ATA','TERMO','DECLARACAO','CONFIRMACAO_LOCAL'].includes(input.artifactType);
  if(permissions.some(p=>isUnsafePrivateContainerPermission(p)&&!((publicAcademic||publicAdministrative)&&p.type==='anyone'&&p.role==='reader')))throw new Error('Arquivo privado possui compartilhamento amplo no Google Drive.');
  // Portal membership alone does not grant access to the Google account.
  const hasAccess=()=>permissions.some(p=>p.type==='user'&&p.view!=='metadata'&&String(p.emailAddress||'').trim().toLowerCase()===input.email.trim().toLowerCase()&&['owner','organizer','fileOrganizer','writer','commenter','reader'].includes(p.role));
  const mayEnroll=input.readerEmails?.some(email=>email.toLowerCase()===input.email.toLowerCase());
  if(!((publicAcademic||publicAdministrative)&&permissions.some(p=>p.type==='anyone'&&p.role==='reader'))&&!hasAccess()&&!mayEnroll&&!input.reconcileReaders)return null;
  const response=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(input.fileId)}?fields=id,mimeType,trashed,appProperties,sha256Checksum,webViewLink,webContentLink&supportsAllDrives=true`,input.accessToken);
  const file=await response.json(),properties=file.appProperties||{};
  const typeMatches=input.formVersion!==undefined?properties.formType===input.artifactType&&properties.formVersion===String(input.formVersion):properties.artifactType===input.artifactType;
  if(file.id!==input.fileId||file.trashed||file.mimeType!=='application/pdf'||properties.portal!=='portal-tcc'||properties.portalProcessId!==input.processId||!typeMatches||(input.signatureJobId&&properties.portalSignatureJobId!==input.signatureJobId))throw new Error('O arquivo do Drive não corresponde ao documento solicitado.');
  if(publicAcademic&&String(file.sha256Checksum||'').toLowerCase()!==input.expectedSha256!.toLowerCase())return null;
  if(input.expectedSha256&&String(properties.sha256||'').toLowerCase()!==input.expectedSha256.toLowerCase())return null;
  if(input.expectedSha256&&file.sha256Checksum&&String(file.sha256Checksum).toLowerCase()!==input.expectedSha256.toLowerCase())return null;
  if(mayEnroll||input.reconcileReaders)await grantMissingDriveReaders(input.accessToken,input.fileId,input.readerEmails||[],permissions,properties);
  const safe=(value:unknown)=>{try{const url=new URL(String(value));return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&['drive.google.com','docs.google.com','drive.usercontent.google.com'].includes(url.hostname)&&!['access_token','token','key'].some(key=>url.searchParams.has(key))?url.href:'';}catch{return '';}};
  const view=safe(file.webViewLink),download=safe(file.webContentLink);
  return view&&download?{view,download}:null;
}

/** Read-only links for an already authorized original; absence never grants Drive access. */
export async function resolveOriginalDriveBrowserLinks(input:{accessToken:string;fileId:string;expectedSha256:string;expectedFolderId?:string;email?:string;publicRead:boolean;allowPublicRead?:boolean;processId?:string;artifactType?:string;signatureJobId?:string;formVersion?:number;requiredPublicDocumentSha256?:string;validatePublicContent?:()=>Promise<void>}):Promise<{view:string;download:string}|null>{
  if(!/^[a-zA-Z0-9_-]{10,}$/.test(input.fileId)||!/^[a-f0-9]{64}$/i.test(input.expectedSha256)||!input.processId&&!input.expectedFolderId)return null;
  const permissions=await listDriveFilePermissions(input.accessToken,input.fileId);
  if(permissions.some(p=>isUnsafePrivateContainerPermission(p)&&!((input.publicRead||input.allowPublicRead)&&p.type==='anyone'&&p.role==='reader')))return null;
  const publicReader=permissions.some(p=>p.type==='anyone'&&p.role==='reader');
  const nominal=permissions.some(p=>p.type==='user'&&p.view!=='metadata'&&input.email&&String(p.emailAddress||'').trim().toLowerCase()===input.email.trim().toLowerCase()&&['owner','organizer','fileorganizer','writer','commenter','reader'].includes(String(p.role).toLowerCase()));
  if(input.publicRead?!publicReader:!nominal&&!(input.allowPublicRead&&publicReader))return null;
  const read=async()=>(await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(input.fileId)}?fields=id,mimeType,trashed,parents,appProperties,sha256Checksum,webViewLink,webContentLink&supportsAllDrives=true`,input.accessToken)).json();
  let file=await read();const sha=input.expectedSha256.toLowerCase();
  const valid=(candidate:any)=>{
    const properties=candidate.appProperties||{};
    return candidate.id===input.fileId&&!candidate.trashed&&candidate.mimeType==='application/pdf'&&String(candidate.sha256Checksum||'').toLowerCase()===sha
      &&(!input.processId||properties.portal==='portal-tcc'&&properties.portalProcessId===input.processId)
      &&(!input.artifactType||(input.formVersion===undefined?properties.artifactType===input.artifactType:properties.formType===input.artifactType&&properties.formVersion===String(input.formVersion)))
      &&(!input.signatureJobId||properties.portalSignatureJobId===input.signatureJobId)
      &&(!properties.sha256||String(properties.sha256).toLowerCase()===sha);
  };
  if(!valid(file))return null;
  const properties=file.appProperties||{};
  if(input.requiredPublicDocumentSha256&&(input.requiredPublicDocumentSha256.toLowerCase()!==sha||properties.portalPublicDocumentSha256!==sha))return null;
  if(input.expectedFolderId){
    if(!await isWithinDriveFolder(input.accessToken,file,input.expectedFolderId))return null;
    await assertPrivateContainer(input.accessToken,input.expectedFolderId);
  }
  if(input.publicRead&&input.validatePublicContent&&properties.portalPublicDocumentSha256!==sha){
    await input.validatePublicContent();
    file=await read();
    if(!valid(file)||input.expectedFolderId&&!await isWithinDriveFolder(input.accessToken,file,input.expectedFolderId))return null;
    const reviewedPermissions=await listDriveFilePermissions(input.accessToken,input.fileId);
    if(!reviewedPermissions.some(p=>p.type==='anyone'&&p.role==='reader')||reviewedPermissions.some(p=>isUnsafePrivateContainerPermission(p)&&!(p.type==='anyone'&&p.role==='reader')))return null;
  }
  const safe=(value:unknown)=>{try{const url=new URL(String(value));return url.protocol==='https:'&&!url.username&&!url.password&&!url.port&&['drive.google.com','docs.google.com','drive.usercontent.google.com'].includes(url.hostname)&&!['access_token','token','key'].some(key=>url.searchParams.has(key))?url.href:'';}catch{return '';}};
  const view=safe(file.webViewLink),download=safe(file.webContentLink);
  return view&&download?{view,download}:null;
}

export async function renamePortalProcessFolder(input:{accessToken:string;fileId:string;previousProtocol:string;protocol:string;rootFolderId:string;processId?:string;studentNames?:readonly string[]}){
 await assertPrivateContainer(input.accessToken,input.fileId);
 const response=await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(input.fileId)}?fields=id,name,mimeType,trashed,parents,appProperties&supportsAllDrives=true`,input.accessToken);
 const folder=await response.json();
 if(folder.id!==input.fileId)throw new Error('A pasta do processo mudou no Drive. Confira a sincronização antes de alterar o protocolo.');
 await verifyProcessFolderBinding({...input,protocol:input.previousProtocol},folder);
 await driveRequest(`${DRIVE_API}/files/${encodeURIComponent(input.fileId)}?fields=id,name&supportsAllDrives=true`,input.accessToken,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:buildDriveProcessFolderName({protocol:input.protocol,studentNames:input.studentNames||[]}),appProperties:{...folder.appProperties,...(input.processId?{portalProcessId:input.processId}:{}),protocol:input.protocol}})});
}

/** Delete only the selected process tree, after checking its ancestry and protecting shared/model resources. */
export async function deleteProcessDriveArtifacts(input:{accessToken:string;processId:string;protocol:string;protocolAliases?:string[];folderId?:string;rootFolderId:string;fileIds:string[];protectedIds:string[];jobIds?:string[]}):Promise<void>{
 if(!input.processId.trim())throw Error('O vínculo do TCC é necessário para a limpeza do Drive.');
 const protectedIds=new Set([input.rootFolderId,...input.protectedIds].filter(Boolean)),done=new Set<string>(),active=new Set<string>();
 const jobIds=new Set((input.jobIds||[]).filter(Boolean));
 const get=async(id:string)=>{
  if(!id)return null;
  if(!/^[a-zA-Z0-9_-]+$/.test(id))throw Error('Identificador de arquivo do Drive inválido.');
  const response=await fetch(`${DRIVE_API}/files/${encodeURIComponent(id)}?fields=id,name,mimeType,parents,appProperties&supportsAllDrives=true`,{headers:{Authorization:`Bearer ${input.accessToken}`},signal:AbortSignal.timeout(15000)});
  if(response.status===404||response.status===410)return null;
  if(!response.ok)throw Error(`Drive: não foi possível conferir o arquivo (${response.status}).`);
  return response.json();
 };
 const listIds=async(query:string):Promise<string[]>=>{
  const ids=new Set<string>(),seen=new Set<string>();let pageToken='';
  do{
   const params=new URLSearchParams({q:query,fields:'files(id),nextPageToken',pageSize:'1000',supportsAllDrives:'true',includeItemsFromAllDrives:'true',...(pageToken?{pageToken}:{})});
   const response=await driveRequest(`${DRIVE_API}/files?${params}`,input.accessToken),result=await response.json();
   if(result.files!==undefined&&!Array.isArray(result.files))throw Error('Drive: inventário de exclusão inválido.');
   for(const file of result.files||[]){if(typeof file.id!=='string'||!/^[a-zA-Z0-9_-]+$/.test(file.id))throw Error('Drive: identificador inválido no inventário.');ids.add(file.id);}
   if(result.nextPageToken!==undefined&&typeof result.nextPageToken!=='string')throw Error('Drive: paginação de exclusão inválida.');
   pageToken=result.nextPageToken||'';
   if(pageToken){if(seen.has(pageToken)||seen.size>=100)throw Error('Drive: não foi possível concluir o inventário de exclusão.');seen.add(pageToken);}
  }while(pageToken);
  return [...ids];
 };
 const folderMime='application/vnd.google-apps.folder';
 const officialYear=/^[A-Z0-9_-]{1,16}-([1-9]\d{3})-\d+$/.exec(input.protocol)?.[1];
 const verifyProcessFolder=async(id:string):Promise<string>=>{
  if(protectedIds.has(id))throw Error('A pasta configurada é compartilhada com outro recurso e foi preservada.');
  const folder=await get(id);if(!folder)return '';
  // An identity migration may retain the original folder name. Historical names
  // authorize only the exact folder already pinned in the deletion manifest.
  const matches=(name:string)=>folder.name===name||String(folder.name||'').startsWith(`${name} - `);
  const expectedName=matches(input.protocol)?input.protocol
    :id===input.folderId&&input.protocolAliases?.find(matches);
  const folderYear=/^[A-Z0-9_-]{1,16}-([1-9]\d{3})-\d+$/.exec(expectedName||'')?.[1];
  const parent=await get(folder.parents?.[0]||'');
  const annual=parent?.mimeType===folderMime&&/^\d{4}$/.test(String(parent.name||''));
  const processRoot=annual?await get(parent.parents?.[0]||''):parent;
  if(folder.mimeType!==folderMime||!expectedName||processRoot?.mimeType!==folderMime||!DRIVE_ACADEMIC_FOLDER_ALIASES.processes.includes(processRoot.name)||!processRoot.parents?.includes(input.rootFolderId)||(annual&&folderYear&&parent.name!==folderYear))throw Error('A pasta não pertence à árvore deste TCC.');
  protectedIds.add(String(parent.id));protectedIds.add(String(processRoot.id));
  return id;
 };
 let verifiedFolder=input.folderId?await verifyProcessFolder(input.folderId):'';
 if(!verifiedFolder&&input.rootFolderId){
  const childFolders=(parentId:string,name:string)=>listIds(`'${escapeQuery(parentId)}' in parents and name = '${escapeQuery(name)}' and mimeType = '${folderMime}' and trashed = false`);
  const processRoots=[...new Set((await Promise.all(DRIVE_ACADEMIC_FOLDER_ALIASES.processes.map(name=>childFolders(input.rootFolderId,name)))).flat())];
  if(processRoots.length>1)throw Error('Drive: há pastas de processos duplicadas; a exclusão foi interrompida.');
  if(processRoots[0]){
   const processRoot=await get(processRoots[0]);
   if(!processRoot||processRoot.mimeType!==folderMime||!DRIVE_ACADEMIC_FOLDER_ALIASES.processes.includes(processRoot.name)||!processRoot.parents?.includes(input.rootFolderId))throw Error('A pasta não pertence à árvore deste TCC.');
   protectedIds.add(processRoots[0]);
   const matches=new Set(await childFolders(processRoots[0],input.protocol));
   if(officialYear){
    const years=await childFolders(processRoots[0],officialYear);
    if(years.length>1)throw Error('Drive: há pastas anuais duplicadas; a exclusão foi interrompida.');
    if(years[0]){
     const year=await get(years[0]);
     if(!year||year.mimeType!==folderMime||year.name!==officialYear||!year.parents?.includes(processRoots[0]))throw Error('A pasta anual não pertence à árvore deste TCC.');
     protectedIds.add(years[0]);
     for(const id of await childFolders(years[0],input.protocol))matches.add(id);
    }
   }
   if(matches.size>1)throw Error('Drive: há mais de uma pasta com o protocolo deste TCC; a exclusão foi interrompida.');
   if(matches.size)verifiedFolder=await verifyProcessFolder([...matches][0]);
  }
 }
 const candidates=new Set(input.fileIds.filter(id=>!id.startsWith('local_')));
 const processQuery=`appProperties has { key='portalProcessId' and value='${escapeQuery(input.processId)}' }`;
 const allJobs=[...jobIds];
 for(let offset=0;offset<Math.max(1,allJobs.length);offset+=20){
  const terms=[...(offset===0?[processQuery]:[]),...allJobs.slice(offset,offset+20).map(id=>`appProperties has { key='portalSignatureJobId' and value='${escapeQuery(id)}' }`)];
  for(const id of await listIds(terms.map(term=>`(${term})`).join(' or ')))candidates.add(id);
 }
 const remove=async(id:string,parentId?:string):Promise<void>=>{
  if(done.has(id))return;
  if(protectedIds.has(id))throw Error('Um arquivo compartilhado com outro TCC ou modelo foi preservado.');
  if(active.has(id))throw Error('Drive: foi encontrado um ciclo na árvore de arquivos.');
  const file=await get(id);if(!file){done.add(id);return;}
  const properties=file.appProperties||{};
  if(properties.portalProcessId&&properties.portalProcessId!==input.processId)throw Error('Arquivo de outro processo foi preservado.');
  if(['active-model','historical-model'].includes(String(properties.lifecycle||'')))throw Error('Um modelo documental foi preservado.');
  const processMatches=properties.portalProcessId===input.processId;
  if(properties.portalSignatureJobId&&!jobIds.has(properties.portalSignatureJobId)&&!processMatches)throw Error('Arquivo de outra solicitação de assinatura foi preservado.');
  const jobMatches=properties.portal==='portal-tcc'&&jobIds.has(properties.portalSignatureJobId);
  const parentMatches=Boolean(parentId&&Array.isArray(file.parents)&&file.parents.includes(parentId));
  if(id!==verifiedFolder&&!processMatches&&!jobMatches&&!parentMatches)throw Error('Não foi possível comprovar o vínculo de um arquivo ao TCC.');
  if(file.mimeType===folderMime&&id!==verifiedFolder&&!parentMatches)await verifyProcessFolder(id);
  active.add(id);
  try{
   if(file.mimeType==='application/vnd.google-apps.folder')for(const childId of await listIds(`'${escapeQuery(id)}' in parents`))await remove(childId,id);
   const deleted=await fetch(`${DRIVE_API}/files/${encodeURIComponent(id)}?supportsAllDrives=true`,{method:'DELETE',headers:{Authorization:`Bearer ${input.accessToken}`},signal:AbortSignal.timeout(15000)});
   if(!deleted.ok&&deleted.status!==404&&deleted.status!==410)throw Error(`Drive: exclusão não confirmada (${deleted.status}).`);
   done.add(id);
  }finally{active.delete(id);}
 };
 if(verifiedFolder)await remove(verifiedFolder);
 for(const id of candidates)await remove(id);
}
