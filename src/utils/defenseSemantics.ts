import type { ProcessData } from '../types';
import {isDefenseReservationPending} from './defenseReservationState';

export const DEFENSE_PENDING_CONFIRMATION_LABEL = '(aguardando confirmação)';

export type DefenseState = 'upcoming' | 'defended';
export type DefenseFilter = 'all' | DefenseState;

type DefenseSummaryProcess = Pick<ProcessData, 'titulo' | 'defesa'> & {aluno1?: {nome?: string} | null; aluno2?: {nome?: string} | null; aluno3?: {nome?: string} | null};

const validTimestamp = (value?: string) => {
  if (!value) return null;
  const timestamp = new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

type DefenseStateProcess = { defesa?: Pick<ProcessData['defesa'], 'ataGenerated'> };

/** Calendar colors and filters follow the generation of the current ata. */
export function getDefenseState(process: DefenseStateProcess): DefenseState {
  return process.defesa?.ataGenerated === true ? 'defended' : 'upcoming';
}

export function matchesDefenseFilter(process: DefenseStateProcess, filter: DefenseFilter): boolean {
  return filter === 'all' || getDefenseState(process) === filter;
}

export function getDefenseCalendarSummaryParts(process: DefenseSummaryProcess): { primary: string; time: string; title: string; secondary: string; location: string } {
  const timestamp = validTimestamp(process.defesa?.startAt);
  const time = timestamp === null
    ? 'Horário a definir'
    : new Date(timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const title = String(process.titulo || 'Trabalho de Conclusão de Curso').replace(/\s+/g, ' ').trim();
  const students = [process.aluno1?.nome, process.aluno2?.nome,process.aluno3?.nome]
    .map((name) => String(name || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' · ');
  const timeWithStatus = time + (isDefenseReservationPending(process) ? ` ${DEFENSE_PENDING_CONFIRMATION_LABEL}` : '');
  return {primary: [timeWithStatus, title].filter(Boolean).join(' · '), time, title, secondary: students, location: process.defesa?.local || 'Local não informado'};
}

export function formatDefenseCalendarSummary(process: DefenseSummaryProcess, maxTitleLength = 46): string {
  const timestamp = validTimestamp(process.defesa?.startAt);
  const time = timestamp === null
    ? 'Horário a definir'
    : new Date(timestamp).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  const normalizedTitle = String(process.titulo || 'Trabalho de Conclusão de Curso').replace(/\s+/g, ' ').trim();
  const title = normalizedTitle.length > maxTitleLength
    ? `${normalizedTitle.slice(0, Math.max(1, maxTitleLength - 1)).trimEnd()}…`
    : normalizedTitle;
  const students = [process.aluno1?.nome, process.aluno2?.nome,process.aluno3?.nome]
    .map((name) => String(name || '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' · ');
  const timeWithStatus = time + (isDefenseReservationPending(process) ? ` ${DEFENSE_PENDING_CONFIRMATION_LABEL}` : '');
  return [timeWithStatus, title, students,process.defesa?.local].filter(Boolean).join(' · ');
}
