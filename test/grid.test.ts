import { describe, expect, it } from 'vitest';
import { Grid } from '../src/sim/grid';
import { Neighbors, gatherAll, gatherGrid } from '../src/sim/neighbors';
import type { Self } from '../src/sim/policies';

const still = { vx: 0, vy: 0, ex: 0, ey: 0, vdes: 0, margin: 0, maxSpeed: 0, fovHalf: Math.PI };
import { mulberry32 } from '../src/sim/rng';

function cloud(seed: number, n: number, w: number, h: number) {
  const rng = mulberry32(seed);
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const vx = new Float64Array(n);
  const vy = new Float64Array(n);
  const r = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = -2 + rng() * (w + 4);
    y[i] = -2 + rng() * (h + 4);
    vx[i] = rng() - 0.5;
    vy[i] = rng() - 0.5;
    r[i] = 0.2 + 0.06 * rng();
  }
  return { x, y, vx, vy, r };
}

function ids(nb: Neighbors): number[] {
  return Array.from(nb.id.subarray(0, nb.n)).toSorted((a, b) => a - b);
}

describe('grid neighbour query', () => {
  for (const periodic of [0, 30]) {
    for (const fov of [360, 200, 120, 60]) {
      it(`matches brute force (periodic=${periodic}, fov=${fov})`, () => {
        for (let seed = 1; seed <= 20; seed++) {
          const n = 300;
          const c = cloud(seed, n, 30, 12);
          const grid = new Grid(n, { width: 30, height: 12, periodic });
          grid.build(c.x, c.y, n, c.vx, c.vy, c.r);
          const rng = mulberry32(seed + 99);
          for (let trial = 0; trial < 30; trial++) {
            const i = Math.floor(rng() * n);
            const heading = rng() * Math.PI * 2;
            const s: Self = {
              ...still,
              i,
              x: c.x[i],
              y: c.y[i],
              r: c.r[i],
              sense: 0.5 + rng() * 7,
              cosHalf: fov >= 360 ? -2 : Math.cos((fov * Math.PI) / 360),
              hx: Math.cos(heading),
              hy: Math.sin(heading),
            };
            const a = new Neighbors();
            const b = new Neighbors();
            gatherGrid(s, grid, a);
            gatherAll(s, n, periodic, c, 0, c.r, b);
            expect(ids(a)).toEqual(ids(b));
          }
        }
      });
    }
  }
});

describe('delayed perception', () => {
  it('extrapolating a stale view by velocity × delay recovers where constant-velocity walkers are now', () => {
    const n = 40;
    const now = cloud(7, n, 30, 12);
    const delay = 0.4;
    const stale = { x: now.x.map((x, i) => x - now.vx[i] * delay), y: now.y.map((y, i) => y - now.vy[i] * delay), vx: now.vx, vy: now.vy };
    const s: Self = { ...still, i: 0, x: now.x[0], y: now.y[0], r: now.r[0], sense: 50, cosHalf: -2, hx: 1, hy: 0 };
    const seen = new Neighbors();
    const truth = new Neighbors();
    gatherAll(s, n, 0, stale, delay, now.r, seen);
    gatherAll(s, n, 0, now, 0, now.r, truth);
    expect(seen.n).toBe(truth.n);
    for (let k = 0; k < seen.n; k++) {
      expect(seen.px[k]).toBeCloseTo(truth.px[k], 9);
      expect(seen.py[k]).toBeCloseTo(truth.py[k], 9);
    }
    const raw = new Neighbors();
    gatherAll(s, n, 0, stale, 0, now.r, raw);
    expect(Math.abs(raw.px[3] - truth.px[3]) + Math.abs(raw.py[3] - truth.py[3])).toBeGreaterThan(1e-3);
  });
});
