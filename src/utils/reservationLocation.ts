import { DEFENSE_LOCATION_CATALOG } from '../constants/installation';
import type { ProcessData } from '../types';

export const CUSTOM_DEFENSE_LOCATION = '__OUTRO_LOCAL__';
export const DEFAULT_DEFENSE_LOCATIONS = DEFENSE_LOCATION_CATALOG.map(({ label }) => label);
export const MANAGED_DEFENSE_LOCATIONS = DEFENSE_LOCATION_CATALOG.filter(({ department }) => department).map(({ label }) => label);

export interface DefenseVenue {
  id: string;
  label: string;
  aliases: string[];
  active: boolean;
  department: boolean;
}

export interface DefenseLocationCatalog {
  revision: number;
  entries: DefenseVenue[];
}

export interface DefenseVenueMergeGroup {
  sourceIds: string[];
  targetId: string;
}

export type DefenseVenueChange =
  | { action: 'add'; label: string }
  | { action: 'edit'; id: string; label: string }
  | { action: 'toggle'; id: string; active: boolean }
  | { action: 'delete'; id: string }
  | { action: 'merge'; id: string; targetId: string }
  | ({ action: 'merge' } & DefenseVenueMergeGroup)
  | { action: 'merge-batch'; groups: DefenseVenueMergeGroup[] };

export const defenseLocationNameKey = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const locationsByAlias = new Map(DEFENSE_LOCATION_CATALOG.flatMap((location, index) =>
  [location.label, ...location.aliases].map(alias => [defenseLocationNameKey(alias), {...location, id: `venue-${index+1}`, active: true}] as const),
));

export function findDefenseVenue(value: string, venues?: readonly DefenseVenue[]): DefenseVenue | undefined {
  const key = defenseLocationNameKey(value);
  return venues
    ? venues.find(venue => defenseLocationNameKey(venue.label) === key || venue.aliases.some(alias => defenseLocationNameKey(alias) === key))
    : locationsByAlias.get(key);
}

export function knownDefenseLocation(value: string, venues?: readonly DefenseVenue[]): string | undefined {
  return findDefenseVenue(value, venues)?.label;
}

export function isManagedDefenseLocation(value: string, venues?: readonly DefenseVenue[]): boolean {
  return findDefenseVenue(value, venues)?.department === true;
}

export function defenseLocationKey(value: string, venues?: readonly DefenseVenue[]): string {
  return defenseLocationNameKey(knownDefenseLocation(value, venues) ?? value);
}

export function publishedDefenseLocations(configured: readonly string[] = [], venues?: readonly DefenseVenue[]): string[] {
  if (venues) return venues.filter(venue => venue.active).map(venue => venue.label);
  const locations = new Map(DEFAULT_DEFENSE_LOCATIONS.map(label => [defenseLocationNameKey(label), label]));
  for (const configuredName of configured) {
    const label = configuredName.trim();
    const key = defenseLocationKey(label);
    if (label && label !== CUSTOM_DEFENSE_LOCATION && !locations.has(key)) locations.set(key, label);
  }
  return [...locations.values()];
}

export function displayDefenseLocation(value: string, catalog?: DefenseLocationCatalog): string {
  return catalog ? knownDefenseLocation(value, catalog.entries) ?? value : value;
}

/** Use the current names for presentation while keeping the stored reservation and its history intact. */
export function processWithDefenseLocationNames<T extends Pick<ProcessData, 'defesa'>>(process: T, catalog?: DefenseLocationCatalog): T {
  if (!catalog) return process;
  const { local, alternateLocation } = process.defesa;
  const name = displayDefenseLocation(local, catalog);
  const alternate = alternateLocation && displayDefenseLocation(alternateLocation, catalog);
  return name === local && alternate === alternateLocation ? process
    : {...process, defesa:{...process.defesa,local:name,alternateLocation:alternate}};
}
