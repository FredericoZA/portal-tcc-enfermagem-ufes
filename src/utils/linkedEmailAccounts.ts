import type { AuthorizedStudent } from '../types';

export function groupAccessEntries(entries: AuthorizedStudent[]): AuthorizedStudent[][] {
  const groups = new Map<string, AuthorizedStudent[]>();
  for (const entry of entries) {
    const key = entry.linkedEmailGroup ? `group:${entry.linkedEmailGroup}` : `entry:${entry.id}`;
    const group = groups.get(key) ?? [];
    group.push(entry);
    groups.set(key, group);
  }
  return [...groups.values()].map(group => group.sort((first, second) =>
    Number(second.active) - Number(first.active)
    || Number(Boolean(first.linkedLoginOnly)) - Number(Boolean(second.linkedLoginOnly))
    || Number(/@(?:edu\.)?ufes\.br$/i.test(second.email)) - Number(/@(?:edu\.)?ufes\.br$/i.test(first.email))
    || first.email.localeCompare(second.email, 'pt-BR')
  ));
}

export function duplicateAccessNames(groups: AuthorizedStudent[][]) {
  const candidates = new Map<string, AuthorizedStudent[][]>();
  for (const group of groups) {
    const entry = group[0];
    if (!entry.active || entry.linkedLoginOnly) continue;
    const name = entry.nome.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('pt-BR').trim().replace(/\s+/g, ' ');
    if (!name) continue;
    const matches = candidates.get(name) ?? [];
    matches.push(group);
    candidates.set(name, matches);
  }
  return [...candidates.values()].filter(matches => matches.length > 1);
}
