import { Injectable, inject, signal } from '@angular/core';

import { CatalogService } from '../catalog/catalog.service';
import { defaultMoveQuery } from '../catalog/catalog.models';

/** Kind of catalogue entry a filter field searches. */
export type FilterKind = 'ability' | 'move';

/** One suggestion: the slug is what the filter stores, the name is what the user reads. */
export interface FilterOption {
  readonly slug: string;
  readonly name: string;
}

/** How many suggestions are shown, and how many are fetched to rank them. */
const SUGGESTION_COUNT = 8;
const FETCH_COUNT = 30;

/**
 * Bridges the ability and move filters, which store English slugs, and the
 * names the user reads and types in the active language.
 *
 * Names are cached per language so chips keep showing "Intimidation" instead of
 * `intimidate`, even when the slug comes from a shared link.
 */
@Injectable({ providedIn: 'root' })
export class PokedexFilterLabels {
  private readonly catalog = inject(CatalogService);
  private readonly names = signal<Readonly<Record<string, string>>>({});
  private readonly pending = new Set<string>();

  /** Localized name of a slug, or a readable version of the slug while it loads. */
  name(kind: FilterKind, slug: string, lang: string): string {
    return this.names()[cacheKey(kind, slug, lang)] ?? humanize(slug);
  }

  /** Records a name already known, e.g. the suggestion the user just picked. */
  remember(kind: FilterKind, option: FilterOption, lang: string): void {
    this.names.update((current) => ({
      ...current,
      [cacheKey(kind, option.slug, lang)]: option.name,
    }));
  }

  /** Suggests entries whose name (in any indexed language) matches the typed text. */
  async suggest(kind: FilterKind, term: string, lang: string): Promise<readonly FilterOption[]> {
    const trimmed = term.trim();
    if (trimmed.length === 0) {
      return [];
    }

    const options = await this.fetch(kind, trimmed, lang, FETCH_COUNT);
    const needle = normalize(trimmed);

    // The catalogue lists matches by id; show names that start with the text first.
    const ranked = [...options].sort(
      (left, right) =>
        rank(normalize(left.name), needle) - rank(normalize(right.name), needle) ||
        left.name.localeCompare(right.name, lang),
    );

    return ranked.slice(0, SUGGESTION_COUNT);
  }

  /** Looks up the names of slugs that are not cached yet (shared link, saved URL). */
  async ensure(kind: FilterKind, slugs: readonly string[], lang: string): Promise<void> {
    await Promise.all(
      slugs.map(async (slug) => {
        const key = cacheKey(kind, slug, lang);
        if (this.names()[key] !== undefined || this.pending.has(key)) {
          return;
        }

        this.pending.add(key);
        try {
          const options = await this.fetch(kind, slug.replaceAll('-', ' '), lang, 5);
          const match = options.find((option) => option.slug === slug);
          if (match) {
            this.remember(kind, match, lang);
          }
        } finally {
          this.pending.delete(key);
        }
      }),
    );
  }

  /**
   * Turns typed text (a localized name or a slug) into the slug to filter on.
   * Unknown text is kept as a lowercase slug so hand-written queries still work.
   */
  async resolve(kind: FilterKind, text: string, lang: string): Promise<string> {
    const typed = text.trim().toLowerCase();
    if (typed.length === 0) {
      return typed;
    }

    const options = await this.fetch(kind, typed.replaceAll('-', ' '), lang, 10);
    const exact = options.find(
      (option) => option.slug === typed || option.name.toLowerCase() === typed,
    );

    return (exact ?? options[0])?.slug ?? typed;
  }

  private async fetch(
    kind: FilterKind,
    term: string,
    lang: string,
    limit: number,
  ): Promise<readonly FilterOption[]> {
    try {
      const options =
        kind === 'ability'
          ? (
              await this.catalog.listAbilities({
                search: term,
                generations: [],
                offset: 0,
                limit,
                lang,
              })
            ).items.map((item) => ({ slug: item.slug, name: item.name }))
          : (
              await this.catalog.listMoves({
                ...defaultMoveQuery(lang),
                search: term,
                limit,
              })
            ).items.map((item) => ({ slug: item.slug, name: item.name }));

      this.names.update((current) => {
        const next = { ...current };
        for (const option of options) {
          next[cacheKey(kind, option.slug, lang)] = option.name;
        }
        return next;
      });

      return options;
    } catch {
      // Suggestions are a convenience: a failed lookup just shows nothing.
      return [];
    }
  }
}

function cacheKey(kind: FilterKind, slug: string, lang: string): string {
  return `${lang}|${kind}|${slug}`;
}

function humanize(slug: string): string {
  return slug
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

/** Lowercases and strips accents so "Lame" matches "lâme". */
function normalize(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

/** 0 = exact, 1 = starts with, 2 = contains. */
function rank(name: string, needle: string): number {
  if (name === needle) return 0;
  return name.startsWith(needle) ? 1 : 2;
}
