import type { EncounterSummary } from '../catalog/catalog.models';
import { categoryOf, formatLevels, groupEncounters } from './encounter-groups';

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

describe('groupEncounters', () => {
  it('merges the level slots of one place into a range and adds their chances', () => {
    const [group] = groupEncounters([
      encounter({ minLevel: 3, maxLevel: 3, chance: 4 }),
      encounter({ minLevel: 5, maxLevel: 5, chance: 1 }),
    ]);

    expect(group.rows.length).toBe(1);
    expect(group.rows[0]).toEqual(
      jasmine.objectContaining({
        minLevel: 3,
        maxLevel: 5,
        chance: 5,
        locationName: 'Forêt de Jade',
      }),
    );
  });

  it('never reports more than 100%', () => {
    const [group] = groupEncounters([
      encounter({ chance: 70 }),
      encounter({ minLevel: 4, maxLevel: 4, chance: 60 }),
    ]);

    expect(group.rows[0].chance).toBe(100);
  });

  it('keeps the best area of a place instead of adding areas together', () => {
    const [group] = groupEncounters([
      encounter({ locationAreaSlug: 'north', chance: 10 }),
      encounter({ locationAreaSlug: 'south', chance: 30 }),
    ]);

    expect(group.rows.length).toBe(1);
    expect(group.rows[0].chance).toBe(30);
  });

  it('shares one row between games that give the same result', () => {
    const [group] = groupEncounters([
      encounter({ versionSlug: 'sword', versionName: 'Épée', versionGroupSlug: 'sword-shield' }),
      encounter({
        versionSlug: 'shield',
        versionName: 'Bouclier',
        versionGroupSlug: 'sword-shield',
      }),
    ]);

    expect(group.rows.length).toBe(1);
    expect(group.rows[0].versions.map((version) => version.name)).toEqual(['Bouclier', 'Épée']);
  });

  it('splits games that differ, such as version exclusives', () => {
    const [group] = groupEncounters([
      encounter({ versionSlug: 'sword', versionName: 'Épée', chance: 20 }),
      encounter({ versionSlug: 'shield', versionName: 'Bouclier', chance: 5 }),
    ]);

    expect(group.rows.map((row) => row.chance).sort()).toEqual([20, 5]);
  });

  it('lists versions in release order, not alphabetical order', () => {
    const [group] = groupEncounters([
      encounter({ versionSlug: 'sword', versionName: 'Épée', versionGroupSlug: 'sword-shield' }),
      encounter({ versionSlug: 'red', versionName: 'Rouge', versionGroupSlug: 'red-blue' }),
      encounter({ versionSlug: 'gold', versionName: 'Or', versionGroupSlug: 'gold-silver' }),
    ]);

    expect(group.rows[0].versions.map((version) => version.name)).toEqual(['Rouge', 'Or', 'Épée']);
  });

  it('keeps different conditions on separate rows', () => {
    const [group] = groupEncounters([
      encounter({ conditions: ['time-night'], chance: 10 }),
      encounter({ conditions: ['time-morning'], chance: 25 }),
    ]);

    expect(group.rows.length).toBe(2);
    expect(group.rows.map((row) => row.conditions)).toContain(['time-night']);
  });

  it('ignores the order in which conditions are listed', () => {
    const [group] = groupEncounters([
      encounter({ conditions: ['time-night', 'weather-fog'] }),
      encounter({ conditions: ['weather-fog', 'time-night'], minLevel: 9, maxLevel: 9, chance: 1 }),
    ]);

    expect(group.rows.length).toBe(1);
  });

  it('splits wild, fishing, special and raid sources, always in that order', () => {
    const groups = groupEncounters([
      encounter({ methodSlug: 'max-raid', locationId: 4, locationName: 'Tanière' }),
      encounter({ methodSlug: 'gift', locationId: 3, locationName: 'Labo' }),
      encounter({ methodSlug: 'old-rod', locationId: 2, locationName: 'Lac' }),
      encounter({ methodSlug: 'walk', locationId: 1, locationName: 'Route 1' }),
    ]);

    expect(groups.map((group) => group.category)).toEqual(['wild', 'fishing', 'special', 'raid']);
  });

  it('counts the places of a group once, however many ways lead there', () => {
    const [group] = groupEncounters([
      encounter({ methodSlug: 'walk' }),
      encounter({ methodSlug: 'surf', methodName: 'Surf' }),
      encounter({ locationId: 99, locationName: 'Route 2' }),
    ]);

    expect(group.rows.length).toBe(3);
    expect(group.locationCount).toBe(2);
  });

  it('sorts places alphabetically, ignoring accents and case', () => {
    const [group] = groupEncounters([
      encounter({ locationId: 1, locationName: 'Safrania' }),
      encounter({ locationId: 2, locationName: 'Bourg Palette' }),
      encounter({ locationId: 3, locationName: 'écorce' }),
    ]);

    expect(group.rows.map((row) => row.locationName)).toEqual([
      'Bourg Palette',
      'écorce',
      'Safrania',
    ]);
  });

  it('returns nothing for an empty list', () => {
    expect(groupEncounters([])).toEqual([]);
  });
});

describe('categoryOf', () => {
  it('sends unknown methods to the wild group', () => {
    expect(categoryOf('some-new-method')).toBe('wild');
    expect(categoryOf('surf')).toBe('wild');
    expect(categoryOf('super-rod')).toBe('fishing');
    expect(categoryOf('npc-trade')).toBe('special');
    expect(categoryOf('dynamax-adventure')).toBe('raid');
  });
});

describe('formatLevels', () => {
  it('shows a single level or a range', () => {
    expect(formatLevels(20, 20)).toBe('20');
    expect(formatLevels(3, 12)).toBe('3–12');
  });
});
