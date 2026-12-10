import type {
  SortCriterion,
  SpeciesFlags,
  SpeciesSortField,
  SpeciesStat,
  StatRange,
  TypeMatchMode,
} from './pokedex.models';
import { parseStatBound } from './pokedex-filter-input';

export type PokedexViewKey = 'grid' | 'list' | 'table';

/** Everything the Pokédex list keeps in the address bar. */
export interface PokedexUrlState {
  readonly search: string;
  readonly types: readonly string[];
  readonly typeMatch: TypeMatchMode;
  readonly eggGroups: readonly string[];
  readonly abilities: readonly string[];
  readonly moveLearned: string | null;
  readonly generations: readonly number[];
  readonly statRanges: readonly StatRange[];
  readonly flags: SpeciesFlags;
  readonly favoritesOnly: boolean;
  readonly pokedex: string | null;
  readonly sort: readonly SortCriterion[];
  readonly view: PokedexViewKey;
}

const FLAG_KEYS: readonly (keyof SpeciesFlags)[] = ['legendary', 'mythical', 'baby', 'ultraBeast'];
const SORT_FIELDS: readonly SpeciesSortField[] = [
  'dexNumber',
  'name',
  'bst',
  'hp',
  'attack',
  'defense',
  'spAtk',
  'spDef',
  'speed',
];
const STATS: readonly SpeciesStat[] = ['hp', 'attack', 'defense', 'spAtk', 'spDef', 'speed', 'bst'];
const TYPE_MATCHES: readonly TypeMatchMode[] = ['any', 'exact', 'mono'];
const VIEWS: readonly PokedexViewKey[] = ['grid', 'list', 'table'];

/**
 * Serializes the list state into short query parameters. Defaults are omitted
 * so an untouched list keeps a clean `/pokedex` address.
 */
export function toQueryParams(state: PokedexUrlState): Record<string, string> {
  const params: Record<string, string> = {};

  if (state.search.trim()) params['q'] = state.search.trim();
  if (state.types.length) params['types'] = state.types.join(',');
  if (state.typeMatch !== 'any') params['match'] = state.typeMatch;
  if (state.eggGroups.length) params['egg'] = state.eggGroups.join(',');
  if (state.abilities.length) params['abilities'] = state.abilities.join(',');
  if (state.moveLearned) params['move'] = state.moveLearned;
  if (state.generations.length) params['gens'] = state.generations.join(',');
  if (state.statRanges.length) {
    params['stats'] = state.statRanges
      .map((range) => `${range.stat}:${range.min ?? ''}:${range.max ?? ''}`)
      .join(',');
  }

  const flags = FLAG_KEYS.filter((key) => state.flags[key]);
  if (flags.length) params['flags'] = flags.join(',');
  if (state.favoritesOnly) params['fav'] = '1';
  if (state.pokedex) params['dex'] = state.pokedex;
  if (state.sort.length) {
    params['sort'] = state.sort.map((entry) => `${entry.field}:${entry.direction}`).join(',');
  }
  if (state.view !== 'grid') params['view'] = state.view;

  return params;
}

/** Parses query parameters back into list state; unknown or malformed values are ignored. */
export function fromQueryParams(get: (key: string) => string | null): PokedexUrlState {
  const list = (key: string): string[] =>
    (get(key) ?? '')
      .split(',')
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0);

  const typeMatch = get('match');
  const view = get('view');
  const flagSet = new Set(list('flags'));

  return {
    search: get('q')?.trim() ?? '',
    types: list('types'),
    typeMatch: TYPE_MATCHES.find((mode) => mode === typeMatch) ?? 'any',
    eggGroups: list('egg'),
    abilities: list('abilities'),
    moveLearned: get('move')?.trim().toLowerCase() || null,
    generations: list('gens')
      .map(Number)
      .filter((value) => Number.isInteger(value) && value >= 1 && value <= 9),
    statRanges: parseStatRanges(get('stats') ?? ''),
    flags: {
      legendary: flagSet.has('legendary'),
      mythical: flagSet.has('mythical'),
      baby: flagSet.has('baby'),
      ultraBeast: flagSet.has('ultrabeast'),
    },
    favoritesOnly: get('fav') === '1',
    pokedex: get('dex')?.trim().toLowerCase() || null,
    sort: parseSort(get('sort') ?? ''),
    view: VIEWS.find((entry) => entry === view) ?? 'grid',
  };
}

function parseStatRanges(raw: string): StatRange[] {
  const ranges: StatRange[] = [];

  for (const chunk of raw.split(',')) {
    const [stat, min, max] = chunk.split(':');
    const known = STATS.find((entry) => entry === stat);
    const lower = parseStatBound(min);
    const upper = parseStatBound(max);

    // A bound the backend cannot take (negative, fractional, huge) drops the whole range.
    if (!known || lower === undefined || upper === undefined) continue;
    if (lower === null && upper === null) continue;

    ranges.push({ stat: known, min: lower, max: upper });
  }

  return ranges;
}

function parseSort(raw: string): SortCriterion[] {
  const criteria: SortCriterion[] = [];

  for (const chunk of raw.split(',')) {
    const [field, direction] = chunk.split(':');
    const known = SORT_FIELDS.find((entry) => entry === field);

    if (known && (direction === 'asc' || direction === 'desc')) {
      criteria.push({ field: known, direction });
    }
  }

  return criteria.slice(0, 3);
}
