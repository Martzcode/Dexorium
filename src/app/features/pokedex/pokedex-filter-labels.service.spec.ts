import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import type {
  AbilityListQuery,
  AbilityPage,
  MoveListQuery,
  MovePage,
} from '../catalog/catalog.models';
import { CatalogService } from '../catalog/catalog.service';
import { PokedexFilterLabels } from './pokedex-filter-labels.service';

interface Entry {
  readonly slug: string;
  readonly fr: string;
  readonly en: string;
}

const ABILITIES: readonly Entry[] = [
  { slug: 'blaze', fr: 'Brasier', en: 'Blaze' },
  { slug: 'intimidate', fr: 'Intimidation', en: 'Intimidate' },
  { slug: 'unnerve', fr: 'Tension', en: 'Unnerve' },
  { slug: 'sheer-force', fr: 'Sans limite', en: 'Sheer Force' },
];

const MOVES: readonly Entry[] = [
  { slug: 'fire-blast', fr: 'Déflagration', en: 'Fire Blast' },
  { slug: 'flamethrower', fr: 'Lance-Flammes', en: 'Flamethrower' },
  { slug: 'flare-blitz', fr: 'Boutefeu', en: 'Flare Blitz' },
];

/** Matches a search term against both languages, like the FTS index does. */
function matching(entries: readonly Entry[], search: string | null, lang: string) {
  const fold = (value: string) =>
    value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replaceAll('-', ' ');
  const term = fold(search ?? '');

  return entries
    .filter((entry) => [entry.fr, entry.en, entry.slug].some((name) => fold(name).includes(term)))
    .map((entry, index) => ({
      id: index + 1,
      slug: entry.slug,
      name: lang === 'fr' ? entry.fr : entry.en,
    }));
}

class FakeCatalog {
  readonly abilityQueries: AbilityListQuery[] = [];

  async listAbilities(query: AbilityListQuery): Promise<AbilityPage> {
    this.abilityQueries.push(query);
    const items = matching(ABILITIES, query.search, query.lang).map((entry) => ({
      ...entry,
      generationId: 3,
      isMainSeries: true,
      holderCount: 10,
    }));

    return { items, total: items.length, offset: 0, limit: query.limit };
  }

  async listMoves(query: MoveListQuery): Promise<MovePage> {
    const items = matching(MOVES, query.search, query.lang).map((entry) => ({
      ...entry,
      typeSlug: 'fire',
      damageClass: 'special',
      power: 90,
      accuracy: 100,
      pp: 15,
      generationId: 1,
    }));

    return { items, total: items.length, offset: 0, limit: query.limit };
  }
}

describe('PokedexFilterLabels', () => {
  let labels: PokedexFilterLabels;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: CatalogService, useClass: FakeCatalog },
      ],
    });
    labels = TestBed.inject(PokedexFilterLabels);
  });

  it('suggests localized names and keeps the English slug', async () => {
    const options = await labels.suggest('ability', 'intim', 'fr');

    expect(options).toEqual([{ slug: 'intimidate', name: 'Intimidation' }]);
  });

  it('finds an entry typed with its English name while the app is in French', async () => {
    const options = await labels.suggest('ability', 'intimidate', 'fr');

    expect(options.map((option) => option.slug)).toEqual(['intimidate']);
  });

  it('lists names that start with the text before names that merely contain it', async () => {
    const options = await labels.suggest('move', 'fl', 'en');

    // "Fire Blast" only matches through its French name, so it comes last.
    expect(options.map((option) => option.name)).toEqual([
      'Flamethrower',
      'Flare Blitz',
      'Fire Blast',
    ]);
  });

  it('ranks without caring about accents', async () => {
    const options = await labels.suggest('move', 'deflag', 'fr');

    expect(options.map((option) => option.slug)).toEqual(['fire-blast']);
  });

  it('returns nothing for blank text', async () => {
    expect(await labels.suggest('move', '   ', 'en')).toEqual([]);
  });

  it('shows a readable slug until the real name is known, then the localized name', async () => {
    expect(labels.name('ability', 'sheer-force', 'fr')).toBe('Sheer Force');

    await labels.ensure('ability', ['sheer-force'], 'fr');

    expect(labels.name('ability', 'sheer-force', 'fr')).toBe('Sans limite');
    expect(labels.name('ability', 'sheer-force', 'en')).toBe('Sheer Force');
  });

  it('does not look a name up twice', async () => {
    const catalog = TestBed.inject(CatalogService) as unknown as FakeCatalog;

    await labels.ensure('ability', ['blaze'], 'en');
    const calls = catalog.abilityQueries.length;
    await labels.ensure('ability', ['blaze'], 'en');

    expect(catalog.abilityQueries.length).toBe(calls);
  });

  it('resolves a localized name, an English name or a slug to the same slug', async () => {
    expect(await labels.resolve('ability', 'Intimidation', 'fr')).toBe('intimidate');
    expect(await labels.resolve('ability', 'intimidate', 'fr')).toBe('intimidate');
    expect(await labels.resolve('move', 'lance-flammes', 'fr')).toBe('flamethrower');
  });

  it('keeps unknown text as a lowercase slug so hand-written queries still work', async () => {
    expect(await labels.resolve('move', 'Some-Unknown-Move', 'en')).toBe('some-unknown-move');
  });
});
