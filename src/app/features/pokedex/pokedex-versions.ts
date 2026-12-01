/**
 * What a selected game means for the data shown on a species page.
 *
 * `versionGroups` lists the dataset's version groups in order of preference: a
 * DLC comes before its base game so its own moves win, and the base game is the
 * fallback when the DLC has none. `generation` drives the type chart and which
 * abilities already exist.
 */
export interface GameVersion {
  readonly generation: number;
  readonly versionGroups: readonly string[];
}

const ALOLA_ISLANDS = ['melemele', 'akala', 'ulaula', 'poni'] as const;

const BASE_VERSIONS: Readonly<Record<string, GameVersion>> = {
  kanto: { generation: 1, versionGroups: ['red-blue', 'yellow', 'firered-leafgreen'] },
  'original-johto': { generation: 2, versionGroups: ['gold-silver', 'crystal'] },
  'updated-johto': { generation: 4, versionGroups: ['heartgold-soulsilver'] },
  hoenn: { generation: 3, versionGroups: ['ruby-sapphire', 'emerald'] },
  'updated-hoenn': { generation: 6, versionGroups: ['omega-ruby-alpha-sapphire'] },
  'original-sinnoh': { generation: 4, versionGroups: ['diamond-pearl'] },
  'extended-sinnoh': { generation: 4, versionGroups: ['platinum'] },
  'original-unova': { generation: 5, versionGroups: ['black-white'] },
  'updated-unova': { generation: 5, versionGroups: ['black-2-white-2'] },
  'kalos-central': { generation: 6, versionGroups: ['x-y'] },
  'kalos-coastal': { generation: 6, versionGroups: ['x-y'] },
  'kalos-mountain': { generation: 6, versionGroups: ['x-y'] },
  'original-alola': { generation: 7, versionGroups: ['sun-moon'] },
  'updated-alola': { generation: 7, versionGroups: ['ultra-sun-ultra-moon'] },
  'letsgo-kanto': { generation: 7, versionGroups: ['lets-go-pikachu-lets-go-eevee'] },
  galar: { generation: 8, versionGroups: ['sword-shield'] },
  'isle-of-armor': { generation: 8, versionGroups: ['the-isle-of-armor', 'sword-shield'] },
  'crown-tundra': { generation: 8, versionGroups: ['the-crown-tundra', 'sword-shield'] },
  hisui: { generation: 8, versionGroups: ['legends-arceus'] },
  paldea: { generation: 9, versionGroups: ['scarlet-violet'] },
  kitakami: { generation: 9, versionGroups: ['the-teal-mask', 'scarlet-violet'] },
  blueberry: { generation: 9, versionGroups: ['the-indigo-disk', 'scarlet-violet'] },
  'lumiose-city': { generation: 9, versionGroups: ['legends-za'] },
  hyperspace: { generation: 9, versionGroups: ['mega-dimension', 'legends-za'] },
  champions: { generation: 9, versionGroups: ['champions'] },
  // Strategy spin-off: no moves, encounters or abilities of the main series.
  'conquest-gallery': { generation: 5, versionGroups: [] },
};

/** Each Alola island has its own Pokédex but shares the games of the main Alola one. */
const ISLAND_VERSIONS: Readonly<Record<string, GameVersion>> = Object.fromEntries(
  ALOLA_ISLANDS.flatMap((island) => [
    [`original-${island}`, BASE_VERSIONS['original-alola']!],
    [`updated-${island}`, BASE_VERSIONS['updated-alola']!],
  ]),
);

const GAME_VERSIONS: Readonly<Record<string, GameVersion>> = {
  ...BASE_VERSIONS,
  ...ISLAND_VERSIONS,
};

/** Game a Pokédex slug stands for, or `null` for the national dex and unknown slugs. */
export function gameVersion(pokedex: string | null): GameVersion | null {
  return pokedex ? (GAME_VERSIONS[pokedex] ?? null) : null;
}

/** Hidden abilities appeared in generation 5. */
const HIDDEN_ABILITIES_GENERATION = 5;
/** Abilities appeared in generation 3. */
const ABILITIES_GENERATION = 3;

/** Whether an ability (and its hidden status) exists in a given generation. */
export function abilityExistsIn(
  ability: { readonly generationId: number; readonly isHidden: boolean },
  generation: number,
): boolean {
  if (generation < ABILITIES_GENERATION || ability.generationId > generation) {
    return false;
  }

  return !ability.isHidden || generation >= HIDDEN_ABILITIES_GENERATION;
}
