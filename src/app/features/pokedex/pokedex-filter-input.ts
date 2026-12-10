/** Number of the first and the last generation the Pokédex knows. */
const FIRST_GENERATION = 1;
const LAST_GENERATION = 9;

/** Largest value a stat filter accepts: far above any real stat or base stat total. */
export const MAX_STAT_BOUND = 2000;

/**
 * Generations named by text such as `3`, `1,4` or `2-5`, without duplicates and in order.
 *
 * Anything that is not a whole number between the first and the last generation is ignored, so
 * a typo never reaches the backend as `NaN`; a reversed range such as `5-2` reads as `2-5`.
 */
export function parseGenerationList(raw: string): number[] {
  const generations = new Set<number>();

  for (const part of raw.split(',')) {
    const bounds = part.split('-').map((value) => (value.trim() === '' ? NaN : Number(value)));

    if (bounds.length > 2 || !bounds.every(isGeneration)) {
      continue;
    }

    const start = Math.min(...bounds);
    const end = Math.max(...bounds);
    for (let generation = start; generation <= end; generation++) {
      generations.add(generation);
    }
  }

  return [...generations].sort((left, right) => left - right);
}

function isGeneration(value: number): boolean {
  return Number.isInteger(value) && value >= FIRST_GENERATION && value <= LAST_GENERATION;
}

/**
 * One bound of a stat range typed in a field or read from the address bar.
 *
 * Returns `null` for an empty bound, `undefined` when the text is not a usable bound (negative,
 * fractional, not a number, or above {@link MAX_STAT_BOUND}), and the number otherwise.
 */
export function parseStatBound(raw: string | undefined): number | null | undefined {
  if (raw === undefined || raw.trim() === '') {
    return null;
  }

  const value = Number(raw);
  return Number.isInteger(value) && value >= 0 && value <= MAX_STAT_BOUND ? value : undefined;
}

/** Keeps a typed number inside what the backend accepts; `null` when it is not a number. */
export function clampStatBound(value: number): number | null {
  return Number.isFinite(value) ? Math.min(MAX_STAT_BOUND, Math.max(0, Math.trunc(value))) : null;
}
