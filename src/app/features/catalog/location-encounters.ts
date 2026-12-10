import { VERSION_GROUP_ORDER, type EncounterVersion } from '../pokedex/encounter-groups';
import type { EncounterSummary } from './catalog.models';

/** One way to meet a species in a place: where, how, under which conditions, at which levels. */
export interface LocationEncounterDetail {
  readonly id: string;
  readonly areaSlug: string;
  readonly methodSlug: string;
  readonly methodName: string;
  readonly conditions: readonly string[];
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly chance: number;
  readonly versions: readonly EncounterVersion[];
}

export interface EncounterMethod {
  readonly slug: string;
  readonly name: string;
}

/** Everything a place offers for one species, summarised and with its detail rows. */
export interface LocationSpeciesGroup {
  readonly speciesId: number;
  readonly speciesSlug: string;
  readonly speciesName: string;
  readonly minLevel: number;
  readonly maxLevel: number;
  /** Best chance among the ways to meet it, since the rows are alternatives. */
  readonly bestChance: number;
  readonly methods: readonly EncounterMethod[];
  readonly versions: readonly EncounterVersion[];
  readonly details: readonly LocationEncounterDetail[];
}

export type SpeciesSort = 'name' | 'chance' | 'level';

export interface EncounterFilters {
  readonly versionSlug: string | null;
  readonly methodSlug: string | null;
  readonly areaSlug: string | null;
  readonly search: string;
}

export const NO_FILTERS: EncounterFilters = {
  versionSlug: null,
  methodSlug: null,
  areaSlug: null,
  search: '',
};

/** Lower-cases and strips accents so "eevee" finds "Évoli" and the other way round. */
export function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

