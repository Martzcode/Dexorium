import type { EncounterSummary } from '../catalog/catalog.models';

/** Where an encounter comes from, used to split the section into collapsible groups. */
export type EncounterCategory = 'wild' | 'fishing' | 'special' | 'raid';

export const ENCOUNTER_CATEGORIES: readonly EncounterCategory[] = [
  'wild',
  'fishing',
  'special',
  'raid',
];

const FISHING_METHODS = new Set([
  'old-rod',
  'good-rod',
  'super-rod',
  'super-rod-spots',
  'feebas-tile-fishing',
]);

const RAID_METHODS = new Set(['max-raid', 'dynamax-adventure']);

/** Gifts, trades, static or event encounters: not something you search for in the grass. */
const SPECIAL_METHODS = new Set([
  'gift',
  'gift-egg',
  'npc-trade',
  'static',
  'snag',
  'snag-rematch',
  'pokeflute',
  'devon-scope',
  'wailmer-pail',
  'squirt-bottle',
  'island-scan',
  'pokespot',
  'pokemon-ranger',
  'pokemon-channel-pal',
  'colosseum-bonus-disc-jpn',
  'colosseum-bonus-disc-us',
]);

/** Version groups from the oldest to the newest, so versions read in release order. */
export const VERSION_GROUP_ORDER: readonly string[] = [
  'red-green-japan',
  'blue-japan',
  'red-blue',
  'yellow',
  'gold-silver',
  'crystal',
  'ruby-sapphire',
  'emerald',
  'firered-leafgreen',
  'colosseum',
  'xd',
  'diamond-pearl',
  'platinum',
  'heartgold-soulsilver',
  'black-white',
  'black-2-white-2',
  'x-y',
  'omega-ruby-alpha-sapphire',
  'sun-moon',
  'ultra-sun-ultra-moon',
  'lets-go-pikachu-lets-go-eevee',
  'sword-shield',
  'the-isle-of-armor',
  'the-crown-tundra',
  'brilliant-diamond-shining-pearl',
  'legends-arceus',
  'scarlet-violet',
  'the-teal-mask',
  'the-indigo-disk',
  'legends-za',
  'mega-dimension',
  'champions',
];

export interface EncounterVersion {
  readonly slug: string;
  readonly name: string;
}

/** One line of the section: a place, a way to meet the Pokémon there, and the games where it applies. */
export interface EncounterRow {
  readonly id: string;
  readonly locationId: number;
  readonly locationName: string;
  readonly methodSlug: string;
  readonly methodName: string;
  readonly minLevel: number;
  readonly maxLevel: number;
  /** Percentage of encounters at this place with these conditions. */
  readonly chance: number;
  readonly conditions: readonly string[];
  readonly versions: readonly EncounterVersion[];
}

export interface EncounterCategoryGroup {
  readonly category: EncounterCategory;
  readonly rows: readonly EncounterRow[];
  readonly locationCount: number;
}

export function categoryOf(methodSlug: string): EncounterCategory {
  if (FISHING_METHODS.has(methodSlug)) return 'fishing';
  if (RAID_METHODS.has(methodSlug)) return 'raid';
  if (SPECIAL_METHODS.has(methodSlug)) return 'special';
  return 'wild';
}

interface Slot {
  readonly versionSlug: string;
  readonly versionName: string;
  readonly versionGroupSlug: string;
  readonly locationId: number;
  readonly locationName: string;
  readonly methodSlug: string;
  readonly methodName: string;
  readonly conditions: readonly string[];
  minLevel: number;
  maxLevel: number;
  chance: number;
}

/**
 * Turns the raw encounter list (one row per level slot, area and game) into
 * readable rows.
 *
 * 1. Level slots of the same area, game and conditions are merged: levels form
 *    a range and chances add up.
 * 2. Areas of the same place are merged: the best chance wins, since areas are
 *    alternatives, not parts of one roll.
 * 3. Games that give the same result share one row, so Sword and Shield only
 *    split when they actually differ.
 */
