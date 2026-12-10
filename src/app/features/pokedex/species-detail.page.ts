import {
  Component,
  HostListener,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { AppIcon } from '../../shared/icon/app-icon';
import { PokemonSprite } from '../../shared/pokemon-sprite/pokemon-sprite';
import { CatalogService } from '../catalog/catalog.service';
import { CollectionService } from '../../core/collection/collection.service';
import type { EncounterSummary } from '../catalog/catalog.models';
import { formatDexNumber, typeBadgeClass } from './pokedex-format';
import { SpeciesEncounters } from './species-encounters';
import { SpeciesLearnset } from './species-learnset';
import type {
  EvolutionStep,
  FlavorTextEntry,
  PokemonDetail,
  PokemonForm,
  SpeciesSummary,
  TypeEffectiveness,
} from './pokedex.models';
import { PokedexService } from './pokedex.service';
import { PokedexStore } from './pokedex.store';
import { PokedexVersionSelect } from './pokedex-version-select';
import { abilityExistsIn, gameVersion } from './pokedex-versions';

type LoadState = 'loading' | 'ready' | 'notFound' | 'error';

/** Target of a previous/next link. */
interface NeighbourLink {
  readonly id: number;
  readonly label: string;
  readonly name: string | null;
}

function toNeighbourLink(species: SpeciesSummary): NeighbourLink {
  return {
    id: species.id,
    label: String(species.regionalNumber ?? species.nationalDexNumber),
    name: species.name,
  };
}

interface StatRow {
  readonly key: string;
  readonly labelKey: string;
  readonly value: number;
}

interface EffectivenessGroup {
  readonly key: string;
  readonly types: readonly TypeEffectiveness[];
}

const STAT_DEFINITIONS: readonly StatRow[] = [
  { key: 'hp', labelKey: 'pokedex.stats.hp', value: 0 },
  { key: 'attack', labelKey: 'pokedex.stats.attack', value: 0 },
  { key: 'defense', labelKey: 'pokedex.stats.defense', value: 0 },
  { key: 'spAtk', labelKey: 'pokedex.stats.spAtk', value: 0 },
  { key: 'spDef', labelKey: 'pokedex.stats.spDef', value: 0 },
  { key: 'speed', labelKey: 'pokedex.stats.speed', value: 0 },
];

const GENDER_KEYS: Readonly<Record<string, string>> = {
  male: 'pokedex.detail.breeding.male',
  female: 'pokedex.detail.breeding.female',
};

@Component({
  selector: 'app-species-detail',
  imports: [
    RouterLink,
    TranslocoPipe,
    AppIcon,
    PokemonSprite,
    SpeciesEncounters,
    SpeciesLearnset,
    PokedexVersionSelect,
  ],
  templateUrl: './species-detail.page.html',
})
export class SpeciesDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly pokedex = inject(PokedexService);
  private readonly catalog = inject(CatalogService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly list = inject(PokedexStore);

  protected readonly collection = inject(CollectionService);

  protected readonly species = signal<PokemonDetail | null>(null);
  protected readonly encounters = signal<readonly EncounterSummary[]>([]);
  protected readonly state = signal<LoadState>('loading');

  /** Entry number in the selected game's Pokédex; `undefined` while unknown, `null` when absent. */
  protected readonly regionalNumber = signal<number | null | undefined>(undefined);

  /** Game picked in the Pokédex list, or `null` when browsing every game. */
  protected readonly pokedexSlug = computed(() => this.list.pokedex());
  protected readonly game = computed(() => gameVersion(this.list.pokedex()));

  /** Version groups handed to the learnset; `null` means no game filter. */
  protected readonly learnsetGroups = computed(() => this.game()?.versionGroups ?? null);

  protected readonly visibleAbilities = computed(() => {
    const abilities = this.species()?.abilities ?? [];
    const game = this.game();

    return game
      ? abilities.filter((ability) => abilityExistsIn(ability, game.generation))
      : abilities;
  });

  protected readonly visibleEncounters = computed(() => {
    const game = this.game();

    return game
      ? this.encounters().filter((entry) => game.versionGroups.includes(entry.versionGroupSlug))
      : this.encounters();
  });

  protected readonly formatDexNumber = formatDexNumber;
  protected readonly typeBadgeClass = typeBadgeClass;

  private selectedFormId: number | null = null;
  private requestId = 0;

  private readonly parameters = toSignal(this.route.paramMap, {
    initialValue: this.route.snapshot.paramMap,
  });
  private readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  protected readonly statRows = computed<readonly StatRow[]>(() => {
    const stats = this.species()?.form.stats;
    if (!stats) {
      return [];
    }

    return STAT_DEFINITIONS.map((definition) => ({
      ...definition,
      value: stats[definition.key as keyof typeof stats],
    }));
  });

  protected readonly evYieldRows = computed<readonly StatRow[]>(() => {
    const yields = this.species()?.form.evYield;
    if (!yields) {
      return [];
    }

    return STAT_DEFINITIONS.map((definition) => ({
      ...definition,
      value: yields[definition.key as keyof typeof yields],
    })).filter((row) => row.value > 0);
  });

  protected readonly evYieldTotal = computed(() =>
    this.evYieldRows().reduce((total, row) => total + row.value, 0),
  );

  /** Position of the current species inside the list the user came from, if it is loaded. */
  private readonly neighbours = computed(() => {
    const id = this.species()?.speciesId;
    if (!id) {
      return null;
    }

    const items = this.list.items();
    const index = items.findIndex((entry) => entry.id === id);

    return index < 0
      ? null
      : { previous: items[index - 1] ?? null, next: items[index + 1] ?? null };
  });

  /** True when previous/next follow the filtered or scoped list instead of the national order. */
  protected readonly followsList = computed(
    () => this.neighbours() !== null && (this.list.hasFilters() || this.list.sort().length > 0),
  );

  protected readonly previousLink = computed<NeighbourLink | null>(() => {
    const context = this.neighbours();
    if (context) {
      return context.previous ? toNeighbourLink(context.previous) : null;
    }

    const id = this.species()?.speciesId ?? 0;
    return id > 1 ? { id: id - 1, label: String(id - 1), name: null } : null;
  });

  protected readonly nextLink = computed<NeighbourLink | null>(() => {
    const context = this.neighbours();
    if (context) {
      return context.next ? toNeighbourLink(context.next) : null;
    }

    const id = this.species()?.speciesId ?? 0;
    return id > 0 ? { id: id + 1, label: String(id + 1), name: null } : null;
  });

  protected readonly genderSplit = computed(() => {
    const rate = this.species()?.genderRate ?? -1;
    if (rate < 0) {
      return null;
    }

    const female = Math.round((rate / 8) * 100);
    return { female, male: 100 - female };
  });

  protected readonly effectGroups = computed<readonly EffectivenessGroup[]>(() => {
    const entries = this.species()?.effectiveness ?? [];
    if (entries.length === 0) {
      return [];
    }

    const sortTypes = (values: readonly TypeEffectiveness[]) =>
      [...values].sort((left, right) => left.attackingType.localeCompare(right.attackingType));

    return [
      {
        key: 'weaknesses',
        types: sortTypes(entries.filter((entry) => entry.multiplierPercent > 100)).sort(
          (left, right) => right.multiplierPercent - left.multiplierPercent,
        ),
      },
      {
        key: 'resistances',
        types: sortTypes(
          entries.filter((entry) => entry.multiplierPercent > 0 && entry.multiplierPercent < 100),
        ),
      },
      {
        key: 'immunities',
        types: sortTypes(entries.filter((entry) => entry.multiplierPercent === 0)),
      },
    ].filter((group) => group.types.length > 0);
  });

  protected readonly latestFlavor = computed<FlavorTextEntry | null>(() => {
    const entries = this.species()?.flavorTexts ?? [];
    if (entries.length === 0) {
      return null;
    }

    return [...entries].sort(
      (left, right) => right.generationId - left.generationId || right.versionId - left.versionId,
    )[0]!;
  });

  constructor() {
    let lastKey = '';
    effect(() => {
      const id = Number(this.parameters().get('id'));
      const language = this.language();
      // The chosen game changes the type chart, so it reloads the page too.
      this.list.pokedex();

      const key = `${id}|${language}`;
      if (key !== lastKey) {
        lastKey = key;
        this.selectedFormId = null;
      }

      void this.load(id, language);
    });

    // At the end of the loaded part of the list, fetch the next page so "next" keeps working.
    effect(() => {
      const context = this.neighbours();

      if (context && !context.next && this.list.hasMore()) {
        untracked(() => void this.list.loadMore());
      }
    });
  }

  /** Left/right arrows browse neighbours, Escape goes back to the list. */
  @HostListener('window:keydown', ['$event'])
  protected onKeydown(event: KeyboardEvent): void {
    if (
      event.defaultPrevented ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.shiftKey
    ) {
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

    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const link = event.key === 'ArrowLeft' ? this.previousLink() : this.nextLink();
      if (link) {
        event.preventDefault();
        void this.router.navigate(['/pokedex', link.id]);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      void this.router.navigate(['/pokedex'], { queryParams: this.list.queryParams() });
    }
  }

  /** Query parameters that bring the list back in the state the user left it. */
  protected listQueryParams(): Record<string, string> {
    return this.list.queryParams();
  }

  /** Leaves the selected game so every game's data is shown again. */
  protected showAllGames(): void {
    this.list.setPokedex(null);
  }

  protected retry(): void {
    void this.load(Number(this.parameters().get('id')), this.language());
  }

  protected selectForm(form: PokemonForm): void {
    this.selectedFormId = form.id;
    void this.load(this.species()?.speciesId ?? 0, this.language());
  }

  protected onFormChange(event: Event): void {
    const id = Number((event.target as HTMLSelectElement).value);
    const form = this.species()?.forms.find((entry) => entry.id === id);
    if (form) {
      this.selectForm(form);
    }
  }

  protected isSelectedForm(form: PokemonForm): boolean {
    return this.species()?.form.id === form.id;
  }

  protected toggleFavorite(): void {
    const id = this.species()?.speciesId;
    if (id) {
      void this.collection.toggle(id);
    }
  }

  protected favoriteLabel(): string {
    const id = this.species()?.speciesId ?? 0;
    return this.collection.isFavorite(id) ? 'pokedex.favorite.remove' : 'pokedex.favorite.add';
  }

  protected formBadges(form: PokemonForm): readonly string[] {
    const badges: string[] = [];
    if (form.isMega) {
      badges.push('pokedex.detail.form.mega');
    }
    if (form.isGigantamax) {
      badges.push('pokedex.detail.form.gigantamax');
    }
    if (form.isRegional) {
      badges.push('pokedex.detail.form.regional');
    }
    if (form.isDefault) {
      badges.push('pokedex.detail.form.default');
    }
    return badges;
  }

  protected statPercent(value: number): number {
    return Math.min(100, Math.round((value / 255) * 100));
  }

  protected statTier(value: number): string {
    if (value >= 120) {
      return 'bg-accent';
    }
    if (value >= 90) {
      return 'bg-emerald-500';
    }
    if (value >= 60) {
      return 'bg-amber-500';
    }
    return 'bg-rose-500';
  }

  protected multiplierLabel(percent: number): string {
    switch (percent) {
      case 0:
        return '0';
      case 25:
        return '×0.25';
      case 50:
        return '×0.5';
      case 200:
        return '×2';
      case 400:
        return '×4';
      default:
        return `×${percent / 100}`;
    }
  }

  protected formatHeight(decimetres: number): string {
    return `${this.formatMeasurement(decimetres / 10, 1)} m`;
  }

  protected formatWeight(hectograms: number): string {
    return `${this.formatMeasurement(hectograms / 10, 1)} kg`;
  }

  protected formatEggCycles(hatchCounter: number | null): string {
    return hatchCounter === null ? '—' : String(hatchCounter);
  }

  protected humanizeSlug(slug: string | null): string {
    if (!slug) {
      return '—';
    }

    return slug
      .split('-')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }

  /**
   * Resolves a dataset slug through the locale file and falls back to a
   * humanized slug when the translation is missing.
   */
  protected slugLabel(
    scope: 'growthRates' | 'colors' | 'shapes' | 'habitats' | 'versions',
    slug: string | null,
  ): string {
    if (!slug) {
      return '—';
    }

    const key = `pokedex.${scope}.${slug}`;
    const label = this.transloco.translate(key);
    return label === key ? this.humanizeSlug(slug) : label;
  }

  /** Builds the localized list of conditions attached to one evolution edge. */
  protected conditionParts(step: EvolutionStep): readonly string[] {
    const parts: string[] = [];
    const translate = (key: string, params?: Record<string, unknown>) =>
      this.transloco.translate(key, params);

    if (step.trigger === 'level-up' && step.minLevel !== null) {
      parts.push(translate('pokedex.detail.evolutions.trigger.level', { level: step.minLevel }));
    } else if (step.trigger === 'use-item') {
      parts.push(
        translate('pokedex.detail.evolutions.trigger.item', {
          item: this.humanizeSlug(step.triggerItem),
        }),
      );
    } else if (step.trigger === 'trade') {
      parts.push(translate('pokedex.detail.evolutions.trigger.trade'));
      if (step.tradeSpecies) {
        parts.push(
          translate('pokedex.detail.evolutions.trigger.tradeSpecies', {
            species: step.tradeSpecies,
          }),
        );
      }
    } else if (step.trigger === 'shed') {
      parts.push(translate('pokedex.detail.evolutions.trigger.shed'));
    } else if (step.trigger && !['level-up', 'use-item', 'trade', 'shed'].includes(step.trigger)) {
      parts.push(this.humanizeSlug(step.trigger));
    }

    if (step.heldItem) {
      parts.push(
        translate('pokedex.detail.evolutions.trigger.heldItem', {
          item: this.humanizeSlug(step.heldItem),
        }),
      );
    }
    if (step.minHappiness !== null) {
      parts.push(
        translate('pokedex.detail.evolutions.trigger.happiness', { value: step.minHappiness }),
      );
    }
    if (step.minAffection !== null) {
      parts.push(
        translate('pokedex.detail.evolutions.trigger.affection', { value: step.minAffection }),
      );
    }
    if (step.minBeauty !== null) {
      parts.push(translate('pokedex.detail.evolutions.trigger.beauty', { value: step.minBeauty }));
    }
    if (step.timeOfDay) {
      const timeKey = `pokedex.detail.evolutions.trigger.time.${step.timeOfDay}`;
      const time = translate(timeKey);
      parts.push(time === timeKey ? step.timeOfDay.replaceAll('-', ' ') : time);
    }
    if (step.gender) {
      parts.push(translate(GENDER_KEYS[step.gender] ?? 'pokedex.detail.evolutions.trigger.other'));
    }
    if (step.knownMove) {
      parts.push(translate('pokedex.detail.evolutions.trigger.move', { move: step.knownMove }));
    }
    if (step.knownMoveType) {
      parts.push(
        translate('pokedex.detail.evolutions.trigger.moveType', { type: step.knownMoveType }),
      );
    }
    if (step.location) {
      parts.push(
        translate('pokedex.detail.evolutions.trigger.location', {
          location: this.humanizeSlug(step.location),
        }),
      );
    }
    if (step.partySpecies) {
      parts.push(
        translate('pokedex.detail.evolutions.trigger.partySpecies', { species: step.partySpecies }),
      );
    }
    if (step.partyType) {
      parts.push(
        translate('pokedex.detail.evolutions.trigger.partyType', { type: step.partyType }),
      );
    }
    if (step.needsOverworldRain) {
      parts.push(translate('pokedex.detail.evolutions.trigger.rain'));
    }
    if (step.turnUpsideDown) {
      parts.push(translate('pokedex.detail.evolutions.trigger.upsideDown'));
    }
    if (step.relativePhysicalStats !== null) {
      const key =
        step.relativePhysicalStats > 0
          ? 'atkGtDef'
          : step.relativePhysicalStats < 0
            ? 'atkLtDef'
            : 'atkEqDef';
      parts.push(translate(`pokedex.detail.evolutions.trigger.${key}`));
    }
    if (parts.length === 0 && step.conditionExpression) {
      const expression = step.conditionExpression.trim();
      if (!expression.startsWith('{')) {
        parts.push(expression);
      }
    }
    if (parts.length === 0) {
      parts.push(translate('pokedex.detail.evolutions.trigger.other'));
    }

    return parts;
  }

  private formatMeasurement(value: number, digits: number): string {
    return new Intl.NumberFormat(this.language(), {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  }

  private async load(id: number, language: string): Promise<void> {
    if (!Number.isInteger(id) || id <= 0) {
      this.species.set(null);
      this.state.set('notFound');
      return;
    }

    const requestId = ++this.requestId;
    this.species.set(null);
    this.state.set('loading');

    try {
      const pokedex = this.list.pokedex();
      const species = await this.pokedex.pokemonDetail(
        id,
        this.selectedFormId,
        language,
        gameVersion(pokedex)?.generation ?? null,
      );
      if (requestId !== this.requestId) {
        return;
      }

      this.regionalNumber.set(undefined);
      if (species && pokedex) {
        this.pokedex
          .regionalNumber(species.speciesId, pokedex)
          .then((number) => {
            if (requestId === this.requestId) this.regionalNumber.set(number);
          })
          .catch(() => {});
      }

      this.species.set(species);
      this.state.set(species ? 'ready' : 'notFound');

      if (species) {
        this.catalog
          .speciesEncounters(species.speciesId, language)
          .then((encounters) => {
            if (requestId !== this.requestId) return;
            this.encounters.set(encounters);
          })
          .catch(() => {});
      } else {
        this.encounters.set([]);
      }
    } catch {
      if (requestId !== this.requestId) {
        return;
      }

      this.state.set('error');
    }
  }
}
