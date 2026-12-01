import { Injectable, computed, inject, signal } from '@angular/core';

import {
  EMPTY_FLAGS,
  type PokedexSummary,
  type SortCriterion,
  type SpeciesFlags,
  type SpeciesListQuery,
  type SpeciesSortField,
  type SpeciesStat,
  type SpeciesSummary,
  type StatRange,
  type TypeMatchMode,
} from './pokedex.models';
import { PokedexService } from './pokedex.service';
import { type PokedexUrlState, fromQueryParams, toQueryParams } from './pokedex-url';

export type PokedexView = 'grid' | 'list' | 'table';

const PAGE_SIZE = 120;
const SEARCH_DEBOUNCE_MS = 120;

/**
 * Signal store backing the Pokédex list.
 *
 * It owns the filters and the loaded items. The list grows page by page
 * ("infinite scroll"): every filter mutation drops back to a single page and
 * schedules a debounced reload so rapid typing does not flood the IPC boundary.
 */
@Injectable({ providedIn: 'root' })
export class PokedexStore {
  private readonly service = inject(PokedexService);

  readonly search = signal('');
  readonly types = signal<readonly string[]>([]);
  readonly typeMatch = signal<TypeMatchMode>('any');
  readonly eggGroups = signal<readonly string[]>([]);
  readonly abilities = signal<readonly string[]>([]);
  readonly moveLearned = signal<string | null>(null);
  readonly generations = signal<readonly number[]>([]);
  readonly statRanges = signal<readonly StatRange[]>([]);
  readonly flags = signal<SpeciesFlags>(EMPTY_FLAGS);
  readonly favoritesOnly = signal(false);
  /** Regional or game Pokédex scope; `null` browses the national dex. */
  readonly pokedex = signal<string | null>(null);
  readonly sort = signal<readonly SortCriterion[]>([]);
  readonly view = signal<PokedexView>('grid');

  readonly pokedexes = signal<readonly PokedexSummary[]>([]);

  readonly items = signal<readonly SpeciesSummary[]>([]);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly loadingMore = signal(false);
  readonly error = signal(false);

  /** Index of the first visible item, restored when the user comes back from a detail page. */
  readonly scrollIndex = signal(0);
  /** Incremented whenever the list restarts from its first page. */
  readonly resetToken = signal(0);

  readonly pageSize = PAGE_SIZE;
  /** Number of pages loaded so far. */
  readonly page = signal(1);
  readonly hasMore = computed(() => this.items().length < this.total());
  readonly hasFilters = computed(
    () =>
      this.search().trim().length > 0 ||
      this.types().length > 0 ||
      this.eggGroups().length > 0 ||
      this.abilities().length > 0 ||
      this.moveLearned() !== null ||
      this.generations().length > 0 ||
      this.statRanges().length > 0 ||
      this.flags().legendary ||
      this.flags().mythical ||
      this.flags().baby ||
      this.flags().ultraBeast ||
      this.favoritesOnly() ||
      this.pokedex() !== null,
  );

  /**
   * Number of filters held by the filter panel. Favourites and the Pokédex scope
   * have their own toolbar controls, so they are not counted here.
   */
  readonly activeFilterCount = computed(() => {
    const flags = this.flags();

    return (
      this.types().length +
      this.eggGroups().length +
      this.abilities().length +
      (this.moveLearned() !== null ? 1 : 0) +
      this.generations().length +
      this.statRanges().length +
      [flags.legendary, flags.mythical, flags.baby, flags.ultraBeast].filter(Boolean).length
    );
  });

  /** Current list state as query parameters, mirrored into the address bar. */
  readonly queryParams = computed(() => toQueryParams(this.urlState()));

  private readonly urlState = computed<PokedexUrlState>(() => ({
    search: this.search(),
    types: this.types(),
    typeMatch: this.typeMatch(),
    eggGroups: this.eggGroups(),
    abilities: this.abilities(),
    moveLearned: this.moveLearned(),
    generations: this.generations(),
    statRanges: this.statRanges(),
    flags: this.flags(),
    favoritesOnly: this.favoritesOnly(),
    pokedex: this.pokedex(),
    sort: this.sort(),
    view: this.view(),
  }));

