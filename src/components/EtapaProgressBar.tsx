import {PROCESS_PHASES,ETAPAS_CONFIG,ETAPA_PROGRESS_ALIAS,ETAPA_CURRENT_LABEL} from '../utils/processStagePresentation';
import React from 'react';
import { Check } from 'lucide-react';
import { ProcessEtapa } from '../types';

interface EtapaProgressBarProps {
  currentEtapa: ProcessEtapa;
  historical?: boolean;
  phase?:number;
  termWaived?:boolean;
}

export const EtapaProgressBar: React.FC<EtapaProgressBarProps> = ({ currentEtapa, phase, termWaived, historical = false }) => {
  const normalizedEtapa=String(currentEtapa).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/\s+/g,'_') as ProcessEtapa;
  const progressCode = ETAPA_PROGRESS_ALIAS[normalizedEtapa] || normalizedEtapa;
  const steps=phase?PROCESS_PHASES:ETAPAS_CONFIG;
  const currentIndex = phase?phase-1:ETAPAS_CONFIG.findIndex((e) => e.code === progressCode);
  const safeIndex = currentIndex >= 0 ? currentIndex : 0;
  const currentLabel = phase?steps[currentIndex]?.label:ETAPA_CURRENT_LABEL[normalizedEtapa] || ETAPAS_CONFIG[currentIndex]?.label || currentEtapa;

  return (
    <div id="process-etapa-progress-bar" className="portal-process-progress">
      <div className="portal-process-progress-heading">
        <span>Fluxo do Processo</span>
        <strong>{historical ? 'Registro histórico' : `Etapa atual · ${currentLabel}`}</strong>
      </div>

      {!historical && (
        <ol className="portal-process-progress-list" role="list" aria-label="Etapas do TCC">
          {steps.map((step, idx) => {
            const isCurrent = idx === safeIndex;
            const skipped=phase&&termWaived&&(idx===7||idx===8);
            const isComplete = !skipped&&(idx < safeIndex||isCurrent&&step.code==='CONCLUIDO');
            const status = isCurrent ? 'current' : isComplete ? 'complete' : 'upcoming';
            const statusLabel = skipped?'Dispensada':isComplete?'Concluída':isCurrent ? 'Etapa atual' : isComplete ? 'Concluída' : 'A seguir';
            return (
              <li
                key={step.code}
                data-progress-state={status}
                title={`${step.label}: ${step.description}`}
                aria-current={isCurrent ? 'step' : undefined}
                aria-label={`${isCurrent ? currentLabel : step.label}. ${step.description} ${statusLabel}.`}
              >
                <span className="portal-process-progress-marker" aria-hidden="true">
                  {skipped ? "–" : isComplete ? <Check size={13} strokeWidth={3} /> : idx + 1}
                </span>
                <span className="portal-process-progress-label">{isCurrent ? currentLabel : step.label}</span>
                <span className="portal-process-progress-status">{statusLabel}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};
