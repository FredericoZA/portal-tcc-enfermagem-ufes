import { defenseLocationNameKey, type DefenseVenue } from './reservationLocation';

const genericWords = new Set(['a', 'o', 'as', 'os', 'da', 'de', 'do', 'das', 'dos', 'e', 'em', 'na', 'no', 'predio', 'ccs', 'ufes']);

function comparableVenueName(label: string): string {
  // A meeting URL identifies a particular room or session.
  if (/https?:\/\//i.test(label)) return '';
  const words = defenseLocationNameKey(label)
    .replace(/\bcentro (?:de |das )?ciencias (?:da )?saude\b/g, 'ccs')
    .replace(/\buniversidade federal (?:do )?espirito santo\b/g, 'ufes')
    .replace(/\b(?:programa (?:de )?pos graduacao (?:em )?saude coletiva|ppgsc|pepe gasque)\b/g, 'ppgasc')
    .replace(/\bdenf\b/g, 'departamento enfermagem')
    .replace(/\blab\b/g, 'laboratorio')
    .replace(/\b(?:laboratorio (?:de )?epidemiologia|labepi)\b/g, 'labep')
    .replace(/\bsala (?:de )?aula (?=\d)/g, 'sala ')
    .split(' ')
    .filter(word => !genericWords.has(word));
  const key = words.filter((word, index) => /^\d+$/.test(word) || words.indexOf(word) === index);
  return key.length > 1 ? key.join(' ') : '';
}

export function suggestDefenseVenueMerges(venues: readonly DefenseVenue[]) {
  const byName = new Map<string, DefenseVenue[]>();
  for (const venue of venues) {
    const key = comparableVenueName(venue.label);
    if (!key) continue;
    const group = byName.get(key);
    if (group) group.push(venue);
    else byName.set(key, [venue]);
  }

  return [...byName.entries()]
    .filter(([, group]) => group.length > 1)
    .map(([key, group]) => {
      group.sort((a, b) =>
        Number(b.active) - Number(a.active)
        || b.aliases.length - a.aliases.length
        || b.label.length - a.label.length
        || a.label.localeCompare(b.label, 'pt-BR')
        || a.id.localeCompare(b.id));
      return {key, venues: group, defaultTargetId: group[0].id};
    })
    .sort((a, b) => a.venues[0].label.localeCompare(b.venues[0].label, 'pt-BR'));
}
