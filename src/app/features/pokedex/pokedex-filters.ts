import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { AppIcon } from '../../shared/icon/app-icon';
import { typeBadgeClass } from './pokedex-format';
import { type FilterOption, PokedexFilterLabels } from './pokedex-filter-labels.service';
import { clampStatBound, parseGenerationList } from './pokedex-filter-input';
import { PokedexSuggestField } from './pokedex-suggest-field';
import { PokedexStore } from './pokedex.store';
import type { SpeciesFlags, SpeciesStat, TypeMatchMode } from './pokedex.models';

const TYPES = [
  'normal',
  'fire',
  'water',
  'electric',
  'grass',
  'ice',
  'fighting',
  'poison',
  'ground',
  'flying',
  'psychic',
  'bug',
  'rock',
  'ghost',
  'dragon',
  'dark',
  'steel',
  'fairy',
] as const;

const GENERATIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const EGG_GROUPS = [
  'monster',
  'water1',
  'bug',
  'flying',
  'ground',
  'fairy',
  'plant',
  'humanshape',
  'water3',
  'mineral',
  'indeterminate',
  'water2',
  'ditto',
  'dragon',
  'no-eggs',
] as const;

const TYPE_MATCH_MODES: readonly TypeMatchMode[] = ['any', 'exact', 'mono'];

interface StatFilter {
  readonly stat: SpeciesStat;
  readonly labelKey: string;
  readonly max: number;
}

const STAT_FILTERS: readonly StatFilter[] = [
  { stat: 'hp', labelKey: 'pokedex.stats.hp', max: 255 },
  { stat: 'attack', labelKey: 'pokedex.stats.attack', max: 255 },
  { stat: 'defense', labelKey: 'pokedex.stats.defense', max: 255 },
  { stat: 'spAtk', labelKey: 'pokedex.stats.spAtk', max: 255 },
  { stat: 'spDef', labelKey: 'pokedex.stats.spDef', max: 255 },
  { stat: 'speed', labelKey: 'pokedex.stats.speed', max: 255 },
  { stat: 'bst', labelKey: 'pokedex.stats.bst', max: 1_200 },
];

const FLAG_LABELS: Readonly<Record<keyof SpeciesFlags, string>> = {
  legendary: 'pokedex.detail.legendary',
  mythical: 'pokedex.detail.mythical',
  baby: 'pokedex.filters.baby',
  ultraBeast: 'pokedex.filters.ultraBeast',
};

/**
 * One removable chip describing an applied filter.
 *
 * The label is split into a translation key (rendered through the transloco
 * pipe, so it follows the language) and an optional literal suffix.
 */
interface ActiveChip {
  readonly id: string;
  readonly labelKey: string;
  readonly params?: Readonly<Record<string, unknown>>;
  readonly text: string | null;
  readonly remove: () => void;
}

/** Applied-filter chips and the collapsible filter panel of the Pokédex list. */
@Component({
  selector: 'app-pokedex-filters',
  imports: [TranslocoPipe, AppIcon, PokedexSuggestField],
  templateUrl: './pokedex-filters.html',
})
export class PokedexFilters {
  protected readonly store = inject(PokedexStore);
  private readonly labels = inject(PokedexFilterLabels);
  private readonly transloco = inject(TranslocoService);
  private readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  /** Whether the filter panel is expanded; the chips are always shown. */
  readonly open = input(false);

  protected readonly types = TYPES;
  protected readonly generations = GENERATIONS;
  protected readonly eggGroups = EGG_GROUPS;
  protected readonly statFilters = STAT_FILTERS;
  protected readonly typeMatchModes = TYPE_MATCH_MODES;
  protected readonly typeBadgeClass = typeBadgeClass;
  protected readonly flagFilters: readonly { key: keyof SpeciesFlags; label: string }[] = [
    { key: 'legendary', label: FLAG_LABELS.legendary },
    { key: 'mythical', label: FLAG_LABELS.mythical },
    { key: 'baby', label: FLAG_LABELS.baby },
    { key: 'ultraBeast', label: FLAG_LABELS.ultraBeast },
  ];

  protected readonly queryLanguage = signal('');

  /** Every applied filter as a removable chip, in the order of the panel sections. */
  protected readonly chips = computed<readonly ActiveChip[]>(() => {
    const store = this.store;
    const chips: ActiveChip[] = [];

    for (const type of store.types()) {
      chips.push({
        id: `type:${type}`,
        labelKey: `pokedex.types.${type}`,
        text: null,
        remove: () => store.toggleType(type),
      });
    }

    if (store.types().length > 0 && store.typeMatch() !== 'any') {
      chips.push({
        id: 'typeMatch',
        labelKey: `pokedex.filters.typeMode.${store.typeMatch()}`,
        text: null,
        remove: () => store.setTypeMatch('any'),
      });
    }

    for (const generation of store.generations()) {
      chips.push({
        id: `generation:${generation}`,
        labelKey: 'pokedex.filters.generation',
        params: { number: generation },
        text: null,
        remove: () => store.toggleGeneration(generation),
      });
    }

    for (const flag of this.flagFilters) {
      if (store.flags()[flag.key]) {
        chips.push({
          id: `flag:${flag.key}`,
          labelKey: flag.label,
          text: null,
          remove: () => store.toggleFlag(flag.key),
        });
      }
    }

    for (const group of store.eggGroups()) {
      chips.push({
        id: `egg:${group}`,
        labelKey: `pokedex.eggGroups.${group}`,
        text: null,
        remove: () => store.toggleEggGroup(group),
      });
    }

    for (const ability of store.abilities()) {
      chips.push({
        id: `ability:${ability}`,
        labelKey: 'pokedex.filters.ability',
        text: this.labels.name('ability', ability, this.language()),
        remove: () => store.toggleAbility(ability),
      });
    }

    const move = store.moveLearned();
    if (move !== null) {
      chips.push({
        id: 'move',
        labelKey: 'pokedex.filters.moveLearned',
        text: this.labels.name('move', move, this.language()),
        remove: () => store.setMoveLearned(null),
      });
    }

    for (const range of store.statRanges()) {
      const filter = STAT_FILTERS.find((entry) => entry.stat === range.stat);
      chips.push({
        id: `stat:${range.stat}`,
        labelKey: filter?.labelKey ?? 'pokedex.filters.stats',
        text: describeRange(range.min, range.max),
        remove: () => store.setStatRange(range.stat, null, null),
      });
    }

    return chips;
  });

