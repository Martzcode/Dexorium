import { MAX_COMPARED_SPECIES, PokedexCompareService } from './pokedex-compare.service';
import type { SpeciesSummary } from './pokedex.models';

function species(id: number): SpeciesSummary {
  return {
    id,
    nationalDexNumber: id,
    slug: `species-${id}`,
    name: `Species ${id}`,
    types: ['fire'],
    stats: { hp: 1, attack: 1, defense: 1, spAtk: 1, spDef: 1, speed: 1 },
    bst: 6,
  };
}

describe('PokedexCompareService', () => {
  it('limits the comparison to three species', () => {
    const service = new PokedexCompareService();

    for (const id of [1, 2, 3, 4]) {
      service.toggle(species(id));
    }

    expect(MAX_COMPARED_SPECIES).toBe(3);
    expect(service.ids()).toEqual([1, 2, 3]);
    expect(service.isFull()).toBeTrue();
  });

  it('removes a species when it is toggled twice and frees a slot', () => {
    const service = new PokedexCompareService();

    for (const id of [1, 2, 3]) {
      service.toggle(species(id));
    }
    service.toggle(species(2));
    service.toggle(species(9));

    expect(service.ids()).toEqual([1, 3, 9]);
  });

  it('clears the selection', () => {
    const service = new PokedexCompareService();
    service.toggle(species(1));
    service.clear();

    expect(service.selection()).toEqual([]);
  });
});
