import {fullWorkBlocked} from '../src/utils/publicationDate';
import {withoutBlockedWork} from '../src/utils/documentSignatureState';
import test from 'node:test';import assert from 'node:assert/strict';import {readFile} from 'node:fs/promises';import {createHash} from 'node:crypto';import {runInNewContext} from 'node:vm';import ts from 'typescript';import JSZip from 'jszip';
import {downloadDrivePdf} from './integrations/googleDriveArchive';
test('institutional dossier retains a published original PDF while private document checks remain in the reader',async t=>{
 const pdf=Buffer.from('%PDF-1.7\nOriginal in institutional dossier'),sha=createHash('sha256').update(pdf).digest('hex');
 t.mock.method(globalThis,'fetch',async(input:any)=>{const u=new URL(String(input));if(u.pathname.endsWith('/permissions'))return Response.json({permissions:[{type:'anyone',role:'reader'}]});if(u.searchParams.get('alt')==='media')return new Response(pdf);return Response.json({name:'work.pdf',mimeType:'application/pdf',appProperties:{portal:'portal-tcc',portalProcessId:'process-1',artifactType:'TRABALHO_COMPLETO',sha256:sha}});});
 const source=await readFile('server.ts','utf8'),start=source.indexOf('async function createInstitutionalDossier('),end=source.indexOf('\nconst emailDeliveryJournal=',start);
 const context:any={fullWorkBlocked,withoutBlockedWork,JSZip,Buffer,Date,createHash,auditLogsStore:[],formArchiveJobsStore:[],signatureJobsStore:[],getGoogleWorkspaceAccessToken:async()=>'fixture',downloadDrivePdf,publicFileAuthorized:()=>true,currentSettings:{},resolveInstallationProfile:()=>({installationId:'fixture',institutionName:'Fixture',courseName:'Fixture'})};
 runInNewContext(ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
 const result=await context.createInstitutionalDossier({id:'process-1',protocolo:'TCC-TEST',defesa:{},acervo:{trabalhoCompletoFileId:'original_pdf_123',trabalhoCompletoSha256:sha}},'master@example.invalid');
 const zip=await JSZip.loadAsync(result.zip);assert.deepEqual(await zip.file('01_TRABALHO_COMPLETO/trabalho-completo.pdf')!.async('nodebuffer'),pdf);assert.equal(result.missing.length,0);
 context.auditLogsStore.push({processId:'process-1',entityId:'original_pdf_123',before:{link:'https://drive.google.com/file/d/original_pdf_123/view'}});
 const protectedResult=await context.createInstitutionalDossier({id:'process-1',protocolo:'TCC-TEST',defesa:{},acervo:{
   publicationNotBefore:'2099-01-01',trabalhoCompletoFileId:'original_pdf_123',trabalhoCompletoSha256:sha,
   trabalhoCompletoFileUrl:'https://drive.google.com/file/d/original_pdf_123/view'}},'master@example.invalid');
 const protectedZip=await JSZip.loadAsync(protectedResult.zip);
 assert.equal(protectedZip.file('01_TRABALHO_COMPLETO/trabalho-completo.pdf'),null);
 assert.doesNotMatch(await protectedZip.file('00_MANIFESTO/processo.json')!.async('string'),/original_pdf_123/);
 assert.doesNotMatch(await protectedZip.file('00_MANIFESTO/auditoria.jsonl')!.async('string'),/original_pdf_123/);
 assert.equal(context.auditLogsStore[0].entityId,'original_pdf_123');
 assert.match(protectedResult.missing.join(' '),/embargo/);
});

test('dossier includes public issued originals with their bindings and refuses a public private-form or altered signed file',async t=>{
 const pdf=Buffer.from('%PDF-1.7\nIssued original dossier fixture'),sha=createHash('sha256').update(pdf).digest('hex');
 const entries:Record<string,any>={invitation_pdf_123:{artifactType:'CONVITE'},signed_ata_pdf_123:{artifactType:'ATA',portalSignatureJobId:'ata-job'},proof_pdf_123456:{formType:'CONFIRMACAO_LOCAL',formVersion:'2'},private_form_1234:{formType:'CADASTRO_INICIAL',formVersion:'1'},altered_term_1234:{artifactType:'TERMO',portalSignatureJobId:'term-job'}};
 t.mock.method(globalThis,'fetch',async(input:any)=>{const u=new URL(String(input));if(u.pathname.endsWith('/permissions'))return Response.json({permissions:[{type:'anyone',role:'reader'}]});const id=u.pathname.split('/').at(-1)!;if(u.searchParams.get('alt')==='media')return new Response(pdf);return Response.json({id,name:'original.pdf',mimeType:'application/pdf',appProperties:{portal:'portal-tcc',portalProcessId:'process-1',sha256:sha,...entries[id]}});});
 const source=await readFile('server.ts','utf8'),start=source.indexOf('async function createInstitutionalDossier('),end=source.indexOf('\nconst emailDeliveryJournal=',start);
 const context:any={fullWorkBlocked,withoutBlockedWork,JSZip,Buffer,Date,createHash,auditLogsStore:[],formArchiveJobsStore:[{processId:'process-1',status:'ARCHIVED',driveFileId:'proof_pdf_123456',formType:'CONFIRMACAO_LOCAL',version:2,sha256:sha,fileName:'proof.pdf'},{processId:'process-1',status:'ARCHIVED',driveFileId:'private_form_1234',formType:'CADASTRO_INICIAL',version:1,sha256:sha,fileName:'private.pdf'}],signatureJobsStore:[{id:'ata-job',processId:'process-1',status:'ARCHIVED',documentType:'ATA',documentVersion:1,driveSignedFileId:'signed_ata_pdf_123',signedSha256:sha},{id:'term-job',processId:'process-1',status:'ARCHIVED',documentType:'TERMO',documentVersion:1,driveSignedFileId:'altered_term_1234',signedSha256:'0'.repeat(64)}],buildPortalDriveFileName:({documentType}:any)=>documentType+'.pdf',getGoogleWorkspaceAccessToken:async()=>'fixture',downloadDrivePdf,publicFileAuthorized:()=>false,currentSettings:{},resolveInstallationProfile:()=>({installationId:'fixture',institutionName:'Fixture',courseName:'Fixture'})};
 runInNewContext(ts.transpileModule(source.slice(start,end),{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText,context);
 const result=await context.createInstitutionalDossier({id:'process-1',protocolo:'TCC-TEST',aluno1:{nome:'Fixture'},defesa:{invitationDriveFileId:'invitation_pdf_123',locationProof:{fileName:'receipt.pdf',driveFileId:'proof_pdf_123456'}}},'master@example.invalid',['CONVITE','ATA','TERMO','LOCATION_PROOF','FORM_CONFIRMACAO_LOCAL','FORM_CADASTRO_INICIAL']);
 const zip=await JSZip.loadAsync(result.zip);for(const file of ['03_CARTA_CONVITE/carta-convite.pdf','DOCUMENTOS_ASSINADOS/ATA/ATA.pdf','09_COMPROVANTE_RESERVA/receipt.pdf','00_FORMULARIOS/CONFIRMACAO_LOCAL/proof.pdf'])assert.deepEqual(await zip.file(file)!.async('nodebuffer'),pdf);
 assert.equal(zip.file('00_FORMULARIOS/CADASTRO_INICIAL/private.pdf'),null);assert.equal(zip.file('DOCUMENTOS_ASSINADOS/TERMO/TERMO.pdf'),null);assert.ok(result.missing.some((message:string)=>message.startsWith('SIGNED_TERMO:')));assert.ok(result.missing.some((message:string)=>message.startsWith('FORM_CADASTRO_INICIAL:')));
});
