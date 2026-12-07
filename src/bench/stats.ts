import { mulberry32 } from '../sim/rng';
import type { TripResult } from '../sim/trip';

export interface Metric {
  readonly key: string;
  readonly label: string;
  readonly unit: string;
  readonly hint: string;
  readonly better: 'low' | 'high';
  readonly digits: number;
  of(t: TripResult): number;
}

export const METRICS: readonly Metric[] = [
  { key: 'bumps', label: 'bumps', unit: '/trip', hint: 'Times you touched someone, counted when contact starts.', better: 'low', digits: 2, of: (t) => t.collisions },
  { key: 'contact', label: 'contact', unit: 's', hint: 'Seconds spent touching anyone during the trip.', better: 'low', digits: 2, of: (t) => t.contact },
  { key: 'clear', label: 'closest', unit: 'm', hint: 'Smallest gap between your body and anyone else during the trip. Negative means overlap.', better: 'high', digits: 2, of: (t) => t.minClear },
  { key: 'delay', label: 'delay', unit: '%', hint: 'Extra time compared with walking the straight line at your preferred speed.', better: 'low', digits: 0, of: (t) => (t.time / Math.max(t.ideal, 1e-6) - 1) * 100 },
  { key: 'detour', label: 'detour', unit: '%', hint: 'Extra distance walked compared with the straight line.', better: 'low', digits: 1, of: (t) => (t.path / Math.max(t.dist, 1e-6) - 1) * 100 },
  { key: 'speed', label: 'speed change', unit: 'm/s²', hint: 'Mean absolute change in walking speed per second. How much you brake and surge.', better: 'low', digits: 2, of: (t) => t.speedEffort },
  { key: 'turn', label: 'turning', unit: '°/s', hint: 'Mean absolute change in heading per second. How much you weave.', better: 'low', digits: 1, of: (t) => t.turnRate },
  { key: 'stuck', label: 'stuck', unit: '%', hint: 'Trips that timed out before reaching the goal.', better: 'low', digits: 0, of: (t) => (t.timeout ? 100 : 0) },
];

export interface Estimate {
  mean: number;
  lo: number;
  hi: number;
  n: number;
}

function mean(xs: readonly number[]): number {
  let s = 0;
  for (const x of xs) s += x;
  return xs.length ? s / xs.length : NaN;
}

export function perSeed(seeds: readonly (readonly TripResult[])[], m: Metric): number[] {
  return seeds.filter((trips) => trips.length > 0).map((trips) => mean(trips.map((t) => m.of(t))));
}

export function bootstrap(values: readonly number[], resamples = 2000, seed = 7): Estimate {
  const n = values.length;
  if (n === 0) return { mean: NaN, lo: NaN, hi: NaN, n: 0 };
  const rng = mulberry32(seed);
  const means = new Float64Array(resamples);
  for (let b = 0; b < resamples; b++) {
    let s = 0;
    for (let k = 0; k < n; k++) s += values[Math.floor(rng() * n)];
    means[b] = s / n;
  }
  means.sort();
  return { mean: mean(values), lo: means[Math.floor(0.025 * resamples)], hi: means[Math.floor(0.975 * resamples)], n };
}
