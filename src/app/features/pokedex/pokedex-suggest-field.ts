import { Component, inject, input, output, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import {
  type FilterKind,
  type FilterOption,
  PokedexFilterLabels,
} from './pokedex-filter-labels.service';

const DEBOUNCE_MS = 150;

/**
 * Text field that suggests abilities or moves by name in the active language.
 * Picking a suggestion emits its slug; the field then empties so another one
 * can be added.
 */
@Component({
  selector: 'app-pokedex-suggest-field',
  imports: [TranslocoPipe],
  templateUrl: './pokedex-suggest-field.html',
})
export class PokedexSuggestField {
  private readonly labels = inject(PokedexFilterLabels);
  private readonly transloco = inject(TranslocoService);

  readonly kind = input.required<FilterKind>();
  readonly placeholder = input('');
  /** Unique prefix for the ARIA ids of the list. */
  readonly fieldId = input.required<string>();

  readonly picked = output<FilterOption>();

  protected readonly text = signal('');
  protected readonly options = signal<readonly FilterOption[]>([]);
  protected readonly open = signal(false);
  protected readonly searched = signal(false);
  protected readonly activeIndex = signal(-1);

  private readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });
  private timer?: ReturnType<typeof setTimeout>;
  private requestId = 0;

  protected onInput(value: string): void {
    this.text.set(value);
    this.activeIndex.set(-1);

    if (this.timer) {
      clearTimeout(this.timer);
    }

    if (value.trim().length === 0) {
      this.requestId += 1;
      this.options.set([]);
      this.searched.set(false);
      this.open.set(false);
      return;
    }

    this.timer = setTimeout(() => void this.search(value), DEBOUNCE_MS);
  }

  protected onKeydown(event: KeyboardEvent): void {
    const count = this.options().length;

    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        this.open.set(true);
        this.activeIndex.set(count === 0 ? -1 : (this.activeIndex() + 1) % count);
        break;
      case 'ArrowUp':
        event.preventDefault();
        this.activeIndex.set(count === 0 ? -1 : (this.activeIndex() - 1 + count) % count);
        break;
      case 'Enter': {
        const option = this.options()[this.activeIndex()] ?? this.options()[0];
        if (this.open() && option) {
          event.preventDefault();
          this.pick(option);
        }
        break;
      }
      case 'Escape':
        if (this.open()) {
          event.preventDefault();
          event.stopPropagation();
          this.open.set(false);
        }
        break;
    }
  }

  protected onFocus(): void {
    if (this.text().trim().length > 0 && this.searched()) {
      this.open.set(true);
    }
  }

  protected pick(option: FilterOption): void {
    this.labels.remember(this.kind(), option, this.language());
    this.picked.emit(option);
    this.text.set('');
    this.options.set([]);
    this.searched.set(false);
    this.open.set(false);
    this.activeIndex.set(-1);
  }

  protected optionId(index: number): string {
    return `${this.fieldId()}-option-${index}`;
  }

  private async search(value: string): Promise<void> {
    const requestId = ++this.requestId;
    const options = await this.labels.suggest(this.kind(), value, this.language());

    if (requestId !== this.requestId) {
      return;
    }

    this.options.set(options);
    this.searched.set(true);
    this.open.set(true);
  }
}
