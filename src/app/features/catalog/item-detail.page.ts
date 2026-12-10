import { Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';

import { AppIcon } from '../../shared/icon/app-icon';
import { CatalogService } from './catalog.service';
import type { ItemDetail } from './catalog.models';

/** Highest berry flavour potency, used to scale the flavour bars. */
const MAX_FLAVOR_POTENCY = 40;

interface FlavorBar {
  readonly label: string;
  readonly potency: number;
  readonly width: number;
}

@Component({
  selector: 'app-item-detail',
  imports: [RouterLink, TranslocoPipe, AppIcon],
  templateUrl: './item-detail.page.html',
})
export class ItemDetailPage {
  private readonly route = inject(ActivatedRoute);
  private readonly catalog = inject(CatalogService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly language = toSignal(this.transloco.langChanges$, {
    initialValue: this.transloco.getActiveLang(),
  });

  protected readonly item = signal<ItemDetail | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'error'>('loading');

  protected readonly categoryLabel = computed(() =>
    this.label('items.categories', this.item()?.categorySlug),
  );
  protected readonly pocketLabel = computed(() =>
    this.label('items.pockets', this.item()?.pocketSlug),
  );
  protected readonly flingEffectLabel = computed(() =>
    this.label('items.flingEffects', this.item()?.flingEffectSlug),
  );
  protected readonly firmnessLabel = computed(() =>
    this.label('items.firmnesses', this.item()?.berry?.firmnessSlug),
  );
  protected readonly naturalGiftTypeLabel = computed(() =>
    this.label('pokedex.types', this.item()?.berry?.naturalGiftTypeSlug),
  );
  protected readonly flagLabels = computed(() =>
    (this.item()?.flags ?? []).map((flag) => this.label('items.flags', flag) ?? flag),
  );

  /** Detailed effect, only when it adds something to the short one. */
  protected readonly detailedEffect = computed(() => {
    const item = this.item();
    return item?.effect && item.effect !== item.shortEffect ? item.effect : null;
  });

  /** Flavour text, only when it differs from the effect texts already shown. */
  protected readonly flavorText = computed(() => {
    const item = this.item();
    const text = item?.description;
    return text && text !== item.shortEffect && text !== item.effect ? text : null;
  });

  protected readonly flavorBars = computed<readonly FlavorBar[]>(() => {
    this.language();
    return (this.item()?.berry?.flavors ?? [])
      .filter(([, potency]) => potency > 0)
      .map(([flavor, potency]) => ({
        label: this.label('items.flavors', flavor) ?? flavor,
        potency,
        width: Math.min(100, Math.round((potency / MAX_FLAVOR_POTENCY) * 100)),
      }));
  });

  constructor() {
    this.transloco.langChanges$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.load());
    this.load();
  }

  /** Berry size is stored in millimetres. */
  protected centimetres(millimetres: number | null): number | null {
    return millimetres === null ? null : millimetres / 10;
  }

  /** Translates `prefix.slug`, falling back to a readable version of the slug. */
  private label(prefix: string, slug: string | null | undefined): string | null {
    this.language();
    if (!slug) {
      return null;
    }
    const key = `${prefix}.${slug}`;
    const translated = this.transloco.translate(key);
    if (translated !== key) {
      return translated;
    }
    const words = slug.replace(/-/g, ' ');
    return words.charAt(0).toUpperCase() + words.slice(1);
  }

  private async load(): Promise<void> {
    const id = Number(this.route.snapshot.paramMap.get('id'));
    this.state.set('loading');
    try {
      const item = await this.catalog.itemDetail(id, this.language());
      this.item.set(item);
      this.state.set('ready');
    } catch {
      this.state.set('error');
    }
  }
}
