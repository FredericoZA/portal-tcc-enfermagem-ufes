import type { GlobalSettings, ProcessData } from '../../src/types';
import { acceptEvaluationAnswers, evaluationReviewRows, EVALUATION_OUTCOMES, validateAtaOutcome } from '../../src/utils/evaluationForm';
import {acceptAtaNarrative, ataClosingReplacement, type AtaNarrative} from '../../src/utils/ataEditorialWording';

export const ATA_PROTECTED_FIELDS_MESSAGE = 'A ata usa os nomes, o título, a data, o horário, o local e os signatários cadastrados. Corrija esses dados em “Verificar dados do processo”. Para mudar o resultado, volte a “Conceito da defesa”.';

export class EvaluationError extends Error {
  constructor(message: string, public status: number, public code: string) { super(message); }
}

export function requireProtectedAtaFields(input:Record<string,unknown>) {
  if(['documentText','correctedDocumentText','recordCorrections','docsAction'].some(key=>input[key]!==undefined)){
    throw new EvaluationError(ATA_PROTECTED_FIELDS_MESSAGE,409,'ATA_PROTECTED_FIELDS');
  }
}

export function acceptEvaluation(process: ProcessData, input: any, settings: GlobalSettings, actorEmail: string, now = new Date()) {
  if (input?.dataConfirmed !== true) throw new EvaluationError('Use a ação de registro da ata para concluir o conceito e o parecer.', 400, 'DATA_REVIEW_REQUIRED');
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
  const closingWording=ataClosingReplacement(input.closingWording)?.id;
  if(input.closingWording!==undefined&&!closingWording)throw new EvaluationError('Selecione uma redação válida para o encerramento da ata.',400,'INVALID_ATA_WORDING');
  let ataNarrative: AtaNarrative | undefined;
  try {
    ataNarrative = acceptAtaNarrative(input.ataNarrative);
    validateAtaOutcome(Object.values(ataNarrative || {}).join('\n'), {code:values.resultadoCode, label:values.resultadoLabel}, 'A redação da ata');
  } catch (error) {
    throw new EvaluationError(error instanceof Error ? error.message : 'Confira a redação da ata.', 400, 'INVALID_ATA_WORDING');
  }
  return {
    ...values,
    coadvisorPresent:Boolean(process.coorientador && attendance==='Sim'),
    closingWording,
    ataNarrative,
    dataReview: {
      sourceDataRevision: process.dataRevision,
      formRevision: settings.integrationStudio?.revision || 0,
      confirmedAt: now.toISOString(),
      confirmedBy: actorEmail,
      fields: evaluationReviewRows(process, settings.integrationStudio),
    },
  };
}
