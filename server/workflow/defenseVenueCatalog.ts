import { createHash } from 'node:crypto';
import {
  defenseLocationNameKey, findDefenseVenue, publishedDefenseLocations,
  type DefenseLocationCatalog, type DefenseVenue,
} from '../../src/utils/reservationLocation';
import { isOtherDefenseLocation } from '../../src/utils/customDefenseLocation';

function venueLabel(value: unknown): string | undefined {
  if (typeof value !== 'string' || /[\p{Cc}\p{Cf}]/u.test(value)) return;
  const label = value.normalize('NFC').trim().replace(/\s+/g, ' ');
  if (label.length <= 250 && defenseLocationNameKey(label) && !isOtherDefenseLocation(label)) return label;
}

function entryFor(label: string, active: boolean): DefenseVenue {
  const known = findDefenseVenue(label);
  if (known) return {...known, active};
  const prefix = active ? 'catalog' : 'observed';
  const key = createHash('sha256').update(defenseLocationNameKey(label)).digest('hex').slice(0, 24);
  return {id: `${prefix}-${key}`, label, active, department: false, aliases: []};
}

export function readDefenseVenueCatalog(
  stored: DefenseLocationCatalog | undefined, configured: readonly string[], observed: readonly string[] = [],
): DefenseLocationCatalog {
  const entries = stored?.entries ?? publishedDefenseLocations(configured)
    .map(venueLabel).filter((label): label is string => Boolean(label)).map(label => entryFor(label, true));
  const observedEntries = new Map<string, DefenseVenue>();
  for (const raw of observed) {
    const label = venueLabel(raw);
    if (!label || findDefenseVenue(label, entries)) continue;
    const entry = entryFor(label, false);
    observedEntries.set(entry.id, entry);
  }
  return {revision: stored?.revision ?? 0, entries: [...entries, ...observedEntries.values()]};
}

export function changeDefenseVenueCatalog(
  catalog: DefenseLocationCatalog, withObserved: DefenseLocationCatalog, input: unknown,
): DefenseLocationCatalog {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Informe a alteração do local.');
  const { action, id, targetId, label: rawLabel, active } = input as Record<string, unknown>;
  const current = withObserved.entries.find(entry => entry.id === id);
  const keep = (next: DefenseVenue[], removeIds: string[] = []) => ({
    revision: catalog.revision + 1,
    entries: [...catalog.entries.filter(entry => !removeIds.includes(entry.id) && !next.some(item => entry.id === item.id)), ...next],
  });
  if (action === 'add' || action === 'edit') {
    const label = venueLabel(rawLabel);
    if (!label) throw new Error('Informe um nome válido de até 250 caracteres.');
    const existing = findDefenseVenue(label, withObserved.entries);
    if (existing && (action === 'add' || existing.id !== id)) {
      throw new Error('Este nome já está cadastrado. Use Mesclar para reunir nomes do mesmo local.');
    }
    if (action === 'add') return keep([entryFor(label, true)]);
    if (!current) throw new Error('Local não encontrado.');
    return keep([{...current, label, aliases: [...new Set([...current.aliases, current.label])].filter(alias => alias !== label)}]);
  }
  if (!current) throw new Error('Local não encontrado.');
  if (action === 'toggle' && typeof active === 'boolean') return keep([{...current, active}]);
  if (action === 'merge') {
    const target = withObserved.entries.find(entry => entry.id === targetId);
    if (!target || target.id === current.id) throw new Error('Escolha um local de destino diferente.');
    const aliases = [...new Set([...target.aliases, current.label, ...current.aliases])].filter(alias => alias !== target.label);
    return keep([{...target, aliases}], [current.id]);
  }
  throw new Error('Alteração de local inválida.');
}
