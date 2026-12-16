import {CLOSING_LABEL,PROCESS_PHASES,ETAPAS_CONFIG,ETAPA_PROGRESS_ALIAS,ETAPA_CURRENT_LABEL} from '../utils/processStagePresentation';
import React from 'react';
import { Check } from 'lucide-react';
import { ProcessEtapa } from '../types';

// Keep the full phase names in the heading, tooltips and accessible labels.
const compactLabels: Partial<Record<(typeof PROCESS_PHASES)[number]['code'], string>> = {
  AGENDAMENTO: 'Agenda', CONVITE: 'Convite', AVALIACAO: 'Conceito e ata',
  ATA_SIGN: 'Assinar ata', REPOSITORIO: 'Repositório',
  TERM: 'Emitir termo', TERM_SIGN: 'Assinar termo',
  DECLARATION: 'Emitir declaração', DECLARATION_SIGN: 'Assinar declaração',
};

interface EtapaProgressBarProps {
  currentEtapa: ProcessEtapa;
  historical?: boolean;
  phase?:number;
  closed?:boolean;
  termWaived?:boolean;
}

export const EtapaProgressBar: React.FC<EtapaProgressBarProps> = ({ currentEtapa, phase, closed, termWaived, historical = false }) => {
  const normalizedEtapa=String(currentEtapa).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,'_') as ProcessEtapa;
  const progressCode = ETAPA_PROGRESS_ALIAS[normalizedEtapa] || normalizedEtapa;
  const steps=phase?PROCESS_PHASES:ETAPAS_CONFIG;
  // A cached 13 was the former separate completion marker.
  const currentIndex = phase?Math.min(phase,steps.length)-1:ETAPAS_CONFIG.findIndex((e) => e.code === progressCode);
  const safeIndex = Number.isInteger(currentIndex) && currentIndex >= 0 && currentIndex < steps.length ? currentIndex : 0;
  const currentLabel = phase?steps[safeIndex].label:ETAPA_CURRENT_LABEL[normalizedEtapa] || ETAPAS_CONFIG[currentIndex]?.label || currentEtapa;

  const atEnd = steps[safeIndex].code === 'CONCLUIDO';
  const finished = atEnd && (closed ?? (normalizedEtapa === 'CONCLUIDO' || phase === 13));
  // The automatic dispatch is not a user step. Keep the final marker inactive until accepted.
  const closing = atEnd && !finished;

  return (
    <div id="process-etapa-progress-bar" className="portal-process-progress">
      <div className="portal-process-progress-heading">
        <span>Fluxo do Processo</span>
        <strong>{historical ? 'Registro histórico' : finished ? 'Processo concluído' : closing ? CLOSING_LABEL : `Etapa ${safeIndex + 1} de ${steps.length} · ${currentLabel}`}</strong>
      </div>

      {!historical && (
        <ol className="portal-process-progress-list" role="list" aria-label="Etapas do TCC">
          {steps.map((step, idx) => {
            const isCurrent = idx === safeIndex && !closing;
            const skipped = termWaived && (step.code === 'TERM' || step.code === 'TERM_SIGN');
            const isComplete = !skipped && (idx < safeIndex || (isCurrent && finished));
            const status = skipped ? 'skipped' : isCurrent ? 'current' : isComplete ? 'complete' : 'upcoming';
            const statusLabel = skipped ? 'Dispensada' : isComplete ? 'Concluída' : isCurrent ? 'Etapa atual' : 'A seguir';
            const label = !phase && isCurrent ? currentLabel : compactLabels[step.code] ?? step.label;
            return (
              <li
                key={step.code}
                data-progress-state={status}
                title={skipped ? `${step.label} · Dispensada` : `${step.label}: ${step.description}`}
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={`${isCurrent ? currentLabel : step.label}. ${step.description} ${statusLabel}.`}
              >
                <span className="portal-process-progress-marker" aria-hidden="true">
                  {skipped ? "–" : isComplete ? <Check size={13} strokeWidth={3} /> : idx + 1}
                </span>
                <span className="portal-process-progress-label">{label}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};
