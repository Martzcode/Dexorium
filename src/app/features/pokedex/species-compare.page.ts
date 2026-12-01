import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { AppIcon } from '../../shared/icon/app-icon';
import { PokemonSprite } from '../../shared/pokemon-sprite/pokemon-sprite';
import { PokedexCompareService, MAX_COMPARED_SPECIES } from './pokedex-compare.service';
import { formatDexNumber, typeBadgeClass } from './pokedex-format';
import type { BaseStats, PokemonDetail } from './pokedex.models';
import { PokedexService } from './pokedex.service';

type LoadState = 'loading' | 'ready' | 'empty' | 'error';

interface StatDefinition {
  readonly key: keyof BaseStats;
  readonly labelKey: string;
}

const STAT_DEFINITIONS: readonly StatDefinition[] = [
  { key: 'hp', labelKey: 'pokedex.stats.hp' },
  { key: 'attack', labelKey: 'pokedex.stats.attack' },
  { key: 'defense', labelKey: 'pokedex.stats.defense' },
  { key: 'spAtk', labelKey: 'pokedex.stats.spAtk' },
  { key: 'spDef', labelKey: 'pokedex.stats.spDef' },
  { key: 'speed', labelKey: 'pokedex.stats.speed' },
];

/** One comparison row: a label and the value of every compared species. */
interface StatRow {
  readonly labelKey: string;
  readonly values: readonly number[];
  /** Highest value of the row, highlighted in every column that reaches it. */
  readonly best: number;
}

/** Side-by-side comparison of up to three species, driven by `?ids=1,4,7`. */
@Component({
  selector: 'app-species-compare',
  imports: [RouterLink, TranslocoPipe, AppIcon, PokemonSprite],
  templateUrl: './species-compare.page.html',
})
export class SpeciesComparePage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly pokedex = inject(PokedexService);
  private readonly transloco = inject(TranslocoService);
  protected readonly compare = inject(PokedexCompareService);

  protected readonly species = signal<readonly PokemonDetail[]>([]);
  protected readonly state = signal<LoadState>('loading');
  protected readonly formatDexNumber = formatDexNumber;
  protected readonly typeBadgeClass = typeBadgeClass;

  private requestId = 0;

  private readonly queryParams = toSignal(this.route.queryParamMap, {
    initialValue: this.route.snapshot.queryParamMap,
  });
  private readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  /** Valid, de-duplicated identifiers from the address bar, capped at the comparison limit. */
  protected readonly ids = computed(() => {
    const raw = this.queryParams().get('ids') ?? '';
    const ids = raw
      .split(',')
      .map((entry) => Number(entry))
      .filter((value) => Number.isInteger(value) && value > 0);

    return [...new Set(ids)].slice(0, MAX_COMPARED_SPECIES);
  });

  protected readonly statRows = computed<readonly StatRow[]>(() => {
    const entries = this.species();
    if (entries.length === 0) {
      return [];
    }

    const rows = STAT_DEFINITIONS.map((definition) => {
      const values = entries.map((entry) => entry.form.stats[definition.key]);
      return { labelKey: definition.labelKey, values, best: Math.max(...values) };
    });

    const totals = entries.map((entry) => entry.form.bst);
    return [
      ...rows,
      { labelKey: 'pokedex.compare.total', values: totals, best: Math.max(...totals) },
    ];
  });

  protected readonly columns = computed(() => `repeat(${this.species().length}, minmax(0, 1fr))`);

  constructor() {
    effect(() => {
      void this.load(this.ids(), this.language());
    });
  }

  protected retry(): void {
    void this.load(this.ids(), this.language());
  }

  protected remove(id: number): void {
    this.compare.remove(id);

    const remaining = this.ids().filter((entry) => entry !== id);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { ids: remaining.join(',') || null },
      replaceUrl: true,
    });
  }

  protected statPercent(value: number): number {
    return Math.min(100, Math.round((value / 255) * 100));
  }

  protected abilityNames(entry: PokemonDetail): string {
    return entry.abilities.length === 0
      ? '—'
      : entry.abilities
          .map((ability) => (ability.isHidden ? `${ability.name} *` : ability.name))
          .join(', ');
  }

  protected formatHeight(decimetres: number): string {
    return `${this.formatMeasurement(decimetres / 10)} m`;
  }

  protected formatWeight(hectograms: number): string {
    return `${this.formatMeasurement(hectograms / 10)} kg`;
  }

  private formatMeasurement(value: number): string {
    return new Intl.NumberFormat(this.language(), {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(value);
  }

  private async load(ids: readonly number[], language: string): Promise<void> {
    const requestId = ++this.requestId;

    if (ids.length === 0) {
      this.species.set([]);
      this.state.set('empty');
      return;
    }

    this.state.set('loading');

    try {
      const loaded = await Promise.all(
        ids.map((id) => this.pokedex.pokemonDetail(id, null, language, null)),
      );
      if (requestId !== this.requestId) {
        return;
      }

      const found = loaded.filter((entry): entry is PokemonDetail => entry !== null);
      this.species.set(found);
      this.state.set(found.length > 0 ? 'ready' : 'empty');
    } catch {
      if (requestId === this.requestId) {
        this.state.set('error');
      }
    }
  }
}
