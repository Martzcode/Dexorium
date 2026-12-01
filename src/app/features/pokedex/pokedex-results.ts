import { ScrollingModule, CdkVirtualScrollViewport } from '@angular/cdk/scrolling';
import { BreakpointObserver } from '@angular/cdk/layout';
import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  untracked,
  viewChild,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';
import { map } from 'rxjs';

import { PokemonSprite } from '../../shared/pokemon-sprite/pokemon-sprite';
import { CollectionService } from '../../core/collection/collection.service';
import { AppIcon } from '../../shared/icon/app-icon';
import { formatDexNumber, typeBadgeClass } from './pokedex-format';
import { PokedexCompareService } from './pokedex-compare.service';
import type { SortCriterion, SpeciesSortField, SpeciesSummary } from './pokedex.models';
import type { PokedexView } from './pokedex.store';

const GRID_ROW_HEIGHT = 156;
const LIST_ROW_HEIGHT = 76;
const TABLE_ROW_HEIGHT = 44;
/** Rows left below the viewport before the next page is requested. */
const END_THRESHOLD_ROWS = 6;

@Component({
  selector: 'app-pokedex-results',
  imports: [ScrollingModule, RouterLink, TranslocoPipe, PokemonSprite, AppIcon],
  templateUrl: './pokedex-results.html',
})
export class PokedexResults {
  private readonly breakpoints = inject(BreakpointObserver);
  protected readonly collection = inject(CollectionService);
  protected readonly compare = inject(PokedexCompareService);

  readonly view = input.required<PokedexView>();
  readonly items = input.required<readonly SpeciesSummary[]>();
  readonly sort = input<readonly SortCriterion[]>([]);
  /** Changes whenever the list restarts from its first page. */
  readonly resetToken = input(0);
  /** Item index to scroll to when the list is first shown. */
  readonly initialIndex = input(0);

  readonly sortField = output<SpeciesSortField>();
  /** Emitted when the user scrolls close to the last loaded item. */
  readonly endReached = output<void>();
  /** Emitted with the index of the first visible item. */
  readonly scrolledTo = output<number>();

  private readonly viewport = viewChild(CdkVirtualScrollViewport);

  protected readonly formatDexNumber = formatDexNumber;
  protected readonly typeBadgeClass = typeBadgeClass;

  protected readonly gridRowHeight = GRID_ROW_HEIGHT;
  protected readonly listRowHeight = LIST_ROW_HEIGHT;
  protected readonly tableRowHeight = TABLE_ROW_HEIGHT;

  private readonly columns = toSignal(
    this.breakpoints
      .observe(['(min-width: 640px)', '(min-width: 1280px)', '(min-width: 1536px)'])
      .pipe(
        map((state) => {
          if (state.breakpoints['(min-width: 1536px)']) {
            return 4;
          }
          if (state.breakpoints['(min-width: 1280px)']) {
            return 3;
          }
          if (state.breakpoints['(min-width: 640px)']) {
            return 2;
          }
          return 1;
        }),
      ),
    { initialValue: 1 },
  );

  protected readonly gridColumns = computed(() => this.columns());

  protected readonly gridRows = computed(() => {
    const columns = this.columns();
    const rows: SpeciesSummary[][] = [];

    for (let index = 0; index < this.items().length; index += columns) {
      rows.push(this.items().slice(index, index + columns));
    }

    return rows;
  });

  protected readonly singleRows = computed(() => this.items().map((species) => [species] as const));

  /** Inputs are not bound yet in the constructor, so these are resolved by the first effect run. */
  private lastResetToken: number | null = null;
  private restored = false;

  constructor() {
    // A restarted list goes back to the top; appended pages leave the scroll alone.
    effect(() => {
      const token = this.resetToken();
      const previous = this.lastResetToken;
      this.lastResetToken = token;

      if (previous !== null && previous !== token) {
        untracked(() => this.viewport()?.scrollToIndex(0));
      }
    });

    // Hook the active viewport (it is recreated when the view mode changes).
    effect((onCleanup) => {
      const viewport = this.viewport();
      if (!viewport) {
        return;
      }

      // Only the very first viewport restores the scroll position left by a previous visit.
      const restore = this.restored ? 0 : untracked(() => this.initialIndex());
      this.restored = true;

      // The viewport reports index 0 while it settles; ignore that so the saved index survives.
      let settling = restore > 0;
      if (restore > 0) {
        requestAnimationFrame(() => {
          viewport.scrollToIndex(this.rowOf(restore));
          requestAnimationFrame(() => (settling = false));
        });
      }

      const range = viewport.renderedRangeStream.subscribe((rendered) => {
        if (rendered.end >= viewport.getDataLength() - END_THRESHOLD_ROWS) {
          this.endReached.emit();
        }
      });
      const scroll = viewport.scrolledIndexChange.subscribe((row) => {
        if (!settling) {
          this.scrolledTo.emit(row * this.itemsPerRow());
        }
      });

      onCleanup(() => {
        range.unsubscribe();
        scroll.unsubscribe();
      });
    });

    // New items may fill the viewport without any scroll: keep asking while the end is visible.
    effect(() => {
      this.items();
      const viewport = untracked(() => this.viewport());
      if (!viewport) {
        return;
      }

      requestAnimationFrame(() => {
        const rendered = viewport.getRenderedRange();
        if (rendered.end >= viewport.getDataLength() - END_THRESHOLD_ROWS) {
          this.endReached.emit();
        }
      });
    });
  }

  protected trackRow(index: number, row: readonly SpeciesSummary[]): number {
    return row[0]?.id ?? index;
  }

  /** Regional number when a game Pokédex is selected, national number otherwise. */
  protected displayNumber(species: SpeciesSummary): string {
    return formatDexNumber(species.regionalNumber ?? species.nationalDexNumber);
  }

  protected sortIndicator(field: SpeciesSortField): string {
    const criterion = this.sort().find((entry) => entry.field === field);
    if (!criterion) {
      return '';
    }

    return criterion.direction === 'asc' ? '↑' : '↓';
  }

  protected onSort(field: SpeciesSortField): void {
    this.sortField.emit(field);
  }

  protected toggleFavorite(event: Event, speciesId: number): void {
    event.preventDefault();
    event.stopPropagation();
    void this.collection.toggle(speciesId);
  }

  protected favoriteLabel(speciesId: number): string {
    return this.collection.isFavorite(speciesId)
      ? 'pokedex.favorite.remove'
      : 'pokedex.favorite.add';
  }

  protected toggleCompare(event: Event, species: SpeciesSummary): void {
    event.preventDefault();
    event.stopPropagation();
    this.compare.toggle(species);
  }

  protected compareLabel(speciesId: number): string {
    if (this.compare.isSelected(speciesId)) {
      return 'pokedex.compare.remove';
    }

    return this.compare.isFull() ? 'pokedex.compare.full' : 'pokedex.compare.add';
  }

  private itemsPerRow(): number {
    return this.view() === 'grid' ? this.columns() : 1;
  }

  private rowOf(itemIndex: number): number {
    return Math.floor(itemIndex / this.itemsPerRow());
  }
}