  constructor() {
    // Slugs can come from a shared link: fetch their names so chips read in the user's language.
    effect(() => {
      const lang = this.language();
      const abilities = this.store.abilities();
      const move = this.store.moveLearned();

      untracked(() => {
        void this.labels.ensure('ability', abilities, lang);
        if (move !== null) {
          void this.labels.ensure('move', [move], lang);
        }
      });
    });
  }

  protected bounds(stat: SpeciesStat): { min: number | null; max: number | null } {
    return this.store.statRanges().find((range) => range.stat === stat) ?? { min: null, max: null };
  }

  protected flagActive(flag: keyof SpeciesFlags): boolean {
    return this.store.flags()[flag];
  }

  protected addAbility(option: FilterOption): void {
    if (!this.store.abilities().includes(option.slug)) {
      this.store.setAbilities([...this.store.abilities(), option.slug]);
    }
  }

  protected setMove(option: FilterOption): void {
    this.store.setMoveLearned(option.slug);
  }

  protected toggleFlag(flag: keyof SpeciesFlags): void {
    this.store.toggleFlag(flag);
  }

  protected async applyQueryLanguage(): Promise<void> {
    const text = this.queryLanguage();
    const tokens = text.split(/\s+/).filter(Boolean);
    const lang = this.language();

    // `ability:` and `move:` accept a localized name or a slug; resolve them before touching the store.
    const slugs = new Map<string, string>();
    await Promise.all(
      tokens.map(async (token) => {
        const match = token.match(/^(ability|move):(.+)$/);
        if (match) {
          const kind = match[1] === 'ability' ? 'ability' : 'move';
          slugs.set(token, await this.labels.resolve(kind, match[2], lang));
        }
      }),
    );

    this.store.clearFilters();
    const searchTerms: string[] = [];
    // Each filter is collected first and applied once, so a repeated token neither toggles it
    // off again nor replaces the previous one.
    const types = new Set<string>();
    const eggGroups = new Set<string>();
    const generations = new Set<number>();
    const abilities: string[] = [];
    for (const token of tokens) {
      const match = token.match(/^(\w+):(.+)$/);
      if (match) {
        const [, key, value] = match;
        switch (key) {
          case 'type':
            types.add(value);
            break;
          case 'gen':
            for (const generation of parseGenerationList(value)) {
              generations.add(generation);
            }
            break;
          case 'egg':
            eggGroups.add(value);
            break;
          case 'ability':
            abilities.push(slugs.get(token) ?? value);
            break;
          case 'move':
            this.store.setMoveLearned(slugs.get(token) ?? value);
            break;
          default:
            searchTerms.push(token);
        }
      } else if (token.startsWith('-')) {
        const flag = token.slice(1);
        if (
          flag === 'legendary' ||
          flag === 'mythical' ||
          flag === 'baby' ||
          flag === 'ultraBeast'
        ) {
          this.store.toggleFlag(flag as keyof SpeciesFlags);
        }
      } else if (/^(hp|atk|def|spa|spd|spe|bst)[><=]+\d+$/i.test(token)) {
        // ignore advanced stat ranges for now
        searchTerms.push(token);
      } else {
        searchTerms.push(token);
      }
    }
    types.forEach((type) => this.store.toggleType(type));
    eggGroups.forEach((group) => this.store.toggleEggGroup(group));
    generations.forEach((generation) => this.store.toggleGeneration(generation));
    if (abilities.length > 0) {
      this.store.setAbilities([...new Set(abilities)]);
    }
    if (searchTerms.length > 0) {
      this.store.setSearch(searchTerms.join(' '));
    }
  }

  protected onTypeMatchChange(mode: TypeMatchMode): void {
    this.store.setTypeMatch(mode);
  }

  protected updateBound(stat: SpeciesStat, bound: 'min' | 'max', raw: string): void {
    const current = this.bounds(stat);
    const value = raw.trim() === '' ? null : clampStatBound(Number(raw));

    this.store.setStatRange(
      stat,
      bound === 'min' ? value : current.min,
      bound === 'max' ? value : current.max,
    );
  }
}

/** Short text for a stat range: `≥ 90`, `≤ 50` or `500–600`. */
function describeRange(min: number | null, max: number | null): string {
  if (min !== null && max !== null) {
    return `${min}–${max}`;
  }

  return min !== null ? `≥ ${min}` : `≤ ${max}`;
}
