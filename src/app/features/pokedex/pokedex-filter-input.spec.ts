import {
  MAX_STAT_BOUND,
  clampStatBound,
  parseGenerationList,
  parseStatBound,
} from './pokedex-filter-input';

describe('parseGenerationList', () => {
  it('reads single generations, lists and ranges', () => {
    expect(parseGenerationList('3')).toEqual([3]);
    expect(parseGenerationList('1,4')).toEqual([1, 4]);
    expect(parseGenerationList('2-5')).toEqual([2, 3, 4, 5]);
  });

  it('never returns a duplicate, so a generation is not toggled on then off', () => {
    expect(parseGenerationList('1,1')).toEqual([1]);
    expect(parseGenerationList('1-3,2-4')).toEqual([1, 2, 3, 4]);
  });

  it('ignores anything that is not a generation instead of producing NaN', () => {
    expect(parseGenerationList('x')).toEqual([]);
    expect(parseGenerationList('')).toEqual([]);
    expect(parseGenerationList('0,10,1.5,-2')).toEqual([]);
    expect(parseGenerationList('1-x')).toEqual([]);
    expect(parseGenerationList('1-2-3')).toEqual([]);
    expect(parseGenerationList('2,x,4')).toEqual([2, 4]);
  });

  it('reads a reversed range in order', () => {
    expect(parseGenerationList('5-3')).toEqual([3, 4, 5]);
  });
});

describe('parseStatBound', () => {
  it('returns null for an empty bound and the number for a good one', () => {
    expect(parseStatBound(undefined)).toBeNull();
    expect(parseStatBound('')).toBeNull();
    expect(parseStatBound('  ')).toBeNull();
    expect(parseStatBound('90')).toBe(90);
    expect(parseStatBound('0')).toBe(0);
  });

  it('refuses values the backend cannot take', () => {
    expect(parseStatBound('-1')).toBeUndefined();
    expect(parseStatBound('1.5')).toBeUndefined();
    expect(parseStatBound('abc')).toBeUndefined();
    expect(parseStatBound(String(MAX_STAT_BOUND + 1))).toBeUndefined();
    expect(parseStatBound('70000')).toBeUndefined();
  });
});

describe('clampStatBound', () => {
  it('keeps typed numbers in range and drops what is not a number', () => {
    expect(clampStatBound(90.7)).toBe(90);
    expect(clampStatBound(-5)).toBe(0);
    expect(clampStatBound(70000)).toBe(MAX_STAT_BOUND);
    expect(clampStatBound(Number.NaN)).toBeNull();
    expect(clampStatBound(Number.POSITIVE_INFINITY)).toBeNull();
  });
});
