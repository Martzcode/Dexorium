import { abilityExistsIn, gameVersion } from './pokedex-versions';

/** Pokédex slugs of the shipped reference database, national excluded. */
const DATABASE_POKEDEXES = [
  'kanto',
  'original-johto',
  'hoenn',
  'original-sinnoh',
  'extended-sinnoh',
  'updated-johto',
  'original-unova',
  'updated-unova',
  'conquest-gallery',
  'kalos-central',
  'kalos-coastal',
  'kalos-mountain',
  'updated-hoenn',
  'original-alola',
  'original-melemele',
  'original-akala',
  'original-ulaula',
  'original-poni',
  'updated-alola',
  'updated-melemele',
  'updated-akala',
  'updated-ulaula',
  'updated-poni',
  'letsgo-kanto',
  'galar',
  'isle-of-armor',
  'crown-tundra',
  'hisui',
  'paldea',
  'kitakami',
  'blueberry',
  'lumiose-city',
  'hyperspace',
  'champions',
];

/** Version group slugs of the shipped reference database. */
const DATABASE_VERSION_GROUPS = new Set([
  'red-blue',
  'yellow',
  'gold-silver',
  'crystal',
  'ruby-sapphire',
  'emerald',
  'firered-leafgreen',
  'diamond-pearl',
  'platinum',
  'heartgold-soulsilver',
  'black-white',
  'black-2-white-2',
  'x-y',
  'omega-ruby-alpha-sapphire',
  'sun-moon',
  'ultra-sun-ultra-moon',
  'lets-go-pikachu-lets-go-eevee',
  'sword-shield',
  'the-isle-of-armor',
  'the-crown-tundra',
  'brilliant-diamond-shining-pearl',
  'legends-arceus',
  'scarlet-violet',
  'the-teal-mask',
  'the-indigo-disk',
  'legends-za',
  'mega-dimension',
  'champions',
]);

describe('game versions', () => {
  it('maps every Pokédex of the database to a game', () => {
    const missing = DATABASE_POKEDEXES.filter((slug) => gameVersion(slug) === null);

    expect(missing).toEqual([]);
  });

  it('only references version groups that exist in the database', () => {
    const unknown = DATABASE_POKEDEXES.flatMap(
      (slug) => gameVersion(slug)?.versionGroups ?? [],
    ).filter((group) => !DATABASE_VERSION_GROUPS.has(group));

    expect(unknown).toEqual([]);
  });

  it('keeps the national dex and unknown slugs unfiltered', () => {
    expect(gameVersion(null)).toBeNull();
    expect(gameVersion('national')).toBeNull();
    expect(gameVersion('some-future-dex')).toBeNull();
  });

  it('lets a DLC fall back to its base game', () => {
    expect(gameVersion('kitakami')?.versionGroups).toEqual(['the-teal-mask', 'scarlet-violet']);
    expect(gameVersion('isle-of-armor')?.versionGroups).toEqual([
      'the-isle-of-armor',
      'sword-shield',
    ]);
  });

  it('shares the games of an Alola island with its main Pokédex', () => {
    expect(gameVersion('original-akala')).toEqual(gameVersion('original-alola'));
    expect(gameVersion('updated-poni')).toEqual(gameVersion('updated-alola'));
  });

  it('uses the generation of the game for the type chart', () => {
    expect(gameVersion('kanto')?.generation).toBe(1);
    expect(gameVersion('updated-johto')?.generation).toBe(4);
    expect(gameVersion('paldea')?.generation).toBe(9);
  });
});

describe('abilityExistsIn', () => {
  const regular = { generationId: 3, isHidden: false };
  const hidden = { generationId: 3, isHidden: true };

  it('hides every ability before generation 3', () => {
    expect(abilityExistsIn(regular, 1)).toBeFalse();
    expect(abilityExistsIn(regular, 2)).toBeFalse();
    expect(abilityExistsIn(regular, 3)).toBeTrue();
  });

  it('hides abilities introduced after the selected generation', () => {
    expect(abilityExistsIn({ generationId: 6, isHidden: false }, 5)).toBeFalse();
    expect(abilityExistsIn({ generationId: 6, isHidden: false }, 6)).toBeTrue();
  });

  it('shows hidden abilities only from generation 5', () => {
    expect(abilityExistsIn(hidden, 4)).toBeFalse();
    expect(abilityExistsIn(hidden, 5)).toBeTrue();
  });
});
