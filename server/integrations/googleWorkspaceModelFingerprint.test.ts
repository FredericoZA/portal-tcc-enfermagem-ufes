import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import JSZip from 'jszip';
import { verifyMasterDocumentModelFingerprint,readDriveModelFingerprint } from './googleWorkspace';

test('modelo ativo exige conteúdo publicado e tolera mudança apenas nos metadados', async () => {
  const originalFetch=globalThis.fetch;
  const zip=new JSZip();
  zip.file('[Content_Types].xml','<Types/>');
  zip.folder('word')!.file('document.xml','<w:document><w:p>Modelo controlado</w:p></w:document>');
  const bytes=await zip.generateAsync({type:'nodebuffer'});
  const canonical=createHash('sha256');
  canonical.update('[Content_Types].xml\0<Types/>\0word/document.xml\0<w:document><w:p>Modelo controlado</w:p></w:document>\0');
  globalThis.fetch=async(input) => {
    const url=String(input);
    if(url.includes('fields='))return new Response(JSON.stringify({id:'modelo123456',mimeType:'application/vnd.google-apps.document',modifiedTime:'2026-09-06T12:00:00.000Z',version:'7',headRevisionId:'rev-7'}),{status:200,headers:{'content-type':'application/json'}});
    if(url.includes('/export?'))return new Response(bytes,{status:200});
    return new Response('não esperado',{status:404});
  };
  try{
    const contentSha256=canonical.digest('hex');
    const source=await readDriveModelFingerprint('token-de-teste','modelo123456');
    assert.equal(source.contentSha256,contentSha256);assert.equal(source.driveRevisionId,'rev-7');
    await assert.doesNotReject(()=>verifyMasterDocumentModelFingerprint({accessToken:'token-de-teste',fileId:'modelo123456',...source}));
    await assert.doesNotReject(() => verifyMasterDocumentModelFingerprint({accessToken:'token-de-teste',fileId:'modelo123456',contentSha256,driveRevisionId:'rev-7',driveModifiedTime:'2026-09-06T12:00:00.000Z'}));
    await assert.rejects(() => verifyMasterDocumentModelFingerprint({accessToken:'token-de-teste',fileId:'modelo123456',contentSha256:'b'.repeat(64),driveRevisionId:'rev-7'}),{name:'DocumentModelError',code:'DOCUMENT_MODEL_CONTENT_CHANGED'});
    await assert.doesNotReject(() => verifyMasterDocumentModelFingerprint({accessToken:'token-de-teste',fileId:'modelo123456',contentSha256,driveRevisionId:'rev-anterior',driveModifiedTime:'2026-01-01T00:00:00.000Z'}));
    await assert.rejects(() => verifyMasterDocumentModelFingerprint({accessToken:'token-de-teste',fileId:'modelo123456',contentSha256:'b'.repeat(64),driveRevisionId:'rev-7',driveModifiedTime:'2026-09-06T12:00:00.000Z'}),{name:'DocumentModelError',code:'DOCUMENT_MODEL_CONTENT_CHANGED'});
  }finally{globalThis.fetch=originalFetch;}
});

test('termo nativo usa a versão e o conteúdo do Docs revisados, sem depender de exportação',async()=>{
 const original=globalThis.fetch;
 const fileId='modelo123456',token='teste';
 let version='18',text='Autorizo',bold=true,uri='temporario',documentId=fileId;
 globalThis.fetch=async input=>{
  const url=String(input);
  if(url.includes('fields='))return Response.json({id:fileId,mimeType:'application/vnd.google-apps.document',version});
  assert.equal(url,'https://docs.googleapis.com/v1/documents/modelo123456?includeTabsContent=true');
  const body={content:[{text,bold}]};
  const imageProperties={contentUri:uri};
  return Response.json({documentId,revisionId:uri,tabs:[{documentTab:uri==='novo'?{imageProperties,body}:{body,imageProperties}}]});
 };
 try{
  const source=await readDriveModelFingerprint(token,fileId,'TERMO');
  const check=()=>verifyMasterDocumentModelFingerprint({accessToken:token,fileId,...source});
  const changed={code:'DOCUMENT_MODEL_CONTENT_CHANGED'};
  uri='novo';assert.deepEqual(await check(),source);
  text='Não autorizo';await assert.rejects(check,changed);
  text='Autorizo';bold=false;await assert.rejects(check,changed);
  bold=true;version='19';await assert.rejects(check,changed);
  version='18';documentId='outro';await assert.rejects(check,changed);
 }finally{globalThis.fetch=original;}
});
