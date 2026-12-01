import { Injectable, computed, signal } from '@angular/core';

import type { SpeciesSummary } from './pokedex.models';

/** Maximum number of species that can be compared side by side. */
export const MAX_COMPARED_SPECIES = 3;

/** Compact copy of a species kept while the user builds a comparison. */
export interface ComparedSpecies {
  readonly id: number;
  readonly name: string;
  readonly nationalDexNumber: number;
  readonly types: readonly string[];
}

/** Holds the species picked in the list until the user opens the comparison. */
@Injectable({ providedIn: 'root' })
export class PokedexCompareService {
  readonly selection = signal<readonly ComparedSpecies[]>([]);
  readonly ids = computed(() => this.selection().map((entry) => entry.id));
  readonly isFull = computed(() => this.selection().length >= MAX_COMPARED_SPECIES);
  readonly max = MAX_COMPARED_SPECIES;

  isSelected(id: number): boolean {
    return this.selection().some((entry) => entry.id === id);
  }

  /** Adds or removes one species; adding is ignored once the limit is reached. */
  toggle(species: SpeciesSummary): void {
    if (this.isSelected(species.id)) {
      this.remove(species.id);
      return;
    }

    if (this.isFull()) {
      return;
    }

    this.selection.update((list) => [
      ...list,
      {
        id: species.id,
        name: species.name,
        nationalDexNumber: species.nationalDexNumber,
        types: species.types,
      },
    ]);
  }

  remove(id: number): void {
    this.selection.update((list) => list.filter((entry) => entry.id !== id));
  }

  clear(): void {
    this.selection.set([]);
  }
}
