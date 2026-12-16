import test from 'node:test';
import assert from 'node:assert/strict';
import {administrativeDownloadOptions,documentCountLabel,administrativeDocumentAvailability,publicationDeclined,finalDeliveryMessage} from '../src/utils/finalDeliveryPresentation';
import {publicProcessDetail} from '../src/utils/publicProcessDetail';
import {withDeclarationAfterTerm} from '../src/utils/declarationWorkflow';
import {ataClosingTime} from '../src/utils/ataClosingTime';
import {withProcessEmailButton} from './workflow/processEmailButton';
import type {IntegrationStudioSettings} from '../src/types/integrationStudio';

test('termo distingue recusa de publicação de entrega ainda pendente e publicação retirada',()=>{
 assert.equal(publicationDeclined({acervo:undefined}),false);
 const acervo={submittedAt:'2026-10-22T12:00:00Z',publishFullWork:false,publishExpandedAbstract:false} as any;
 assert.equal(publicationDeclined({acervo}),true);
 assert.equal(publicationDeclined({acervo:{...acervo,publishExpandedAbstract:true}}),false);
 assert.equal(publicationDeclined({acervo:{...acervo,publicationWithdrawnAt:'2026-10-23'}}),false);
});
test('documento administrativo assinado listado pela API pública não depende da publicação dos PDFs acadêmicos',()=>{
 const data={id:'TCC-2026-0042',protocolo:'TCC-2026-0042',aluno1:{nome:'Autora de exemplo'},orientador:{nome:'Docente de exemplo'},banca:[],acervo:{submittedAt:'2026-11-04T12:00:00Z',publishFullWork:false,publishExpandedAbstract:false},documents:[{id:'term-public',type:'TERMO',status:'ASSINADO',version:1,url:'/api/public/processes/TCC-2026-0042/documents/term-public/download'}]};
 const {process,documents}=publicProcessDetail(data),term=documents.find(document=>document.type==='TERMO')!;
 assert.equal(publicationDeclined(process),true,'a projeção dos arquivos acadêmicos não representa a emissão do termo');
 assert.deepEqual(administrativeDocumentAvailability(process,term,true),{publicationDeclined:false,available:true});
 assert.equal(administrativeDocumentAvailability(process,{...term,driveDownloadUrl:undefined},true).available,false,'estado assinado sem PDF não habilita consulta');
 assert.equal(term.driveDownloadUrl,data.documents[0].url);
 assert.equal(process.acervo?.publishFullWork,false);assert.equal(process.acervo?.publishExpandedAbstract,false);
 assert.equal(administrativeDocumentAvailability(process,documents.find(document=>document.type==='ATA')!,true).available,false,'documento ausente da lista pública continua indisponível');
 assert.deepEqual(administrativeDocumentAvailability(process,term,false),{publicationDeclined:false,available:true},'termo já expedido continua disponível também ao participante');
 assert.deepEqual(administrativeDocumentAvailability(process,{...term,status:'AGUARDANDO_ASSINATURA'},false),{publicationDeclined:true,available:false},'não antecipa termo ainda não expedido');
});
test('mensagem confirma entrega, instrui sobre termo e não oculta pendência de envio',()=>{
 const process={status:'AGUARDANDO_ASSINATURA' as const,acervo:{publishFullWork:true} as any};
 for (const automaticFlag of [undefined,false,true]) {
  const message=finalDeliveryMessage(process,automaticFlag);
  assert.match(message,/Após a geração do termo, a ASTEN enviará por e-mail os links individuais de assinatura aos autores e ao orientador/i);
  assert.match(message,/Documentos administrativos.*Gov\.br apenas se a Asten falhar/);
  assert.doesNotMatch(message,/abra .*solicitar a assinatura/);
 }
 assert.match(finalDeliveryMessage({...process,signatureProviderPreferences:{TERMO:'GOV_BR'}}),/abra Gov.br.*baixar o PDF.*orientador deve devolver.*todas as assinaturas/);
 assert.match(finalDeliveryMessage({...process,astenSignatureIntent:{documentType:"TERMO",revision:1,queuedAt:"2026-12-15",lastErrorCode:"DOCUMENT_MODEL_CONTENT_CHANGED"}}),/comissão precisa resolver/);
 const pending=finalDeliveryMessage({...process,workflowPending:true});assert.match(pending,/comissão precisa resolver/);assert.doesNotMatch(pending,/DECLARACAO|O fluxo/);
 assert.match(finalDeliveryMessage({...process,acervo:{publishFullWork:false} as any}),/sem necessidade de assinatura/);
 assert.match(finalDeliveryMessage({...process,status:'CONCLUIDO'}),/processo está concluído/);
});
test('declaração migra para depois do termo e continua obrigatória sem divulgação pública',()=>{
 const old={docTemplates:[{id:'decl',type:'DECLARACAO'}],workflowStages:[{id:'repo',triggerEvent:'REPOSITORY_SUBMITTED',actions:[{id:'decl-action',type:'doc',refId:'decl',condition:{fieldKey:'PUBLICAR_TRABALHO',operator:'IS_TRUE'}}]}]} as unknown as IntegrationStudioSettings;
 const fixed=withDeclarationAfterTerm(old);
 assert.equal((fixed.workflowStages[0].actions as any[]).length,0);
 const stage=fixed.workflowStages.find(stage=>stage.triggerEvent==='PUBLICATION_CLEARED')!;
 assert.equal((stage.actions as any[])[0].refId,'decl');assert.equal((stage.actions as any[])[0].condition,undefined);
 assert.deepEqual(withDeclarationAfterTerm(fixed),fixed);assert.equal((old.workflowStages[0].actions as any[]).length,1);
});
test('limite de encerramento da ata é 90 minutos após o início, inclusive na virada de data',()=>{
 assert.match(ataClosingTime('2026-10-15T13:00:00-03:00').label,/15 de outubro de 2026 às quatorze horas e trinta minutos/);
 assert.equal(ataClosingTime('2026-10-15T13:00:00').iso,'2026-10-15T17:30:00.000Z');
 assert.match(ataClosingTime('2026-10-15T23:30:00-03:00').label,/16 de outubro de 2026 à uma hora/);
 assert.throws(()=>ataClosingTime('inválida'));
});
test('todos os e-mails do processo recebem botão autenticado e preservam CTA existente',()=>{
 const input={process:{id:'processo-1'},baseUrl:'https://portal.example/',text:'Orientações',templateId:'email-convite'};
 const html=withProcessEmailButton(input);assert.match(html,/Acessar TCC/);assert.match(html,/tcc=processo-1&amp;secao=docs/);
 assert.equal(withProcessEmailButton({...input,html}),html);
 assert.match(withProcessEmailButton({...input,templateId:'email-entrega-repositorio'}),/secao=acervo/);
 assert.match(withProcessEmailButton({...input,html:'<html><body>Texto</body></html>'}),/data-portal-process-button[\s\S]*<\/body>/);
 assert.throws(()=>withProcessEmailButton({...input,baseUrl:'javascript:alert(1)'}));
});

