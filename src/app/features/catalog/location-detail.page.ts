import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';

import { AppIcon } from '../../shared/icon/app-icon';
import { formatLevels } from '../pokedex/encounter-groups';
import { PokemonSprite } from '../../shared/pokemon-sprite/pokemon-sprite';
import { gameVersion } from '../pokedex/pokedex-versions';
import { PokedexStore } from '../pokedex/pokedex.store';
import { CatalogService } from './catalog.service';
import type { LocationDetail } from './catalog.models';
import {
  NO_FILTERS,
  areaLabel,
  filterEncounters,
  groupBySpecies,
  humanize,
  listMethods,
  listVersions,
  sortGroups,
  type EncounterFilters,
  type LocationSpeciesGroup,
  type SpeciesSort,
} from './location-encounters';

/** Species shown at first and added by each "show more". */
const PAGE_SIZE = 60;
/** Methods or games shown on a summary row before the rest collapse into a "+N" pill. */
const VISIBLE_PILLS = 3;

@Component({
  selector: 'app-location-detail',
  imports: [RouterLink, TranslocoPipe, AppIcon, PokemonSprite],
  templateUrl: './location-detail.page.html',
})
export class LocationDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(CatalogService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly list = inject(PokedexStore);

  protected readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  protected readonly detail = signal<LocationDetail | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');

  protected readonly version = signal<string | null>(null);
  protected readonly method = signal<string | null>(null);
  protected readonly area = signal<string | null>(null);
  protected readonly search = signal('');
  protected readonly sort = signal<SpeciesSort>('name');
  protected readonly limit = signal(PAGE_SIZE);
  protected readonly expanded = signal<ReadonlySet<number>>(new Set());

  protected readonly formatLevels = formatLevels;
  protected readonly visiblePills = VISIBLE_PILLS;
  protected readonly sorts: readonly SpeciesSort[] = ['name', 'chance', 'level'];

  /** True once the user touched the game filter, so the selected Pokédex stops presetting it. */
  private versionTouched = false;

  protected readonly encounters = computed(() => this.detail()?.encounters ?? []);

  protected readonly versions = computed(() => listVersions(this.encounters()));

  private readonly filters = computed<EncounterFilters>(() => ({
    versionSlug: this.version(),
    methodSlug: this.method(),
    areaSlug: this.area(),
    search: this.search(),
  }));

  /** Methods still available once the other filters apply, so a chip never leads to nothing. */
  protected readonly methods = computed(() =>
    listMethods(filterEncounters(this.encounters(), { ...this.filters(), methodSlug: null })),
  );

  /** Areas that have encounters in the selected game, with a readable name. */
  protected readonly areas = computed(() => {
    const location = this.detail()?.location.slug ?? '';
    const present = new Set(
      filterEncounters(this.encounters(), {
        ...this.filters(),
        areaSlug: null,
      }).map((entry) => entry.locationAreaSlug),
    );

    return (this.detail()?.areas ?? [])
      .filter((entry) => present.has(entry.slug))
      .map((entry) => ({ slug: entry.slug, label: areaLabel(entry.slug, location) }));
  });

  private readonly groups = computed<LocationSpeciesGroup[]>(() =>
    sortGroups(groupBySpecies(filterEncounters(this.encounters(), this.filters())), this.sort()),
  );

  protected readonly shown = computed(() => this.groups().slice(0, this.limit()));
  protected readonly total = computed(() => this.groups().length);
  protected readonly remaining = computed(() => Math.max(0, this.total() - this.limit()));

  protected readonly hasFilters = computed(
    () =>
      this.version() !== null ||
      this.method() !== null ||
      this.area() !== null ||
      this.search() !== '',
  );

  /** The region as a readable, translated name; `null` when the place has none. */
  protected readonly regionLabel = computed(() => {
    this.language();
    const slug = this.detail()?.location.regionSlug;
    return slug ? this.label('locations.regions', slug) : null;
  });

  constructor() {
    this.transloco.langChanges$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load());
    this.load();
  }

  protected setVersion(slug: string | null): void {
    this.versionTouched = true;
    this.version.set(slug);
    this.resetView();
  }

  protected setMethod(slug: string | null): void {
    this.method.set(this.method() === slug ? null : slug);
    this.resetView();
  }

  protected setArea(slug: string | null): void {
    this.area.set(this.area() === slug ? null : slug);
    this.resetView();
  }

  protected setSort(sort: SpeciesSort): void {
    this.sort.set(sort);
    this.limit.set(PAGE_SIZE);
  }

  protected onSearch(event: Event): void {
    this.search.set((event.target as HTMLInputElement).value);
    this.resetView();
  }

  protected clearSearch(input: HTMLInputElement): void {
    input.value = '';
    this.search.set('');
    this.resetView();
  }

  protected resetFilters(input: HTMLInputElement): void {
    input.value = '';
    this.versionTouched = true;
    this.version.set(NO_FILTERS.versionSlug);
    this.method.set(NO_FILTERS.methodSlug);
    this.area.set(NO_FILTERS.areaSlug);
    this.search.set(NO_FILTERS.search);
    this.resetView();
  }

  protected showMore(): void {
    this.limit.update((value) => value + PAGE_SIZE);
  }

  protected isExpanded(speciesId: number): boolean {
    return this.expanded().has(speciesId);
  }

  protected toggle(speciesId: number): void {
    const next = new Set(this.expanded());
    if (!next.delete(speciesId)) {
      next.add(speciesId);
    }
    this.expanded.set(next);
  }

  protected areaName(areaSlug: string): string | null {
    return areaLabel(areaSlug, this.detail()?.location.slug ?? '');
  }

  /** Translated condition, or a readable version of the slug when it has no translation yet. */
  protected conditionLabel(token: string): string {
    return this.label('pokedex.encounters.conditions', token);
  }

  protected chanceWidth(chance: number): number {
    return Math.max(4, Math.min(100, chance));
  }

  protected hiddenNames(items: readonly { readonly name: string }[]): string {
    return items
      .slice(VISIBLE_PILLS)
      .map((item) => item.name)
      .join(', ');
  }

  protected chipClass(active: boolean): string {
    const base =
      'rounded-full border px-2.5 py-1 font-mono text-[0.64rem] font-semibold uppercase tracking-[0.05em] transition-colors';
    return active
      ? `${base} border-accent bg-accent/15 text-ink`
      : `${base} border-line bg-panel-muted/40 text-ink-soft hover:border-line-strong`;
  }

  private resetView(): void {
    this.limit.set(PAGE_SIZE);
    this.expanded.set(new Set());
  }

  private label(prefix: string, slug: string): string {
    this.language();
    const key = `${prefix}.${slug}`;
    const translated = this.transloco.translate(key);
    return translated === key ? humanize(slug) : translated;
  }

  /** First game of the selected Pokédex that has encounters here, if any. */
  private presetVersion(detail: LocationDetail): string | null {
    const game = gameVersion(this.list.pokedex());
    if (!game) {
      return null;
    }

    const groups = new Set(game.versionGroups);
    return (
      detail.encounters.find((entry) => groups.has(entry.versionGroupSlug))?.versionSlug ?? null
    );
  }

  private async load(): Promise<void> {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    this.state.set('loading');
    try {
      const detail = await this.catalog.locationDetail(id, this.language());
      this.detail.set(detail);
      if (detail && !this.versionTouched) {
        this.version.set(this.presetVersion(detail));
      }
      this.resetView();
      this.state.set('ready');
    } catch {
      this.state.set('error');
    }
  }
}
