import { Component, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { PokedexStore } from './pokedex.store';

/**
 * Game picker shared by the list and the species page.
 *
 * The choice is held by the Pokédex store: it scopes the list to that game's
 * Pokédex and filters the species page (moves, locations, type chart,
 * abilities) to the same game.
 */
@Component({
  selector: 'app-pokedex-version-select',
  imports: [TranslocoPipe],
  templateUrl: './pokedex-version-select.html',
})
export class PokedexVersionSelect {
  protected readonly store = inject(PokedexStore);
  private readonly transloco = inject(TranslocoService);
  private readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  constructor() {
    void this.store.loadPokedexes();
  }

  protected onChange(event: Event): void {
    this.store.setPokedex((event.target as HTMLSelectElement).value || null);
  }

  /** Games using a Pokédex, falling back to a humanized slug for unknown ones. */
  protected label(slug: string): string {
    this.language();

    const key = `pokedex.dexes.${slug}`;
    const label = this.transloco.translate(key);
    if (label !== key) {
      return label;
    }

    return slug
      .split('-')
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
}
