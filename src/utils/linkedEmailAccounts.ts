import type { AuthorizedStudent } from '../types';
import { normalizeEmail } from './formatters';

export function accessEntryKey(entry: AuthorizedStudent): string {
  return JSON.stringify([entry.id, normalizeEmail(entry.email)]);
}

export function accessGroupKey(entry: AuthorizedStudent): string {
  return entry.linkedEmailGroup ? `group:${entry.linkedEmailGroup}` : `entry:${accessEntryKey(entry)}`;
}

export function groupAccessEntries(entries: AuthorizedStudent[]): AuthorizedStudent[][] {
  const groups = new Map<string, AuthorizedStudent[]>();
  for (const entry of entries) {
    const key = accessGroupKey(entry);
    const group = groups.get(key) ?? [];
    const existing = group.findIndex(candidate => accessEntryKey(candidate) === accessEntryKey(entry));
    if (existing < 0) group.push(entry);
    else if (entry.active && !group[existing].active) group[existing] = entry;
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