  private language = 'en';
  private initialized = false;
  private pokedexesLoaded = false;
  private requestId = 0;
  private timer?: ReturnType<typeof setTimeout>;

  setLanguage(language: string): void {
    if (this.initialized && language === this.language) {
      return;
    }

    this.language = language;
    this.initialized = true;
    this.scheduleReload(0);
  }

  /** Loads the available regional Pokédex once; failures simply hide the picker. */
  async loadPokedexes(): Promise<void> {
    if (this.pokedexesLoaded) {
      return;
    }

    this.pokedexesLoaded = true;

    try {
      const all = await this.service.listPokedexes();
      this.pokedexes.set(all.filter((entry) => entry.slug !== 'national'));
    } catch {
      this.pokedexesLoaded = false;
    }
  }

  /**
   * Replaces the list state with the one carried by the address bar.
   * Does nothing when the address already describes the current state, so
   * coming back from a detail page keeps the loaded items and scroll position.
   */
  applyQueryParams(get: (key: string) => string | null): void {
    const next = fromQueryParams(get);

    if (JSON.stringify(toQueryParams(next)) === JSON.stringify(this.queryParams())) {
      return;
    }

    this.search.set(next.search);
    this.types.set(next.types);
    this.typeMatch.set(next.typeMatch);
    this.eggGroups.set(next.eggGroups);
    this.abilities.set(next.abilities);
    this.moveLearned.set(next.moveLearned);
    this.generations.set(next.generations);
    this.statRanges.set(next.statRanges);
    this.flags.set(next.flags);
    this.favoritesOnly.set(next.favoritesOnly);
    this.pokedex.set(next.pokedex);
    this.sort.set(next.sort);
    this.view.set(next.view);
    this.scheduleReload(0);
  }

  setSearch(value: string): void {
    this.search.set(value);
    this.scheduleReload(SEARCH_DEBOUNCE_MS);
  }

  /** Scopes the list to a regional Pokédex, or back to the national dex with `null`. */
  setPokedex(slug: string | null): void {
    this.pokedex.set(slug);
    this.scheduleReload(0);
  }

  toggleType(type: string): void {
    const selected = this.types();
    this.types.set(
      selected.includes(type) ? selected.filter((entry) => entry !== type) : [...selected, type],
    );
    this.scheduleReload(0);
  }

  setTypeMatch(mode: TypeMatchMode): void {
    this.typeMatch.set(mode);
    this.scheduleReload(0);
  }

  /** Selects or clears one egg group; species matching any selected group are kept. */
  toggleEggGroup(group: string): void {
    const selected = this.eggGroups();
    this.eggGroups.set(
      selected.includes(group) ? selected.filter((entry) => entry !== group) : [...selected, group],
    );
    this.scheduleReload(0);
  }

  setAbilities(abilities: readonly string[]): void {
    this.abilities.set(abilities);
    this.scheduleReload(0);
  }

  toggleAbility(ability: string): void {
    const selected = this.abilities();
    this.abilities.set(
      selected.includes(ability)
        ? selected.filter((entry) => entry !== ability)
        : [...selected, ability],
    );
    this.scheduleReload(0);
  }

  setMoveLearned(moveSlug: string | null): void {
    this.moveLearned.set(moveSlug);
    this.scheduleReload(0);
  }

  toggleGeneration(generation: number): void {
    const selected = this.generations();
    this.generations.set(
      selected.includes(generation)
        ? selected.filter((entry) => entry !== generation)
        : [...selected, generation].sort((left, right) => left - right),
    );
    this.scheduleReload(0);
  }

  toggleFlag(flag: keyof SpeciesFlags): void {
    this.flags.update((flags) => ({ ...flags, [flag]: !flags[flag] }));
    this.scheduleReload(0);
  }

  /** Restricts the list to the user's favourite species. */
  toggleFavoritesOnly(): void {
    this.favoritesOnly.update((value) => !value);
    this.scheduleReload(0);
  }

  /** Reloads the first page, e.g. after the collection changed. */
  refresh(): void {
    this.scheduleReload(0);
  }

