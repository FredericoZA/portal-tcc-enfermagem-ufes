import type { ProcessData } from '../types';

/** Release delivery based on the recorded assessment and archived minutes. */
export function finalDeliveryBlocker(
  process: Pick<ProcessData, 'defesa' | 'avaliacao' | 'legacyRecord'>,
  archiveConfirmed: boolean,
) {
  if (process.legacyRecord) return undefined;
  if (!Number.isFinite(Date.parse(process.defesa.startAt)) || process.avaliacao.status !== 'CONCLUIDO') {
    return {
      code: 'DEFENSE_AND_CONCEPT_REQUIRED',
      error: 'A entrega final exige os dados da defesa e o registro do conceito e da ata pelo orientador.',
    };
  }
  if (!archiveConfirmed) return {
    code: 'ATA_SIGNATURE_REQUIRED',
    error: 'A entrega final aguarda a validação e o arquivamento da ata assinada.',
  };
}