test('seletor e contador acompanham os PDFs disponíveis, inclusive a declaração sem termo',()=>{
 const delivery={acervo:{submittedAt:'2026-12-11',publishFullWork:false,publishExpandedAbstract:false} as any};
 const receipt={id:'current',current:true,startAt:'2026-12-09T12:00:00Z',local:'Sala',decision:'CONFIRMED' as const,url:'/receipt'};
 const docs=['CONVITE','ATA','TERMO','DECLARACAO'].map(type=>({type,status:type==='ATA'?'ASSINADO':'DISPONIVEL',driveDownloadUrl:'/download/'+type})) as import('../src/types').ProcessDocument[];
 docs[3].status='AGUARDANDO_ASSINATURA';
 const keys=()=>administrativeDownloadOptions(delivery,docs,[receipt]).map(item=>item.type);
 assert.deepEqual(keys(),['RECEIPT:current','CONVITE','ATA']);
 assert.equal(documentCountLabel(keys().length),'3 documentos');
 docs[3].status='ASSINADO';
 assert.deepEqual(keys(),['RECEIPT:current','CONVITE','ATA','DECLARACAO']);
 docs[2].status='ASSINADO';
 assert.equal(keys().length,5);
 docs[1].driveDownloadUrl=undefined;
 assert.equal(keys().includes('ATA'),false);
 assert.equal(administrativeDownloadOptions(delivery,[]).length,0);
 assert.equal(documentCountLabel(1),'1 documento');
 assert.equal(administrativeDownloadOptions(delivery,[],[receipt,{...receipt,current:false,id:'history-0'}]).length,2);
});

test('o ZIP inclui somente os PDFs selecionados e não entrega uma seleção incompleta',async()=>{
 const {selectedDocumentArchive}=await import('../src/utils/selectedDocumentArchive');
 const {default:JSZip}=await import('jszip');
 const selection=[{type:'RECEIPT:current',receiptId:'current',title:'Comprovante de reserva',detail:''},{type:'ATA',documentId:'doc-ata',title:'Ata',detail:''}];
 const result=await selectedDocumentArchive(selection,async option=>({blob:new Blob(['%PDF-'+('receiptId' in option?option.receiptId:option.documentId)])}));
 const zip=await JSZip.loadAsync(await result.arrayBuffer());
 assert.deepEqual(Object.keys(zip.files),['01 - Comprovante de reserva.pdf','02 - Ata.pdf']);
 assert.equal(await zip.file('01 - Comprovante de reserva.pdf')!.async('string'),'%PDF-current');
 assert.equal(await zip.file('02 - Ata.pdf')!.async('string'),'%PDF-doc-ata');
 await assert.rejects(selectedDocumentArchive(selection,async item=>({blob:new Blob([item.type==='ATA'?'erro':'%PDF-ok'])})),/Ata/);
});
