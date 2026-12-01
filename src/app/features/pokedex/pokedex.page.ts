import {
  Component,
  ElementRef,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { CollectionService } from '../../core/collection/collection.service';
import { AppIcon } from '../../shared/icon/app-icon';
import { PokemonSprite } from '../../shared/pokemon-sprite/pokemon-sprite';
import { PokedexCompareService } from './pokedex-compare.service';
import { PokedexFilters } from './pokedex-filters';
import { PokedexResults } from './pokedex-results';
import { PokedexVersionSelect } from './pokedex-version-select';
import type { SpeciesSortField } from './pokedex.models';
import { PokedexStore, type PokedexView } from './pokedex.store';

@Component({
  selector: 'app-pokedex',
  imports: [
    TranslocoPipe,
    AppIcon,
    PokedexFilters,
    PokedexResults,
    PokedexVersionSelect,
    RouterLink,
    PokemonSprite,
  ],
  templateUrl: './pokedex.page.html',
})
export class PokedexPage {
  private readonly transloco = inject(TranslocoService);
  private readonly collection = inject(CollectionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly store = inject(PokedexStore);
  protected readonly compare = inject(PokedexCompareService);
  protected readonly filtersOpen = signal(false);
  protected readonly placeholders = [1, 2, 3, 4, 5, 6];
  protected readonly views: readonly {
    key: PokedexView;
    icon: 'layout-grid' | 'list' | 'table';
  }[] = [
    { key: 'grid', icon: 'layout-grid' },
    { key: 'list', icon: 'list' },
    { key: 'table', icon: 'table' },
  ];

  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  private readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  protected readonly resultRange = computed(() => {
    const total = this.store.total();
    const shown = this.store.items().length;

    return { from: shown === 0 ? 0 : 1, to: shown, total };
  });

  constructor() {
    // The address bar wins when it carries a list state (shared link, back button);
    // otherwise the state already held by the store is written to it below.
    const params = this.route.snapshot.queryParamMap;
    if (params.keys.length > 0) {
      this.store.applyQueryParams((key) => params.get(key));
    }

    effect(() => {
      this.store.setLanguage(this.language());
    });

    effect(() => {
      const queryParams = this.store.queryParams();

      untracked(() => {
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams,
          replaceUrl: true,
        });
      });
    });

    let seenRevision = -1;
    effect(() => {
      const revision = this.collection.revision();
      const changed = seenRevision !== -1 && seenRevision !== revision;
      seenRevision = revision;

      // Track the revision only: reading `favoritesOnly` untracked avoids a
      // duplicate reload when the filter itself toggles.
      if (changed && untracked(() => this.store.favoritesOnly())) {
        this.store.refresh();
      }
    });
  }

  /** `/` jumps to the search box, like in most documentation sites. */
  @HostListener('window:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const target = event.target as HTMLElement | null;
    const typing =
      !!target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable);

    if (typing) {
      return;
    }

    event.preventDefault();
    this.searchInput()?.nativeElement.focus();
  }

  protected onSearch(event: Event): void {
    this.store.setSearch((event.target as HTMLInputElement).value);
  }

  /** Typing a national number (`150` or `#150`) and pressing Enter opens that species. */
  protected onSearchEnter(): void {
    const match = /^#?(\d{1,4})$/.exec(this.store.search().trim());
    if (!match) {
      return;
    }

    const number = Number(match[1]);
    const item = this.store.items().find((entry) => entry.nationalDexNumber === number);

    void this.router.navigate(['/pokedex', item?.id ?? number]);
  }

  protected onSortChange(event: Event): void {
    const raw = (event.target as HTMLSelectElement).value;
    if (!raw) {
      this.store.setSort(null);
      return;
    }

    const [field, direction] = raw.split(':') as [SpeciesSortField, 'asc' | 'desc'];
    this.store.setSort(field, direction);
  }

  protected sortValue(): string {
    const [criterion] = this.store.sort();
    return criterion ? `${criterion.field}:${criterion.direction}` : '';
  }

  protected onEndReached(): void {
    void this.store.loadMore();
  }

  protected onScrolled(index: number): void {
    this.store.scrollIndex.set(index);
  }

  protected retry(): void {
    this.store.retry();
  }

  protected formatNumber(value: number): string {
    return new Intl.NumberFormat(this.language()).format(value);
  }

  protected sortField(field: Parameters<PokedexStore['cycleSort']>[0]): void {
    this.store.cycleSort(field);
  }
}
