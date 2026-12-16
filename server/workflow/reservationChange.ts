import { DEFENSE_WEEKDAY_MESSAGE, isDefenseWeekday } from '../../src/utils/defenseSchedule';
import { OTHER_DEFENSE_LOCATION, isOtherDefenseLocation, renderCustomLocationName } from '../../src/utils/customDefenseLocation';
import { formatDateWithWeekday, formatTime24h } from '../../src/utils/formatters';
import { officialParticipantLines } from '../../src/utils/officialParticipants';
import { localDateTimeToIso } from '../../src/utils/operationalConfig';
import type { ProcessData } from '../../src/types';
import { findDefenseVenue, knownDefenseLocation, type DefenseVenue } from '../../src/utils/reservationLocation';

export type ReservationChangeInput = {
  date?: string;
  time?: string;
  locationChoice?: string;
  customLocation?: string;
};

export function validateReservationChange(
  input: ReservationChangeInput,
  current: ProcessData,
  publishedLocations: string[],
  slotDurationMinutes: number,
  venues?: DefenseVenue[],
): { startAt: string; endAt: string; local: string; custom: boolean; booking?:ProcessData["defesa"]["defenseWeek"] } {
  const date = String(input.date ?? '').trim();
  const time = String(input.time ?? '').trim();
  const choice = String(input.locationChoice ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
    throw new Error('Informe data e horário válidos para a nova solicitação.');
  }
  if (!isDefenseWeekday(date)) throw new Error(DEFENSE_WEEKDAY_MESSAGE);
  const requested = new Date(localDateTimeToIso(`${date}T${time}`, 'America/Sao_Paulo'));
  if (!Number.isFinite(requested.getTime())) {
    throw new Error('Informe data e horário válidos para a nova solicitação.');
  }

  const custom = isOtherDefenseLocation(choice);
  const selectedLocation = choice === current.defesa.local ? choice : knownDefenseLocation(choice, venues) ?? choice;
  const allowed = publishedLocations.includes(selectedLocation) || choice === current.defesa.local;
  if (!custom && !allowed) throw new Error('Selecione um local publicado pela instituição.');
  let local = selectedLocation;
  if (custom) {
    const raw = String(input.customLocation ?? '').trim();
    if (!raw || raw.length > 200) throw new Error('Informe o nome completo do outro local (até 200 caracteres).');
    if ((raw.match(/\*/g) || []).length % 2 !== 0) throw new Error('Confira os asteriscos usados para as siglas do local.');
    local = renderCustomLocationName(raw);
    if (!/[\p{L}]{2}/u.test(local)) throw new Error('Informe um nome válido para o outro local.');
  }
  if (!local) throw new Error('Informe o local da nova reserva.');
  const known = custom ? findDefenseVenue(local, venues) : undefined;
  if (known && !known.active) throw new Error('Este local está inativo. Escolha um espaço ativo na lista.');

  const duration = Number.isFinite(slotDurationMinutes) && slotDurationMinutes > 0
    ? slotDurationMinutes : 90;
  return {
    startAt: requested.toISOString(),
    endAt: new Date(requested.getTime() + duration * 60_000).toISOString(),
    local: known?.label ?? local,
    custom: custom && !known,
  };
}

export function buildReservationChangeEmail(
  process: ProcessData,
  proposal: { startAt: string; local: string },
  custom: boolean,
): { subject: string; text: string } {
  const subject = `[TCC ${process.protocolo}] Nova solicitação de reserva para defesa`;
  const text = [
    'Prezados(as),',
    '',
    `Solicitamos nova confirmação de reserva para o TCC ${process.protocolo}.`,
    `Título: ${process.titulo}`,
    ...officialParticipantLines(process).map(item => `${item.role}: ${item.name}`),
    '',
    'Reserva informada anteriormente:',
    `Data: ${formatDateWithWeekday(process.defesa.startAt)}`,
    `Horário: ${formatTime24h(process.defesa.startAt)}`,
    `Local: ${process.defesa.local}`,
    '',
    'Nova solicitação:',
    `Data: ${formatDateWithWeekday(proposal.startAt)}`,
    `Horário: ${formatTime24h(proposal.startAt)}`,
    `Local: ${proposal.local}`,
    '',
    custom
      ? 'Solicitamos ao orientador a confirmação da disponibilidade e autorização de uso do local informado.'
      : 'Solicitamos ao departamento que confirme a disponibilidade e a reserva do espaço.',
    'A reserva anteriormente informada permanecerá no Portal até o registro da nova confirmação.',
    '',
    'Atenciosamente,',
    'Portal TCC — Enfermagem e Obstetrícia',
  ].join('\n');
  return { subject, text };
}
