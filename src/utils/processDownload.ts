import type { ProcessData, ProcessDocument } from '../types';
import type { LegacyAdministrativeFileView, PrivateLegacyAcademicView } from '../types/legacyArchive';
import type { TccDetailPopupFormat } from '../types/tccDetailFormat';
import type { ReservationReceiptSummary } from '../types/workflowOperations';
import type { ProcessSection } from './processLink';
import { administrativeDocumentLabels, administrativeDownloadOptions, administrativeDocumentAvailability } from './finalDeliveryPresentation';
import { formatDateNumeric, formatTime24h, normalizeEmail } from './formatters';
import { displayParticipantInstitution } from './institutionName';
import { normalizeAcademicKeyword } from './academicTextCase';
import { embargoNotice, publicationDue, activeEmbargoDate } from './publicationDate';
import { participantRole } from './officialParticipants';
import type { TableExportSnapshot } from './tableExportFiles';

export interface ProcessExportSource {
  process: ProcessData;
  documents: ProcessDocument[];
  receipts?: ReservationReceiptSummary[];
  sections: {id: ProcessSection; label: string}[];
  format: TccDetailPopupFormat;
  readOnly: boolean;
  master: boolean;
  legacyEvaluation?: boolean;
  privateLegacy?: PrivateLegacyAcademicView;
  legacyDocs?: LegacyAdministrativeFileView[];
}

type FileSource =
  | {kind:'document'; id:string}
  | {kind:'receipt'; id:string}
  | {kind:'academic'; file:'trabalho-completo'|'resumo-expandido'}
  | {kind:'legacyPublicDocument'|'legacyPublicFile'|'legacyPrivateFile'|'legacyAdmin'|'legacyEvaluation'; index:number};
export type ProcessFile = {key:string;title:string;detail:string;section:'docs'|'acervo';source:FileSource};

const academicLabels = {
  TRABALHO_COMPLETO:'Trabalho completo', RESUMO_EXPANDIDO:'Resumo expandido', DOCUMENTO_ACADEMICO:'Documento acadêmico'
};
const available='Disponível para consulta pública';
const restricted='Disponível para consulta restrita';

// Legacy records use indexed routes. Never forward arbitrary URLs or Drive links.
function legacyIndex(url:string|undefined,id:string,document:boolean){
  const root=document?'public/legacy-academic-records':'legacy-academic-records';
  const path='/api/'+root+'/'+encodeURIComponent(id)+(document?'/documents/':'/files/');
  if(!url?.startsWith(path))return;
  const match=/^(\d+)\/download$/.exec(url.slice(path.length));
  if(match&&Number.isSafeInteger(Number(match[1])))return Number(match[1]);
}

export function processFiles(input:ProcessExportSource):ProcessFile[]{
  const {process:p,documents,receipts,readOnly,master,sections}=input;
  const files:ProcessFile[]=[];
  const visible=(id:ProcessSection)=>sections.some(s=>s.id===id);
  if(visible('docs')&&!p.legacyRecord){
    for(const item of administrativeDownloadOptions(p,documents,receipts,readOnly)){
      files.push({key:item.type,title:item.title,detail:item.detail,section:'docs',
        source:'receiptId' in item?{kind:'receipt',id:item.receiptId}:{kind:'document',id:item.documentId}});
    }
  }
  if(visible('docs')&&p.legacyRecord){
    const published=new Set<string>();
    for(const doc of documents){
      if(!['ATA','TERMO','DECLARACAO'].includes(doc.type)||!['ASSINADO','DISPONIVEL'].includes(doc.status))continue;
      const index=legacyIndex(doc.driveDownloadUrl,p.id,true);
      if(index===undefined)continue;
      published.add(doc.type);
      files.push({key:'legacy-doc-'+index,title:administrativeDocumentLabels[doc.type].title,detail:available,section:'docs',source:{kind:'legacyPublicDocument',index}});
    }
    for(const file of input.legacyDocs||[]){
      if(published.has(file.kind)||(!master&&!(input.legacyEvaluation&&file.kind==='AVALIACAO')))continue;
      files.push({key:'legacy-doc-'+file.index,title:file.kind==='AVALIACAO'?'Instrumento de avaliação':administrativeDocumentLabels[file.kind].title,
        detail:file.fileName,section:'docs',source:{kind:master?'legacyAdmin':'legacyEvaluation',index:file.index}});
    }
  }
  if(!visible('acervo'))return files;
  const originals=p.legacyRecord&&master?input.privateLegacy?.files:undefined;
  for(const item of originals||[]){
    if(item.downloadUrl)files.push({key:'original-'+item.index,title:academicLabels[item.kind],detail:(item.isPublic?available:restricted)+' · '+item.fileName,section:'acervo',
      source:{kind:'legacyPrivateFile',index:item.index}});
  }
  const a=p.acervo;
  for(const [key,file,id,url] of [
    ['TRABALHO_COMPLETO','trabalho-completo',a?.trabalhoCompletoFileId,a?.trabalhoCompletoFileUrl],
    ['RESUMO_EXPANDIDO','resumo-expandido',a?.resumoExpandidoFileId,a?.resumoExpandidoFileUrl],
  ] as const){
    if(originals?.some(item=>item.kind===key))continue;
    const entry={key,title:academicLabels[key],section:'acervo' as const,detail:readOnly?available:'Arquivo do repositório'};
    if(p.legacyRecord){
      const index=legacyIndex(url,p.id,false);
      if(index!==undefined)files.push({...entry,source:{kind:'legacyPublicFile',index}});
    }else if(readOnly ? url && (key==='RESUMO_EXPANDIDO'||publicationDue(a?.publicationNotBefore)) : id){
      files.push({...entry,source:{kind:'academic',file}});
    }
  }
  return files;
}

