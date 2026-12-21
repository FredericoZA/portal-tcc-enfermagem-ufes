import React from 'react';
import type { ProcessData } from '../types';
import { getProcessProgress } from '../utils/formatters';
import { PROCESS_PHASES } from '../utils/processStagePresentation';
import { getPortalToneStyle } from '../utils/portalSemanticTokens';

type RepositoryRow = Pick<ProcessData, 'status' | 'etapaAtual' | 'displayPhase' | 'closureEmailPending' | 'legacyRecord'>;

export function repositoryStage(process: RepositoryRow) {
  if (process.legacyRecord) return { text: 'Registro histórico', title: 'Registro histórico', completed: false };
  if (!process.closureEmailPending && (process.status === 'CONCLUIDO' || process.etapaAtual === 'CONCLUIDO')) {
    return { text: 'Concluído', title: 'Processo concluído', completed: true };
  }
  const { label: title } = getProcessProgress(process);
  const phase = process.displayPhase;
  const step = phase && !process.closureEmailPending && phase < PROCESS_PHASES.length && PROCESS_PHASES[phase - 1];
  return { text: step ? phase + ' · ' + step.label : title, title, completed: false };
}

export function ProgressIndicator({ process }: { process: RepositoryRow }) {
  const stage = repositoryStage(process);
  return (
    <span
      className={stage.completed
        ? 'inline-flex whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[11px] font-bold'
        : 'portal-progress-number portal-stage-number inline-flex min-w-[24px] items-center justify-center text-[11px] font-semibold tabular-nums text-slate-600'}
      style={stage.completed ? getPortalToneStyle('signed') : undefined}
      title={stage.title}
      aria-label={stage.title}
    >
      {stage.text}
    </span>
  );
}
