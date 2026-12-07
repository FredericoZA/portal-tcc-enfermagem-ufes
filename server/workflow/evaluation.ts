import type { GlobalSettings, ProcessData } from '../../src/types';
import { acceptEvaluationAnswers, evaluationReviewRows, EVALUATION_OUTCOMES } from '../../src/utils/evaluationForm';
import {ataRecordFields, type AtaRecordCorrections} from '../../src/utils/ataRecordFields';
import {normalizePersonName} from '../../src/utils/personNameCase';
import {hasUppercaseTitlePassage, normalizeReviewedTccTitle, UPPERCASE_TCC_TITLE_MESSAGE} from '../../src/utils/reviewedTccTitle';
import {mergeProcessReviewAnswers} from './processDataReview';

export class EvaluationError extends Error {
  constructor(message: string, public status: number, public code: string) { super(message); }
}

export function reviseAtaRecord(process:ProcessData, input:unknown, settings:GlobalSettings):{process:ProcessData;changes:AtaRecordCorrections}{
  const changes:AtaRecordCorrections={};
  if(input===undefined)return {process,changes};
  const invalid=()=>new EvaluationError('Confira o título e os nomes dos participantes cadastrados.',400,'INVALID_ATA_RECORD_CORRECTIONS');
  if(!input||typeof input!=='object'||Array.isArray(input))throw invalid();
  const values=ataRecordFields(process);
  const patch=input as Record<string,unknown>;
  if(Object.keys(patch).some(key=>!Object.hasOwn(values,key)))throw invalid();
  for(const key of Object.keys(values) as Array<keyof AtaRecordCorrections>){
    if(!Object.hasOwn(patch,key))continue;
    const value=patch[key];
    if(values[key]===undefined||typeof value!=='string'||!value.trim()||value.length>(key==='titulo'?10000:300)||/[\u0000-\u001f\u007f]/.test(value))throw invalid();
    const normalized=key==='titulo'?normalizeReviewedTccTitle(value):normalizePersonName(value);
    if(!normalized)throw invalid();
    if(normalized===values[key])continue;
    if(key==='titulo'&&hasUppercaseTitlePassage(normalized))throw new EvaluationError(UPPERCASE_TCC_TITLE_MESSAGE,400,'TCC_TITLE_UPPERCASE');
    changes[key]=normalized;
  }
  if(!Object.keys(changes).length)return {process,changes};
  const corrected={...process};
  if(changes.titulo)corrected.titulo=changes.titulo;
  for(const key of ['aluno1','aluno2','orientador','coorientador'] as const){
    const person=process[key];
    const name=changes[key];
    if(person&&name)Object.assign(corrected,{[key]:{...person,nome:name}});
  }
  if(changes.EXAMINER_2||changes.EXAMINER_3){
    corrected.banca=process.banca.map(person=>{
      const name=person.funcao==='EXAMINER_2'||person.funcao==='EXAMINER_3'?changes[person.funcao]:undefined;
      return name?{...person,nome:name}:person;
    });
  }
  corrected.registrationAnswers=mergeProcessReviewAnswers(corrected,undefined,settings.integrationStudio);
  return {process:corrected,changes};
}
export function acceptEvaluation(process: ProcessData, input: any, settings: GlobalSettings, actorEmail: string, now = new Date()) {
  if (input?.dataConfirmed !== true) throw new EvaluationError('Confira os dados do aluno e marque a confirmação antes de registrar o conceito e o parecer.', 400, 'DATA_REVIEW_REQUIRED');
  if (!Number.isInteger(input.expectedDataRevision) || input.expectedDataRevision !== process.dataRevision) throw new EvaluationError('Os dados do TCC foram atualizados. Recarregue e confira a versão atual.', 409, 'STALE_DATA_REVIEW');
  if (input.expectedSchemaRevision !== (settings.integrationStudio?.revision || 0)) throw new EvaluationError('O formulário foi atualizado pelo Master. Recarregue e confira os campos atuais.', 409, 'STALE_EVALUATION_FORM');
  if (!Number.isFinite(Date.parse(process.defesa.startAt))) throw new EvaluationError('Confira a data e o horário da defesa com a secretaria.', 409, 'INVALID_DEFENSE_DATE');
  let values: ReturnType<typeof acceptEvaluationAnswers>;
  try { values = acceptEvaluationAnswers(input, EVALUATION_OUTCOMES, settings.integrationStudio); }
  catch (error) { throw new EvaluationError(error instanceof Error ? error.message : 'Registro de conceito e ata inválido.', 400, 'INVALID_EVALUATION'); }
  const attendance=values.answers.COORIENTADOR_PRESENTE;
  if (process.coorientador && attendance!=='Sim' && attendance!=='Não') throw new EvaluationError('Informe se o coorientador participou da sessão de defesa.',400,'COADVISOR_ATTENDANCE_REQUIRED');
  if (!process.coorientador && attendance==='Sim') throw new EvaluationError('Este trabalho não possui coorientador cadastrado.',400,'INVALID_COADVISOR_ATTENDANCE');
  if (!process.coorientador) delete values.answers.COORIENTADOR_PRESENTE;
  let documentText:string|undefined;
  if(input.documentText!==undefined){
    if(typeof input.documentText!=='string'||input.documentText.trim().length<50||input.documentText.length>60000||/[\u0000-\u0008\u000e-\u001f]/.test(input.documentText))throw new EvaluationError('O texto integral da ata deve ter entre 50 e 60.000 caracteres válidos.',400,'INVALID_DOCUMENT_TEXT');
    documentText=input.documentText.replace(/\r\n?/g,'\n').trim();
  }
  return {
    ...values,
    coadvisorPresent:Boolean(process.coorientador && attendance==='Sim'),
    ...(documentText!==undefined?{documentText}:{}),
    dataReview: {
      sourceDataRevision: process.dataRevision,
      formRevision: settings.integrationStudio?.revision || 0,
      confirmedAt: now.toISOString(),
      confirmedBy: actorEmail,
      fields: evaluationReviewRows(process, settings.integrationStudio),
    },
  };
}
