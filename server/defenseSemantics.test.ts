import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatDefenseCalendarSummary,
  getDefenseState,
  matchesDefenseFilter,
} from '../src/utils/defenseSemantics';
import type { ProcessData } from '../src/types';

const processAt = (
  status: ProcessData['status'],
  startAt: string,
  endAt?: string,
  titulo = 'Impacto da assistência de enfermagem na recuperação clínica',
) => ({
  status,
  titulo,
  defesa: { startAt, endAt },
}) as Pick<ProcessData, 'status' | 'titulo' | 'defesa'>;

test('defesa com horário passado aguarda a geração da ata', () => {
  const process = processAt('AGUARDANDO_DEFESA', '2026-09-20T10:00:00.000Z');
  assert.equal(getDefenseState(process), 'upcoming');
  assert.equal(matchesDefenseFilter(process, 'upcoming'), true);
  assert.equal(matchesDefenseFilter(process, 'defended'), false);
});

test('ata gerada durante a etapa de assinaturas ativa o verde e o filtro de defesas concluídas', () => {
  const process = processAt('AGUARDANDO_ASSINATURA', '2026-09-20T12:00:00.000Z');
  process.defesa.ataGenerated = true;

  assert.equal(getDefenseState(process), 'defended');
  assert.equal(matchesDefenseFilter(process, 'defended'), true);
  assert.equal(matchesDefenseFilter(process, 'upcoming'), false);
  assert.equal(matchesDefenseFilter(process, 'all'), true);
});

test('resumo do calendário contém horário e título compacto do TCC', () => {
  const process = processAt(
    'AGUARDANDO_DEFESA',
    '2026-09-26T15:00:00.000Z',
    '2026-09-26T16:30:00.000Z',
    '  Um   título muito longo para testar a compactação visual do calendário mensal  ',
  );
  const summary = formatDefenseCalendarSummary(process, 30);
  assert.match(summary, /^\d{2}:\d{2} · /);
  assert.ok(summary.includes('Um título muito longo'));
  assert.ok(summary.endsWith('…'));
  assert.ok(!summary.includes('  '));
});
test('resumo da agenda mostra sala confirmada e identifica preferência ainda pendente',async()=>{
 const {getDefenseCalendarSummaryParts}=await import('../src/utils/defenseSemantics');
 const process=processAt('AGUARDANDO_CONFIRMACAO_LOCAL','2026-10-30T11:10:00Z');
 process.defesa.local='Sala de reuniões';process.defesa.localStatus='CONFIRMADO';
 assert.equal(getDefenseCalendarSummaryParts(process).location,'Sala de reuniões');
 assert.match(formatDefenseCalendarSummary(process),/Sala de reuniões/);
 process.defesa.localStatus='PENDENTE';
 const parts=getDefenseCalendarSummaryParts(process);
 assert.equal(parts.location,'Sala de reuniões');
 assert.ok(parts.primary.startsWith(parts.time+' (aguardando confirmação) · '));
 assert.match(formatDefenseCalendarSummary(process),/^\d{2}:\d{2} \(aguardando confirmação\) · /);
 assert.doesNotMatch(parts.location,/confirmar/);
});
