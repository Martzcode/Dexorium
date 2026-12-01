import { EMPTY_FLAGS } from './pokedex.models';
import { type PokedexUrlState, fromQueryParams, toQueryParams } from './pokedex-url';

const EMPTY: PokedexUrlState = {
  search: '',
  types: [],
  typeMatch: 'any',
  eggGroups: [],
  abilities: [],
  moveLearned: null,
  generations: [],
  statRanges: [],
  flags: EMPTY_FLAGS,
  favoritesOnly: false,
  pokedex: null,
  sort: [],
  view: 'grid',
};

function parse(params: Record<string, string>): PokedexUrlState {
  return fromQueryParams((key) => params[key] ?? null);
}

describe('pokedex url state', () => {
  it('keeps an untouched list out of the address bar', () => {
    expect(toQueryParams(EMPTY)).toEqual({});
  });

  it('round-trips a fully populated state', () => {
    const state: PokedexUrlState = {
      search: 'dracaufeu',
      types: ['fire', 'flying'],
      typeMatch: 'exact',
      eggGroups: ['dragon'],
      abilities: ['blaze'],
      moveLearned: 'flamethrower',
      generations: [1, 6],
      statRanges: [
        { stat: 'bst', min: 500, max: null },
        { stat: 'speed', min: null, max: 90 },
      ],
      flags: { ...EMPTY_FLAGS, legendary: true, ultraBeast: true },
      favoritesOnly: true,
      pokedex: 'paldea',
      sort: [{ field: 'bst', direction: 'desc' }],
      view: 'table',
    };

    expect(parse(toQueryParams(state))).toEqual(state);
  });

  it('ignores malformed values instead of throwing', () => {
    const state = parse({
      match: 'weird',
      view: 'cards',
      gens: '0,3,12,x',
      stats: 'hp:abc:,unknown:1:2,speed::',
      sort: 'bst:sideways,name:asc',
    });

    expect(state.typeMatch).toBe('any');
    expect(state.view).toBe('grid');
    expect(state.generations).toEqual([3]);
    expect(state.statRanges).toEqual([]);
    expect(state.sort).toEqual([{ field: 'name', direction: 'asc' }]);
  });

  it('lowercases slugs coming from a hand-written link', () => {
    const state = parse({ types: 'Fire, WATER', dex: 'Paldea' });

    expect(state.types).toEqual(['fire', 'water']);
    expect(state.pokedex).toBe('paldea');
  });
});
