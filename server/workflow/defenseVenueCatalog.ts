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
  referencedLocations: readonly string[] = [],
): DefenseLocationCatalog {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Informe a alteração do local.');
  const { action, id, sourceIds, targetId, label: rawLabel, active } = input as Record<string, unknown>;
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
  if (action === 'merge' || action === 'merge-batch') {
    if (action === 'merge' && sourceIds !== undefined && id !== undefined) {
      throw new Error('Informe apenas uma seleção de locais.');
    }
    const groups: unknown = action === 'merge' ? [{sourceIds: sourceIds ?? [id], targetId}] : (input as Record<string, unknown>).groups;
    if (!Array.isArray(groups) || !groups.length || groups.length > Math.floor(withObserved.entries.length / 2)) {
      throw new Error('Selecione os grupos de locais para mesclar.');
    }
    const entriesById = new Map(withObserved.entries.map(entry => [entry.id, entry]));
    const affectedIds = new Set<string>();
    const targets = groups.map(group => {
      const ids: unknown = group?.sourceIds;
      if (!Array.isArray(ids) || !ids.length || ids.some(value => typeof value !== 'string' || !value)
        || new Set(ids).size !== ids.length) throw new Error('Selecione ao menos um local válido para vincular.');
      const target = entriesById.get(group?.targetId);
      if (!target || ids.includes(target.id)) throw new Error('Escolha um destino diferente dos locais selecionados.');
      const groupIds = [target.id, ...ids];
      if (groupIds.some(value => affectedIds.has(value))) throw new Error('Cada local só pode participar de um grupo por vez.');
      groupIds.forEach(value => affectedIds.add(value));
      const sources = ids.map(value => entriesById.get(value));
      if (sources.some(entry => !entry)) throw new Error('Um dos locais selecionados mudou. Atualize a lista antes de vincular.');
      const aliases = [...new Set([...target.aliases, ...sources.flatMap(source => source ? [source.label, ...source.aliases] : [])])]
        .filter(alias => alias !== target.label);
      return {...target, aliases};
    });
    return keep(targets, [...affectedIds]);
  }
  if (!current) throw new Error('Local não encontrado.');
  if (action === 'toggle' && typeof active === 'boolean') return keep([{...current, active}]);
  if (action === 'delete') {
    const names = new Set([current.label, ...current.aliases].map(defenseLocationNameKey));
    if (!catalog.entries.some(entry => entry.id === current.id) || referencedLocations.some(name => names.has(defenseLocationNameKey(name)))) {
      throw new Error('Este local aparece no cadastro ou no histórico de um TCC. Desative o local ou vincule o nome a outro local.');
    }
    return keep([], [current.id]);
  }
  throw new Error('Alteração de local inválida.');
}