export function groupEncounters(
  entries: readonly EncounterSummary[],
): readonly EncounterCategoryGroup[] {
  const areas = new Map<string, Slot & { area: string }>();

  for (const entry of entries) {
    const conditions = [...entry.conditions].sort();
    const key = [
      entry.versionSlug,
      entry.locationId,
      entry.locationAreaSlug,
      entry.methodSlug,
      conditions.join('|'),
    ].join('~');

    const existing = areas.get(key);
    if (existing) {
      existing.minLevel = Math.min(existing.minLevel, entry.minLevel);
      existing.maxLevel = Math.max(existing.maxLevel, entry.maxLevel);
      existing.chance = Math.min(100, existing.chance + entry.chance);
    } else {
      areas.set(key, {
        versionSlug: entry.versionSlug,
        versionName: entry.versionName,
        versionGroupSlug: entry.versionGroupSlug,
        locationId: entry.locationId,
        locationName: entry.locationName,
        methodSlug: entry.methodSlug,
        methodName: entry.methodName,
        conditions,
        minLevel: entry.minLevel,
        maxLevel: entry.maxLevel,
        chance: Math.min(100, entry.chance),
        area: entry.locationAreaSlug,
      });
    }
  }

  const places = new Map<string, Slot>();

  for (const slot of areas.values()) {
    const key = [
      slot.versionSlug,
      slot.locationId,
      slot.methodSlug,
      slot.conditions.join('|'),
    ].join('~');

    const existing = places.get(key);
    if (existing) {
      existing.minLevel = Math.min(existing.minLevel, slot.minLevel);
      existing.maxLevel = Math.max(existing.maxLevel, slot.maxLevel);
      existing.chance = Math.max(existing.chance, slot.chance);
    } else {
      places.set(key, { ...slot });
    }
  }

  const rows = new Map<
    string,
    { slot: Slot; versions: Map<string, EncounterVersion & { order: number }> }
  >();

  for (const slot of places.values()) {
    const key = [
      slot.locationId,
      slot.methodSlug,
      slot.conditions.join('|'),
      slot.minLevel,
      slot.maxLevel,
      slot.chance,
    ].join('~');

    let row = rows.get(key);
    if (!row) {
      row = { slot, versions: new Map() };
      rows.set(key, row);
    }

    const order = VERSION_GROUP_ORDER.indexOf(slot.versionGroupSlug);
    row.versions.set(slot.versionSlug, {
      slug: slot.versionSlug,
      name: slot.versionName,
      order: order < 0 ? VERSION_GROUP_ORDER.length : order,
    });
  }

  const byCategory = new Map<EncounterCategory, EncounterRow[]>();

  for (const [key, { slot, versions }] of rows) {
    const category = categoryOf(slot.methodSlug);
    const list = byCategory.get(category) ?? [];

    list.push({
      id: key,
      locationId: slot.locationId,
      locationName: slot.locationName,
      methodSlug: slot.methodSlug,
      methodName: slot.methodName,
      minLevel: slot.minLevel,
      maxLevel: slot.maxLevel,
      chance: slot.chance,
      conditions: slot.conditions,
      versions: [...versions.values()]
        .sort((left, right) => left.order - right.order || left.name.localeCompare(right.name))
        .map(({ slug, name }) => ({ slug, name })),
    });
    byCategory.set(category, list);
  }

  return ENCOUNTER_CATEGORIES.flatMap((category) => {
    const list = byCategory.get(category);
    if (!list) {
      return [];
    }

    list.sort(
      (left, right) =>
        left.locationName.localeCompare(right.locationName, undefined, { sensitivity: 'base' }) ||
        left.methodName.localeCompare(right.methodName, undefined, { sensitivity: 'base' }) ||
        right.chance - left.chance,
    );

    return [
      {
        category,
        rows: list,
        locationCount: new Set(list.map((row) => row.locationId)).size,
      },
    ];
  });
}

/** `5` for a single level, `5–12` for a range. */
export function formatLevels(min: number, max: number): string {
  return min === max ? String(min) : `${min}–${max}`;
}
