import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { Subject, debounceTime, distinctUntilChanged } from 'rxjs';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';

import { AppIcon } from '../../shared/icon/app-icon';
import { CatalogService } from './catalog.service';
import type { LocationSummary } from './catalog.models';
import { humanize } from './location-encounters';

type LoadState = 'loading' | 'ready' | 'error';

/** Key of the group holding the places that have no region. */
const OTHER = 'other';

/** Regions in the order of the main series; unknown ones follow, then "other". */
const REGION_ORDER: readonly string[] = [
  'kanto',
  'johto',
  'hoenn',
  'sinnoh',
  'unova',
  'kalos',
  'alola',
  'galar',
  'hisui',
  'paldea',
  'orre',
];

interface RegionGroup {
  readonly key: string;
  readonly label: string;
  readonly locations: readonly LocationSummary[];
}

function regionRank(key: string): number {
  if (key === OTHER) {
    return REGION_ORDER.length + 1;
  }
  const index = REGION_ORDER.indexOf(key);
  return index < 0 ? REGION_ORDER.length : index;
}

@Component({
  selector: 'app-locations',
  imports: [RouterLink, TranslocoPipe, AppIcon],
  templateUrl: './locations.page.html',
})
export class LocationsPage {
  private readonly catalog = inject(CatalogService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  protected readonly state = signal<LoadState>('loading');
  protected readonly locations = signal<readonly LocationSummary[]>([]);

  protected readonly search = signal('');
  /** Region key picked in the filter, `null` for every region. */
  protected readonly region = signal<string | null>(null);

  private readonly searchInput = new Subject<string>();

  /** Every region of the current results, with its places, in series order. */
  private readonly allGroups = computed<readonly RegionGroup[]>(() => {
    this.language();
    const byRegion = new Map<string, LocationSummary[]>();

    for (const location of this.locations()) {
      const key = location.regionSlug ?? OTHER;
      const list = byRegion.get(key) ?? [];
      list.push(location);
      byRegion.set(key, list);
    }

    return [...byRegion.entries()]
      .sort(([left], [right]) => regionRank(left) - regionRank(right) || left.localeCompare(right))
      .map(([key, locations]) => ({
        key,
        label: this.regionLabel(key),
        locations,
      }));
  });

  /** Groups left once the region filter applies. */
  protected readonly groups = computed(() => {
    const region = this.region();
    return region === null
      ? this.allGroups()
      : this.allGroups().filter((group) => group.key === region);
  });

  protected readonly regions = computed(() =>
    this.allGroups().map((group) => ({
      key: group.key,
      label: group.label,
      count: group.locations.length,
    })),
  );

  protected readonly total = computed(() =>
    this.groups().reduce((sum, group) => sum + group.locations.length, 0),
  );

  constructor() {
    this.searchInput
      .pipe(debounceTime(220), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
      .subscribe((value: string) => {
        this.search.set(value);
        this.reload();
      });

    this.transloco.langChanges$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.reload());

    this.reload();
  }

  protected onSearch(event: Event): void {
    this.searchInput.next((event.target as HTMLInputElement).value);
  }

  protected setRegion(key: string | null): void {
    this.region.set(this.region() === key ? null : key);
  }

  protected chipClass(active: boolean): string {
    const base =
      'rounded-full border px-2.5 py-1 font-mono text-[0.64rem] font-semibold uppercase tracking-[0.05em] transition-colors';
    return active
      ? `${base} border-accent bg-accent/15 text-ink`
      : `${base} border-line bg-panel-muted/40 text-ink-soft hover:border-line-strong`;
  }

  protected async reload(): Promise<void> {
    this.state.set('loading');
    try {
      const locations = await this.catalog.listLocations(this.search(), this.language());
      this.locations.set(locations);
      this.state.set('ready');
    } catch {
      this.state.set('error');
    }
  }

  private regionLabel(key: string): string {
    if (key === OTHER) {
      return this.transloco.translate('locations.regionOther');
    }
    const translationKey = `locations.regions.${key}`;
    const label = this.transloco.translate(translationKey);
    return label === translationKey ? humanize(key) : label;
  }
}
