import { Component, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import type { EncounterSummary } from '../catalog/catalog.models';
import {
  type EncounterCategory,
  type EncounterRow,
  formatLevels,
  groupEncounters,
} from './encounter-groups';

/** Versions shown before the rest collapse into a "+N" pill. */
const VISIBLE_VERSIONS = 3;

/**
 * Where a Pokémon can be met, grouped by place instead of listed raw.
 *
 * Rows merge level slots and twin games, wild encounters come first, and the
 * rarer sources (fishing, gifts and events, raids) sit in collapsible groups.
 */
@Component({
  selector: 'app-species-encounters',
  imports: [RouterLink, TranslocoPipe],
  templateUrl: './species-encounters.html',
})
export class SpeciesEncounters {
  private readonly transloco = inject(TranslocoService);
  private readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  /** Encounters to show, already narrowed to the selected game. */
  readonly encounters = input.required<readonly EncounterSummary[]>();
  /** Encounters of every game: tells "no data" apart from "nothing in this game". */
  readonly totalCount = input(0);

  protected readonly groups = computed(() => groupEncounters(this.encounters()));
  protected readonly placeCount = computed(
    () => new Set(this.encounters().map((entry) => entry.locationId)).size,
  );

  /** `null` until the user toggles a group: the first group is then open by default. */
  private readonly toggled = signal<ReadonlySet<EncounterCategory> | null>(null);

  protected readonly formatLevels = formatLevels;
  protected readonly visibleVersions = VISIBLE_VERSIONS;

  protected isOpen(category: EncounterCategory): boolean {
    const open = this.toggled() ?? new Set([this.groups()[0]?.category]);
    return open.has(category);
  }

  protected toggle(category: EncounterCategory): void {
    const open = new Set(this.toggled() ?? [this.groups()[0]?.category]);

    if (!open.delete(category)) {
      open.add(category);
    }

    this.toggled.set(open as ReadonlySet<EncounterCategory>);
  }

  /** Translated condition, or a readable version of the slug when it has no translation yet. */
  protected conditionLabel(token: string): string {
    this.language();

    const key = `pokedex.encounters.conditions.${token}`;
    const label = this.transloco.translate(key);

    return label === key ? humanize(token) : label;
  }

  /** Names of the versions hidden behind the "+N" pill, for its tooltip. */
  protected hiddenVersions(row: EncounterRow): string {
    return row.versions
      .slice(VISIBLE_VERSIONS)
      .map((version) => version.name)
      .join(', ');
  }

  protected chanceWidth(chance: number): number {
    return Math.max(4, Math.min(100, chance));
  }
}

function humanize(slug: string): string {
  const text = slug.replaceAll('-', ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
