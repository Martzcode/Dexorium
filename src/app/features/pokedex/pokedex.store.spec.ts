import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import type {
  PokedexSummary,
  SpeciesListQuery,
  SpeciesPage,
  SpeciesSummary,
} from './pokedex.models';
import { PokedexService } from './pokedex.service';
import { PokedexStore } from './pokedex.store';

const TOTAL = 300;

function species(number: number): SpeciesSummary {
  return {
    id: number,
    nationalDexNumber: number,
    slug: `species-${number}`,
    name: `Species ${number}`,
    types: ['normal'],
    stats: { hp: 1, attack: 1, defense: 1, spAtk: 1, spDef: 1, speed: 1 },
    bst: 6,
  };
}

/** Serves a fake dataset of `TOTAL` species and records every query it receives. */
class FakePokedexService {
  readonly queries: SpeciesListQuery[] = [];
  pokedexes: readonly PokedexSummary[] = [
    { slug: 'national', regionSlug: null, entryCount: TOTAL },
    { slug: 'paldea', regionSlug: 'paldea', entryCount: 10 },
  ];

  async list(query: SpeciesListQuery): Promise<SpeciesPage> {
    this.queries.push(query);
    const first = query.offset + 1;
    const last = Math.min(query.offset + query.limit, TOTAL);
    const items = Array.from({ length: Math.max(0, last - first + 1) }, (_, index) =>
      species(first + index),
    );

    return { items, total: TOTAL, offset: query.offset, limit: query.limit };
  }

  async listPokedexes(): Promise<readonly PokedexSummary[]> {
    return this.pokedexes;
  }
}

describe('PokedexStore', () => {
  let service: FakePokedexService;
  let store: PokedexStore;

  /** Lets the debounced first load run. */
  const settle = (ms = 20) => new Promise<void>((resolve) => setTimeout(resolve, ms));

  beforeEach(async () => {
    service = new FakePokedexService();
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: PokedexService, useValue: service }],
    });
    store = TestBed.inject(PokedexStore);
    store.setLanguage('en');
    await settle();
  });

  it('loads the first page only', () => {
    expect(store.items().length).toBe(store.pageSize);
    expect(store.total()).toBe(TOTAL);
    expect(store.hasMore()).toBeTrue();
  });

  it('appends the next page instead of replacing the list', async () => {
    await store.loadMore();

    expect(store.items().length).toBe(store.pageSize * 2);
    expect(store.items()[store.pageSize]?.nationalDexNumber).toBe(store.pageSize + 1);
    expect(service.queries.at(-1)?.offset).toBe(store.pageSize);
  });

  it('stops loading once everything is shown', async () => {
    await store.loadMore();
    await store.loadMore();
    await store.loadMore();

    expect(store.items().length).toBe(TOTAL);
    expect(store.hasMore()).toBeFalse();
  });

  it('keeps the list when a filter restarts it from page one', async () => {
    await store.loadMore();
    store.toggleType('fire');
    await settle();

    expect(store.items().length).toBe(store.pageSize);
    expect(store.page()).toBe(1);
    expect(service.queries.at(-1)?.types).toEqual(['fire']);
  });

  it('scopes the query to a regional pokedex', async () => {
    store.setPokedex('paldea');
    await settle();

    expect(service.queries.at(-1)?.pokedex).toBe('paldea');
    expect(store.hasFilters()).toBeTrue();
  });

  it('counts only the filters held by the filter panel', async () => {
    expect(store.activeFilterCount()).toBe(0);

    store.toggleType('fire');
    store.toggleGeneration(2);
    store.toggleFlag('legendary');
    store.setMoveLearned('flamethrower');
    store.setStatRange('speed', 90, null);
    // Favourites and the Pokédex scope have their own toolbar controls.
    store.toggleFavoritesOnly();
    store.setPokedex('paldea');

    expect(store.activeFilterCount()).toBe(5);

    store.clearFilters();
    expect(store.activeFilterCount()).toBe(0);
    expect(store.hasFilters()).toBeFalse();
  });

  it('hides the national pokedex from the scope picker', async () => {
    await store.loadPokedexes();

    expect(store.pokedexes().map((entry) => entry.slug)).toEqual(['paldea']);
  });

  it('strips a leading # from the search term sent to the backend', async () => {
    store.setSearch('#150');
    await settle(200);

    expect(service.queries.at(-1)?.search).toBe('150');
  });

  it('adopts the filters of the address bar and ignores an identical one', async () => {
    const params = { types: 'fire', dex: 'paldea' } as Record<string, string>;
    store.applyQueryParams((key) => params[key] ?? null);
    await settle();

    expect(store.types()).toEqual(['fire']);
    expect(store.pokedex()).toBe('paldea');

    const calls = service.queries.length;
    store.applyQueryParams((key) => params[key] ?? null);
    await settle();

    expect(service.queries.length).toBe(calls);
  });
});