/** Only saved fields shown in each tab belong in the report. No raw records or provider metadata. */
export function processTabReport(input:ProcessExportSource,section:ProcessSection,files:ProcessFile[]):TableExportSnapshot{
  const {process:p,readOnly,format}=input;
  const tab=input.sections.find(item=>item.id===section);
  if(!tab||section==='andamento')throw Error('Aba indisponível para exportação.');
  const rows:string[][]=[['Processo',p.protocolo],['Título do trabalho',p.titulo||'Não informado']];
  const release=activeEmbargoDate(p.acervo);
  if(release)rows.push(['TCC completo',embargoNotice(release)]);
  if(section==='cadastral'&&format.showSectionCadastral!==false){
    if(p.createdAt)rows.push(['Data de registro',formatDateNumeric(p.createdAt)]);
    const start=p.defesa?.startAt;
    rows.push(['Data da defesa',start?formatDateNumeric(start):'A definir'],['Horário',formatTime24h(start)||'A definir'],['Local da defesa',p.defesa?.local||'A definir']);
    const person=(kind:Parameters<typeof participantRole>[0],key:string,member?:{nome:string;email?:string;tratamento?:string;titulacao?:string;instituicao?:string}|null)=>{
      if(!member?.nome)return;
      const student=kind==='student';
      const institution=student?'UFES':format.showAdvisorInstitution!==false?displayParticipantInstitution(member.instituicao||''):'';
      const email=!readOnly&&(student?format.showStudentEmail:format.showAdvisorEmail)!==false?member.email:'';
      rows.push([participantRole(kind,p.registrationAnswers,key,member),[member.nome,member.tratamento,member.titulacao,institution,email].filter(Boolean).join(' · ')]);
    };
    person('student','ALUNO_1',p.aluno1);
    person('student','ALUNO_2',p.aluno2);
    person('student','ALUNO_3',p.aluno3);
    person('advisor','ORIENTADOR',p.orientador);
    const examiners=(p.banca||[]).filter(member=>readOnly ? member.funcao!=='ORIENTADOR' :
      normalizeEmail(member.email)!==normalizeEmail(p.orientador.email) &&
      normalizeEmail(member.email)!==normalizeEmail(p.coorientador?.email||''));
    examiners.forEach((member,index)=>person('examiner','EXAMINADOR_'+(member.funcao.match(/EXAMINER_(\d+)/)?.[1]||index+2),member));
    person('coadvisor','COORIENTADOR',p.coorientador);
  }
  if(section==='avaliacao'){
    const a=p.avaliacao;
    if(p.legacyRecord||(a?.status==='CONCLUIDO'&&(!readOnly||a.resultadoCode))){
      rows.push(['Conceito',a?.resultadoLabel||a?.resultadoCode||'Não informado']);
      if(!readOnly&&a?.submittedBy)rows.push(['Responsável pelo registro',a.submittedBy]);
      rows.push(['Parecer',a?.parecer||'Não informado']);
    }else rows.push(['Conceito e ata','Ainda não disponíveis para consulta.']);
  }
  if(section==='acervo'){
    const a=p.acervo,legacy=p.legacyRecord&&input.master?input.privateLegacy:undefined;
    rows.push(['Resumo síntese do TCC',legacy?.resumo||a?.resumoSintese||'Resumo ainda não informado.'],
      ['Palavras-chave',(legacy?.palavrasChave||a?.palavrasChave||[]).map(normalizeAcademicKeyword).filter(Boolean).join(' · ')||'Palavras-chave ainda não informadas.']);
    for(const key of ['TRABALHO_COMPLETO','RESUMO_EXPANDIDO'] as const){
      const title=academicLabels[key],found=files.filter(f=>f.section==='acervo'&&f.title===title);
      const allowed=key==='TRABALHO_COMPLETO'?a?.publishFullWork:a?.publishExpandedAbstract;
      const state=readOnly?'':allowed?'Publicação autorizada':a?.submittedAt?'Publicação não autorizada':'';
      rows.push([title,[found.map(f=>f.detail).join(', ')||(readOnly?'Não disponível para consulta pública':'Sem arquivo'),state].filter(Boolean).join(' · ')]);
    }
  }
  if(section==='docs'){
    for(const f of files.filter(f=>f.section==='docs'))rows.push([f.title,f.detail]);
    if(!p.legacyRecord)for(const [type,label] of Object.entries(administrativeDocumentLabels)){
      if(files.some(file=>file.key===type))continue;
      const doc=input.documents.find(item=>item.type===type);
      if(!doc){
        const change=type==='TERMO'&&p.acervo?.publicationChange;
        rows.push([label.title,change?(change.status==='AWAITING_SIGNATURE'?'Novo termo pendente':'Termo anterior retirado'):label.pending]);
        continue;
      }
      const status=administrativeDocumentAvailability(p,doc,readOnly).publicationDeclined?'Publicação não autorizada':
        doc.status==='AGUARDANDO_ASSINATURA'?'Aguardando assinatura':doc.status==='GERANDO'?'Em geração':
        doc.status==='COM_ERRO'?'Pendência de assinatura':doc.status==='SUBSTITUIDO'?'Substituído':label.pending;
      const signatures=doc.type==='DECLARACAO'?[]:doc.signatureChecklist?.map(item=>item.name+' · '+(item.signed?'Assinado':'Pendente'));
      rows.push([label.title,[status,...(signatures||[])].join('\n')]);
    }
    if(rows.length===2)rows.push(['Documentos','Nenhum documento disponível.']);
  }
  return {title:p.protocolo+' · '+tab.label,columns:[{key:'field',label:'Campo',width:145},{key:'value',label:'Informação',width:440}],rows};
}