export function humanize(slug: string): string {
  const text = slug.replaceAll('-', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * Readable name of an area, or `null` for the main one.
 *
 * Area slugs repeat the place they belong to (`kalos-route-2-area`), so the prefix and the
 * generic `area` word are dropped; floors such as `8f` or `b1f` keep their capitals.
 */
export function areaLabel(areaSlug: string, locationSlug: string): string | null {
  let rest = areaSlug;
  if (areaSlug === locationSlug) {
    rest = '';
  } else if (areaSlug.startsWith(`${locationSlug}-`)) {
    rest = areaSlug.slice(locationSlug.length + 1);
  }

  const tokens = rest
    .split('-')
    .filter((token) => token !== '' && token !== 'area')
    .map((token) => (/^b?\d+f$/.test(token) ? token.toUpperCase() : token));

  if (tokens.length === 0) {
    return null;
  }

  const text = tokens.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function versionOrder(slug: string): number {
  return VERSION_GROUP_ORDER.indexOf(slug);
}

function sortVersions(
  versions: Iterable<EncounterVersion & { readonly order: number }>,
): EncounterVersion[] {
  return [...versions]
    .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name))
    .map(({ slug, name }) => ({ slug, name }));
}

/** Games that appear in the encounters, from the oldest to the newest. */
export function listVersions(entries: readonly EncounterSummary[]): readonly EncounterVersion[] {
  const versions = new Map<string, EncounterVersion & { order: number }>();

  for (const entry of entries) {
    if (!versions.has(entry.versionSlug)) {
      const order = versionOrder(entry.versionGroupSlug);
      versions.set(entry.versionSlug, {
        slug: entry.versionSlug,
        name: entry.versionName,
        order: order < 0 ? VERSION_GROUP_ORDER.length : order,
      });
    }
  }

  return sortVersions(versions.values());
}

/** Methods that appear in the encounters, most frequent first. */
export function listMethods(
  entries: readonly EncounterSummary[],
): readonly (EncounterMethod & { readonly count: number })[] {
  const methods = new Map<string, EncounterMethod & { count: number }>();

  for (const entry of entries) {
    const existing = methods.get(entry.methodSlug);
    if (existing) {
      existing.count += 1;
    } else {
      methods.set(entry.methodSlug, {
        slug: entry.methodSlug,
        name: entry.methodName,
        count: 1,
      });
    }
  }

  return [...methods.values()].sort(
    (left, right) => right.count - left.count || left.name.localeCompare(right.name),
  );
}

export function filterEncounters(
  entries: readonly EncounterSummary[],
  filters: EncounterFilters,
): readonly EncounterSummary[] {
  const search = normalizeText(filters.search);

  return entries.filter(
    (entry) =>
      (filters.versionSlug === null || entry.versionSlug === filters.versionSlug) &&
      (filters.methodSlug === null || entry.methodSlug === filters.methodSlug) &&
      (filters.areaSlug === null || entry.locationAreaSlug === filters.areaSlug) &&
      (search === '' ||
        normalizeText(entry.speciesName).includes(search) ||
        entry.speciesSlug.includes(search)),
  );
}

interface Slot {
  readonly speciesId: number;
  readonly speciesSlug: string;
  readonly speciesName: string;
  readonly versionSlug: string;
  readonly versionName: string;
  readonly versionGroupSlug: string;
  readonly areaSlug: string;
  readonly methodSlug: string;
  readonly methodName: string;
  readonly conditions: readonly string[];
  minLevel: number;
  maxLevel: number;
  chance: number;
}

/**
 * Turns the raw rows (one per level slot, game and area) into one group per species.
 *
 * 1. Level slots of the same species, game, area, method and conditions are merged: levels form
 *    a range and chances add up.
 * 2. Games that give the same result share one detail row.
 * 3. A species summarises its detail rows: overall level range, best chance, all methods.
 */
export function groupBySpecies(entries: readonly EncounterSummary[]): LocationSpeciesGroup[] {
  const slots = new Map<string, Slot>();

  for (const entry of entries) {
    const conditions = [...entry.conditions].sort();
    const key = [
      entry.speciesId,
      entry.versionSlug,
      entry.locationAreaSlug,
      entry.methodSlug,
      conditions.join('|'),
    ].join('~');

    const existing = slots.get(key);
    if (existing) {
      existing.minLevel = Math.min(existing.minLevel, entry.minLevel);
      existing.maxLevel = Math.max(existing.maxLevel, entry.maxLevel);
      existing.chance = Math.min(100, existing.chance + entry.chance);
    } else {
      slots.set(key, {
        speciesId: entry.speciesId,
        speciesSlug: entry.speciesSlug,
        speciesName: entry.speciesName,
        versionSlug: entry.versionSlug,
        versionName: entry.versionName,
        versionGroupSlug: entry.versionGroupSlug,
        areaSlug: entry.locationAreaSlug,
        methodSlug: entry.methodSlug,
        methodName: entry.methodName,
        conditions,
        minLevel: entry.minLevel,
        maxLevel: entry.maxLevel,
        chance: Math.min(100, entry.chance),
      });
    }
  }

  const details = new Map<
    string,
    {
      slot: Slot;
      versions: Map<string, EncounterVersion & { order: number }>;
    }
  >();

  for (const slot of slots.values()) {
    const key = [
      slot.speciesId,
      slot.areaSlug,
      slot.methodSlug,
      slot.conditions.join('|'),
      slot.minLevel,
      slot.maxLevel,
      slot.chance,
    ].join('~');

    let detail = details.get(key);
    if (!detail) {
      detail = { slot, versions: new Map() };
      details.set(key, detail);
    }

    const order = versionOrder(slot.versionGroupSlug);
    detail.versions.set(slot.versionSlug, {
      slug: slot.versionSlug,
      name: slot.versionName,
      order: order < 0 ? VERSION_GROUP_ORDER.length : order,
    });
  }

  const bySpecies = new Map<
    number,
    {
      slot: Slot;
      rows: LocationEncounterDetail[];
      versions: Map<string, EncounterVersion & { order: number }>;
    }
  >();

  for (const [key, { slot, versions }] of details) {
    let species = bySpecies.get(slot.speciesId);
    if (!species) {
      species = { slot, rows: [], versions: new Map() };
      bySpecies.set(slot.speciesId, species);
    }

    for (const [versionSlug, version] of versions) {
      species.versions.set(versionSlug, version);
    }

    species.rows.push({
      id: key,
      areaSlug: slot.areaSlug,
      methodSlug: slot.methodSlug,
      methodName: slot.methodName,
      conditions: slot.conditions,
      minLevel: slot.minLevel,
      maxLevel: slot.maxLevel,
      chance: slot.chance,
      versions: sortVersions(versions.values()),
    });
  }

  return [...bySpecies.values()].map(({ slot, rows, versions }) => {
    rows.sort(
      (left, right) =>
        right.chance - left.chance ||
        left.methodName.localeCompare(right.methodName) ||
        left.areaSlug.localeCompare(right.areaSlug),
    );

    const methods = new Map<string, EncounterMethod>();
    for (const row of rows) {
      methods.set(row.methodSlug, { slug: row.methodSlug, name: row.methodName });
    }

    return {
      speciesId: slot.speciesId,
      speciesSlug: slot.speciesSlug,
      speciesName: slot.speciesName,
      minLevel: Math.min(...rows.map((row) => row.minLevel)),
      maxLevel: Math.max(...rows.map((row) => row.maxLevel)),
      bestChance: Math.max(...rows.map((row) => row.chance)),
      methods: [...methods.values()],
      versions: sortVersions(versions.values()),
      details: rows,
    };
  });
}

export function sortGroups(
  groups: readonly LocationSpeciesGroup[],
  sort: SpeciesSort,
): LocationSpeciesGroup[] {
  const byName = (left: LocationSpeciesGroup, right: LocationSpeciesGroup) =>
    left.speciesName.localeCompare(right.speciesName, undefined, { sensitivity: 'base' });

  return [...groups].sort((left, right) => {
    switch (sort) {
      case 'chance':
        return right.bestChance - left.bestChance || byName(left, right);
      case 'level':
        return left.minLevel - right.minLevel || byName(left, right);
      default:
        return byName(left, right);
    }
  });
}
