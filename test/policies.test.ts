import { describe, expect, it } from 'vitest';
import { DT } from '../src/sim/constants';
import { Neighbors } from '../src/sim/neighbors';
import { Lines, buildLines, solve } from '../src/sim/orca';
import { DEFAULT_TUNING } from '../src/sim/params';
import { plan, socialForce, straight, timeToCollision, ttcForce, vision, type Self, type Steer } from '../src/sim/policies';
import { mulberry32 } from '../src/sim/rng';

function walker(over: Partial<Self> = {}): Self {
  return { i: 0, x: 0, y: 0, vx: 1.3, vy: 0, ex: 1, ey: 0, vdes: 1.3, r: 0.25, margin: 0, maxSpeed: 1.7, hx: 1, hy: 0, fovHalf: Math.PI, sense: 6, cosHalf: -2, ...over };
}

function one(px: number, py: number, vx: number, vy: number, r = 0.25): Neighbors {
  const nb = new Neighbors();
  nb.n = 1;
  nb.id[0] = 1;
  nb.px[0] = px;
  nb.py[0] = py;
  nb.vx[0] = vx;
  nb.vy[0] = vy;
  nb.r[0] = r;
  nb.d2[0] = px * px + py * py;
  return nb;
}

describe('time to collision', () => {
  it('is gap over closing speed when head on', () => {
    expect(timeToCollision(5, 0, 2, 0, 0.5)).toBeCloseTo(2.25, 10);
  });
  it('is infinite when moving apart or passing wide', () => {
    expect(timeToCollision(5, 0, -1, 0, 0.5)).toBe(Infinity);
    expect(timeToCollision(5, 2, 1, 0, 0.5)).toBe(Infinity);
  });
  it('is zero when already overlapping', () => {
    expect(timeToCollision(0.3, 0, 1, 0, 0.5)).toBe(0);
  });
});

const someoneAhead = (): Neighbors => one(4, 0.3, -1.3, 0);

describe('steering pushes away from a near miss', () => {
  const cases: [string, Steer][] = [
    ['social force', socialForce],
    ['ttc', ttcForce],
    ['vision', vision],
    ['look-ahead', plan],
  ];
  for (const [name, f] of cases) {
    it(`${name} steers to the free side and does not speed up`, () => {
      const out = { x: 0, y: 0 };
      f(walker(), someoneAhead(), DEFAULT_TUNING, out);
      expect(out.y).toBeLessThan(0);
      expect(out.x).toBeLessThanOrEqual(1e-9);
    });
  }
  it('look-ahead walks straight at the goal when nobody is near', () => {
    const out = { x: 0, y: 0 };
    const s = walker();
    plan(s, new Neighbors(), DEFAULT_TUNING, out);
    const free = { x: 0, y: 0 };
    straight(s, free);
    expect(out.x).toBeCloseTo(free.x, 12);
    expect(out.y).toBeCloseTo(free.y, 12);
  });
  it('look-ahead stops rather than walk into someone it cannot pass', () => {
    const out = { x: 0, y: 0 };
    const s = walker();
    const wall = new Neighbors();
    for (let k = -8; k <= 8; k++) wall.push(k + 8, 0.9, 0.3 * k, 0, 0, 0.23, 0.81 + 0.09 * k * k);
    for (let k = -8; k <= 8; k++) for (const side of [-1, 1]) wall.push(100 + k, 0.3 * k, side * 0.9, 0, 0, 0.23, 0.81 + 0.09 * k * k);
    plan(s, wall, DEFAULT_TUNING, out);
    expect(out.x).toBeLessThan(0);
  });
  it('ttc ignores someone walking away', () => {
    const out = { x: 0, y: 0 };
    ttcForce(walker(), one(3, 0, 2, 0), DEFAULT_TUNING, out);
    expect(out.x).toBeCloseTo(0, 12);
    expect(out.y).toBeCloseTo(0, 12);
  });
});

describe('ORCA linear program', () => {
  it('returns a velocity inside every half-plane when they share a point inside the speed limit', () => {
    const rng = mulberry32(3);
    const L = new Lines();
    const out = { x: 0, y: 0 };
    let checked = 0;
    for (let trial = 0; trial < 3000; trial++) {
      L.n = 0;
      const k = 1 + Math.floor(rng() * 8);
      const fr = rng() * 1.9;
      const fa = rng() * Math.PI * 2;
      const fx = fr * Math.cos(fa);
      const fy = fr * Math.sin(fa);
      for (let q = 0; q < k; q++) {
        const ang = rng() * Math.PI * 2;
        const dx = Math.cos(ang);
        const dy = Math.sin(ang);
        const slack = rng() * 0.8;
        L.push(fx + slack * dy, fy - slack * dx, dx, dy);
        expect(dx * (L.py[q] - fy) - dy * (L.px[q] - fx)).toBeLessThanOrEqual(1e-12);
      }
      solve(L, 2, rng() * 4 - 2, rng() * 4 - 2, out);
      expect(Math.hypot(out.x, out.y)).toBeLessThanOrEqual(2 + 1e-6);
      for (let q = 0; q < L.n; q++) {
        const viol = L.dx[q] * (L.py[q] - out.y) - L.dy[q] * (L.px[q] - out.x);
        expect(viol).toBeLessThanOrEqual(1e-6);
      }
      checked++;
    }
    expect(checked).toBe(3000);
  });

  it('two ORCA walkers heading straight at each other never touch', () => {
    const rng = mulberry32(11);
    for (let trial = 0; trial < 50; trial++) {
      const pos = [
        [0, 0],
        [8, (rng() - 0.5) * 0.2],
      ];
      const vel = [
        [1.3, 0],
        [-1.3, 0],
      ];
      const goals = [
        [1, 0],
        [-1, 0],
      ];
      const L = new Lines();
      let minGap = Infinity;
      for (let step = 0; step < 600; step++) {
        const next: number[][] = [];
        for (let a = 0; a < 2; a++) {
          const b = 1 - a;
          const s = walker({ vx: vel[a][0], vy: vel[a][1], ex: goals[a][0], ey: goals[a][1], maxSpeed: 1.7 });
          const nb = one(pos[b][0] - pos[a][0], pos[b][1] - pos[a][1], vel[b][0], vel[b][1]);
          buildLines(s, nb, 2, 10, L);
          const v = { x: 0, y: 0 };
          solve(L, s.maxSpeed, s.vdes * s.ex, s.vdes * s.ey, v);
          next.push([v.x, v.y]);
        }
        for (let a = 0; a < 2; a++) {
          vel[a] = next[a];
          pos[a][0] += vel[a][0] * DT;
          pos[a][1] += vel[a][1] * DT;
        }
        minGap = Math.min(minGap, Math.hypot(pos[1][0] - pos[0][0], pos[1][1] - pos[0][1]) - 0.5);
      }
      expect(minGap).toBeGreaterThan(-1e-3);
    }
  });
});