  setStatRange(stat: SpeciesStat, min: number | null, max: number | null): void {
    const remaining = this.statRanges().filter((range) => range.stat !== stat);
    const hasBounds = min !== null || max !== null;
    this.statRanges.set(hasBounds ? [...remaining, { stat, min, max }] : remaining);
    this.scheduleReload(0);
  }

  clearStatRanges(): void {
    this.statRanges.set([]);
    this.scheduleReload(0);
  }

  /** Cycles one column through ascending, descending and unsorted. */
  cycleSort(field: SpeciesSortField): void {
    const current = this.sort().find((criterion) => criterion.field === field);

    if (!current) {
      this.sort.set([{ field, direction: 'asc' }]);
    } else if (current.direction === 'asc') {
      this.sort.set([{ field, direction: 'desc' }]);
    } else {
      this.sort.set([]);
    }

    this.scheduleReload(0);
  }

  /** Adds a secondary sort criterion (shift-click on a table header). */
  addSort(field: SpeciesSortField): void {
    const selected = this.sort().filter((criterion) => criterion.field !== field);
    const existing = this.sort().find((criterion) => criterion.field === field);
    const direction = existing?.direction === 'asc' ? 'desc' : 'asc';

    this.sort.set([...selected, { field, direction }]);
    this.scheduleReload(0);
  }

  setView(view: PokedexView): void {
    this.view.set(view);
  }

  setSort(field: SpeciesSortField | null, direction: 'asc' | 'desc' = 'asc'): void {
    this.sort.set(field ? [{ field, direction }] : []);
    this.scheduleReload(0);
  }

  clearFilters(): void {
    this.search.set('');
    this.types.set([]);
    this.typeMatch.set('any');
    this.eggGroups.set([]);
    this.abilities.set([]);
    this.moveLearned.set(null);
    this.generations.set([]);
    this.statRanges.set([]);
    this.flags.set(EMPTY_FLAGS);
    this.favoritesOnly.set(false);
    this.pokedex.set(null);
    this.scheduleReload(0);
  }

  /** Retries from the first page after a failed load. */
  retry(): void {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }

    this.page.set(1);
    void this.fetch(1, false);
  }

  /** Appends the next page; a no-op while another load runs or a reload is pending. */
  async loadMore(): Promise<void> {
    if (this.loading() || this.loadingMore() || this.timer || !this.hasMore() || this.error()) {
      return;
    }

    await this.fetch(this.page() + 1, true);
  }

  private scheduleReload(delay: number): void {
    if (this.timer) {
      clearTimeout(this.timer);
    }

    this.page.set(1);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.fetch(1, false);
    }, delay);
  }

  private async fetch(page: number, append: boolean): Promise<void> {
    const requestId = ++this.requestId;

    if (append) {
      this.loadingMore.set(true);
    } else {
      this.loading.set(true);
      this.loadingMore.set(false);
    }
    this.error.set(false);

    try {
      const result = await this.service.list(this.buildQuery((page - 1) * PAGE_SIZE));
      if (requestId !== this.requestId) {
        return;
      }

      this.total.set(result.total);
      this.page.set(page);

      if (append) {
        this.items.update((current) => [...current, ...result.items]);
      } else {
        this.items.set(result.items);
        this.scrollIndex.set(0);
        this.resetToken.update((token) => token + 1);
      }

      this.error.set(false);
    } catch {
      if (requestId !== this.requestId) {
        return;
      }

      // A failed "load more" keeps the list on screen; only a full reload shows the error state.
      if (!append) {
        this.error.set(true);
      }
    } finally {
      if (requestId === this.requestId) {
        this.loading.set(false);
        this.loadingMore.set(false);
      }
    }
  }

  private buildQuery(offset: number): SpeciesListQuery {
    return {
      search: this.search().trim().replace(/^#/, '') || null,
      types: this.types(),
      typeMatch: this.typeMatch(),
      eggGroups: this.eggGroups(),
      abilities: this.abilities(),
      moveLearned: this.moveLearned(),
      generations: this.generations(),
      statRanges: this.statRanges(),
      flags: this.flags(),
      favoritesOnly: this.favoritesOnly(),
      favoriteIds: null,
      pokedex: this.pokedex(),
      sort: this.sort(),
      offset,
      limit: PAGE_SIZE,
      lang: this.language,
    };
  }
}
