import type { EncounterSummary } from './catalog.models';
import {
  NO_FILTERS,
  areaLabel,
  filterEncounters,
  groupBySpecies,
  listMethods,
  listVersions,
  sortGroups,
} from './location-encounters';

function encounter(overrides: Partial<EncounterSummary> = {}): EncounterSummary {
  return {
    speciesId: 25,
    speciesSlug: 'pikachu',
    speciesName: 'Pikachu',
    versionSlug: 'red',
    versionName: 'Rouge',
    versionGroupSlug: 'red-blue',
    locationAreaSlug: 'viridian-forest-area',
    locationId: 155,
    locationName: 'Forêt de Jade',
    methodSlug: 'walk',
    methodName: 'Herbes hautes',
    minLevel: 3,
    maxLevel: 3,
    chance: 4,
    conditions: [],
    ...overrides,
  };
}

describe('groupBySpecies', () => {
  it('returns one group per species with the level range of its slots', () => {
    const groups = groupBySpecies([
      encounter({ minLevel: 3, maxLevel: 3, chance: 4 }),
      encounter({ minLevel: 5, maxLevel: 7, chance: 1 }),
      encounter({ speciesId: 10, speciesSlug: 'caterpie', speciesName: 'Chenipan', chance: 50 }),
    ]);

    expect(groups.length).toBe(2);
    const pikachu = groups.find((group) => group.speciesId === 25);
    expect(pikachu?.minLevel).toBe(3);
    expect(pikachu?.maxLevel).toBe(7);
    // The level slots of one area add up to a single chance.
    expect(pikachu?.bestChance).toBe(5);
    expect(pikachu?.details.length).toBe(1);
  });

  it('shares one detail row between games that give the same result', () => {
    const [group] = groupBySpecies([
      encounter({ versionSlug: 'red', versionName: 'Rouge' }),
      encounter({ versionSlug: 'blue', versionName: 'Bleu' }),
    ]);

    expect(group?.details.length).toBe(1);
    expect(group?.details[0]?.versions.map((version) => version.name)).toEqual(['Bleu', 'Rouge']);
    expect(group?.versions.length).toBe(2);
  });

  it('keeps separate rows for different methods and takes the best chance', () => {
    const [group] = groupBySpecies([
      encounter({ methodSlug: 'walk', methodName: 'Herbes hautes', chance: 10 }),
      encounter({ methodSlug: 'surf', methodName: 'Surf', chance: 40 }),
    ]);

    expect(group?.details.length).toBe(2);
    expect(group?.bestChance).toBe(40);
    expect(group?.methods.map((method) => method.slug).sort()).toEqual(['surf', 'walk']);
    // The most likely way comes first.
    expect(group?.details[0]?.methodSlug).toBe('surf');
  });

  it('caps the summed chance of one area at 100', () => {
    const [group] = groupBySpecies([encounter({ chance: 70 }), encounter({ chance: 60 })]);

    expect(group?.bestChance).toBe(100);
  });
});

describe('filterEncounters', () => {
  const entries = [
    encounter(),
    encounter({
      speciesId: 133,
      speciesSlug: 'eevee',
      speciesName: 'Évoli',
      versionSlug: 'blue',
      methodSlug: 'gift',
      locationAreaSlug: 'celadon-mansion',
    }),
  ];

  it('keeps everything without filters', () => {
    expect(filterEncounters(entries, NO_FILTERS).length).toBe(2);
  });

  it('filters by game, method and area', () => {
    expect(filterEncounters(entries, { ...NO_FILTERS, versionSlug: 'blue' }).length).toBe(1);
    expect(filterEncounters(entries, { ...NO_FILTERS, methodSlug: 'walk' }).length).toBe(1);
    expect(
      filterEncounters(entries, { ...NO_FILTERS, areaSlug: 'celadon-mansion' })[0]?.speciesId,
    ).toBe(133);
  });

  it('searches the species name without caring about accents or case', () => {
    expect(filterEncounters(entries, { ...NO_FILTERS, search: 'evoli' })[0]?.speciesId).toBe(133);
    expect(filterEncounters(entries, { ...NO_FILTERS, search: 'PIKA' })[0]?.speciesId).toBe(25);
    expect(filterEncounters(entries, { ...NO_FILTERS, search: 'zzz' }).length).toBe(0);
  });
});

describe('listing helpers', () => {
  it('lists games in release order', () => {
    const versions = listVersions([
      encounter({ versionSlug: 'gold', versionName: 'Or', versionGroupSlug: 'gold-silver' }),
      encounter({ versionSlug: 'red', versionName: 'Rouge', versionGroupSlug: 'red-blue' }),
    ]);

    expect(versions.map((version) => version.slug)).toEqual(['red', 'gold']);
  });

  it('lists the most frequent method first', () => {
    const methods = listMethods([
      encounter({ methodSlug: 'surf', methodName: 'Surf' }),
      encounter({ methodSlug: 'walk' }),
      encounter({ methodSlug: 'walk' }),
    ]);

    expect(methods.map((method) => method.slug)).toEqual(['walk', 'surf']);
    expect(methods[0]?.count).toBe(2);
  });
});

describe('sortGroups', () => {
  const groups = groupBySpecies([
    encounter({ speciesId: 1, speciesName: 'Zubat', minLevel: 10, maxLevel: 10, chance: 20 }),
    encounter({ speciesId: 2, speciesName: 'Abra', minLevel: 30, maxLevel: 30, chance: 60 }),
    encounter({ speciesId: 3, speciesName: 'Meowth', minLevel: 5, maxLevel: 5, chance: 40 }),
  ]);

  it('sorts by name, chance or level', () => {
    expect(sortGroups(groups, 'name').map((group) => group.speciesName)).toEqual([
      'Abra',
      'Meowth',
      'Zubat',
    ]);
    expect(sortGroups(groups, 'chance').map((group) => group.speciesName)).toEqual([
      'Abra',
      'Meowth',
      'Zubat',
    ]);
    expect(sortGroups(groups, 'level').map((group) => group.speciesName)).toEqual([
      'Meowth',
      'Zubat',
      'Abra',
    ]);
  });
});

describe('areaLabel', () => {
  it('returns null for the main area', () => {
    expect(areaLabel('kalos-route-2-area', 'kalos-route-2')).toBeNull();
    expect(areaLabel('kalos-route-2', 'kalos-route-2')).toBeNull();
  });

  it('drops the place prefix and capitalises floors', () => {
    expect(areaLabel('bell-tower-8f', 'bell-tower')).toBe('8F');
    expect(areaLabel('shoal-cave-b1f', 'shoal-cave')).toBe('B1F');
    expect(areaLabel('meteor-falls-back', 'meteor-falls')).toBe('Back');
    expect(areaLabel('hoenn-route-104-south-oras', 'hoenn-route-104')).toBe('South oras');
  });
});
