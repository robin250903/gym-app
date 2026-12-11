import type { WeightMode } from '../db/types';
import { roundW } from '../lib/format';

const EPS = 1e-6;

export function sortedList(mode: Extract<WeightMode, { kind: 'liste' }>): number[] {
  return [...mode.weights].sort((a, b) => a - b);
}

/** Nächstes (höheres) Gewicht laut Gewichtsmodus. null = es gibt kein höheres. */
export function nextWeight(w: number | null, mode: WeightMode): number | null {
  if (w == null) return null;
  switch (mode.kind) {
    case 'schritt':
    case 'koerpergewicht':
      return mode.step > 0 ? roundW(w + mode.step) : null;
    case 'liste':
      return sortedList(mode).find((x) => x > w + EPS) ?? null;
  }
}

/** Nächstniedrigeres Gewicht (für den Minus-Button). */
export function prevWeight(w: number | null, mode: WeightMode): number | null {
  if (w == null) return null;
  switch (mode.kind) {
    case 'schritt':
      return mode.step > 0 ? Math.max(0, roundW(w - mode.step)) : w;
    case 'koerpergewicht':
      return mode.step > 0 ? Math.max(0, roundW(w - mode.step)) : w;
    case 'liste': {
      const lower = sortedList(mode).filter((x) => x < w - EPS);
      return lower.length ? lower[lower.length - 1] : w;
    }
  }
}

/** Plus-Button: bei Listen-Modus und unbekanntem Gewicht das kleinste Gewicht. */
export function stepUp(w: number | null, mode: WeightMode): number {
  if (w == null) {
    if (mode.kind === 'liste') return sortedList(mode)[0] ?? 0;
    return mode.kind === 'koerpergewicht' ? mode.step : 0;
  }
  return nextWeight(w, mode) ?? w;
}

export function stepDown(w: number | null, mode: WeightMode): number {
  if (w == null) return mode.kind === 'liste' ? (sortedList(mode)[0] ?? 0) : 0;
  return prevWeight(w, mode) ?? w;
}

export const sameWeight = (a: number | null, b: number | null): boolean =>
  a == null || b == null ? a === b : Math.abs(a - b) < EPS;

/** Reduziert ein Gewicht für einen Deload (Standard −10 %) passend zum Gewichtsmodus. */
export function deloadWeight(w: number | null, mode: WeightMode, ratio = 0.9): number | null {
  if (w == null || w <= 0) return w;
  const target = w * ratio;
  let reduced: number;
  switch (mode.kind) {
    case 'schritt':
    case 'koerpergewicht':
      reduced = mode.step > 0 ? Math.max(0, roundW(Math.round(target / mode.step) * mode.step)) : roundW(target);
      break;
    case 'liste': {
      const list = sortedList(mode);
      const fit = list.filter((x) => x <= target + EPS);
      reduced = fit.length ? fit[fit.length - 1] : (list[0] ?? 0);
      break;
    }
  }
  if (sameWeight(reduced, w)) return prevWeight(w, mode) ?? reduced;
  return reduced;
}
