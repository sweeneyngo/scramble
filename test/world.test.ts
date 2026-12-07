import { describe, expect, it } from 'vitest';
import { runJob } from '../src/bench/run';
import { GOAL_STOP, KIND_STANDING, SPEED_CAP } from '../src/sim/constants';
import { AUTO_POLICIES, SCENARIO_IDS, defaultParams, type AutoPolicyId, type ScenarioId } from '../src/sim/params';
import { mulberry32 } from '../src/sim/rng';
import { SCENARIOS } from '../src/sim/scenarios';
import { Trip } from '../src/sim/trip';
import { World, integrate, stepWorld } from '../src/sim/world';
import { decodeParams, encodeParams } from '../src/ui/url';

function make(scenario: ScenarioId, policy: AutoPolicyId, crowd: AutoPolicyId = 'ttc', people = 150, seed = 5): World {
  const p = defaultParams();
  p.scenario = scenario;
  p.people = people;
  p.seed = seed;
  p.crowdPolicy = crowd;
  p.you.policy = policy;
  return new World(p);
}

const RUNAWAY = 2 * SPEED_CAP * 2;

function fingerprint(w: World): number {
  let h = 0;
  for (let i = 0; i < w.n; i++) h += (i + 1) * (w.x[i] * 1.3 + w.y[i] * 0.7 + w.vx[i] * 0.11 + w.vy[i] * 0.13);
  return h;
}

describe('world', () => {
  for (const scenario of SCENARIO_IDS) {
    it(`${scenario}: same seed gives the same run`, () => {
      const a = make(scenario, 'ttc');
      const b = make(scenario, 'ttc');
      for (let k = 0; k < 400; k++) {
        stepWorld(a);
        stepWorld(b);
      }
      expect(fingerprint(a)).toBe(fingerprint(b));
      const c = make(scenario, 'ttc', 'ttc', 150, 6);
      for (let k = 0; k < 400; k++) stepWorld(c);
      expect(fingerprint(c)).not.toBe(fingerprint(a));
    });

    for (const crowd of AUTO_POLICIES) {
      it(`${scenario} / crowd ${crowd}: state stays finite, speeds stay bounded, walls hold`, () => {
        const w = make(scenario, crowd === 'straight' ? 'orca' : crowd, crowd);
        for (let k = 0; k < 600; k++) {
          stepWorld(w);
          for (let i = 0; i < w.n; i++) {
            const s = Math.hypot(w.vx[i], w.vy[i]);
            expect(Number.isFinite(w.x[i] + w.y[i] + s)).toBe(true);
            expect(s).toBeLessThanOrEqual(RUNAWAY);
          }
          const corridor = w.scenario.corridor;
          if (corridor) {
            for (let i = 0; i < w.n; i++) {
              expect(w.y[i]).toBeGreaterThanOrEqual(corridor[0] - 1e-9);
              expect(w.y[i]).toBeLessThanOrEqual(corridor[1] + 1e-9);
            }
          }
        }
      });
    }
  }

  it('integration never lets anyone propel themselves past the cap', () => {
    const w = make('plaza', 'ttc', 'ttc', 300);
    const rng = mulberry32(4);
    for (let trial = 0; trial < 50; trial++) {
      for (let i = 0; i < w.n; i++) {
        w.vx[i] = (rng() - 0.5) * 6;
        w.vy[i] = (rng() - 0.5) * 6;
        w.ax[i] = (rng() - 0.5) * 400;
        w.ay[i] = (rng() - 0.5) * 400;
      }
      integrate(w);
      for (let i = 0; i < w.n; i++) expect(Math.hypot(w.vx[i], w.vy[i])).toBeLessThanOrEqual(w.v0[i] * SPEED_CAP + 1e-9);
    }
  });

  it('contacts are resolved: no deep overlaps persist', () => {
    const w = make('scramble', 'ttc', 'straight', 600);
    for (let k = 0; k < 800; k++) stepWorld(w);
    let worst = 0;
    for (let i = 0; i < w.n; i++)
      for (let j = i + 1; j < w.n; j++) {
        const gap = Math.hypot(w.x[j] - w.x[i], w.y[j] - w.y[i]) - w.r[i] - w.r[j];
        worst = Math.min(worst, gap);
      }
    expect(worst).toBeGreaterThan(-0.15);
  });
});

describe('trips', () => {
  it('a walker heading at someone standing still bumps them; an avoiding walker does not', () => {
    const p = defaultParams();
    p.scenario = 'plaza';
    p.people = 0;
    for (const [policy, expectBump] of [
      ['straight', true],
      ['ttc', false],
      ['orca', false],
      ['vision', false],
      ['plan', false],
    ] as const) {
      p.you.policy = policy;
      const w = new World(p);
      w.n = 1;
      const j = w.add(KIND_STANDING, 20, 20);
      w.v0[j] = 0;
      w.x[0] = 5;
      w.y[0] = 20;
      w.trip.active = false;
      w.goal(0, 5, 20, GOAL_STOP);
      let bumps = 0;
      for (let k = 0; k < 1600; k++) {
        stepWorld(w);
        bumps = w.trip.bumps;
        if (w.trip.results.length > 0) break;
      }
      expect(w.trip.results.length, policy).toBeGreaterThan(0);
      expect(bumps > 0, policy).toBe(expectBump);
    }
  });

  it('bench job is reproducible', () => {
    const p = defaultParams();
    p.scenario = 'plaza';
    p.people = 120;
    const a = runJob({ params: p, policy: 'ttc', seed: 3, trips: 1 });
    const b = runJob({ params: p, policy: 'ttc', seed: 3, trips: 1 });
    expect(a.trips).toEqual(b.trips);
    expect(a.trips.length).toBe(1);
  });
});

describe('url state', () => {
  it('round-trips params and ignores junk', () => {
    const p = defaultParams();
    p.scenario = 'cross';
    p.people = 333;
    p.you.policy = 'vision';
    p.you.tune.ttcTau0 = 2.5;
    p.waves = false;
    expect(decodeParams(encodeParams(p))).toEqual(p);
    const junk = decodeParams('scenario=mars&you.policy=teleport&people=NaN&you.speed=1.1&__proto__.x=1');
    expect(junk.scenario).toBe('scramble');
    expect(junk.you.policy).toBe('ttc');
    expect(junk.people).toBe(400);
    expect(junk.you.speed).toBe(1.1);
  });

  it('gives a place its own crowd size unless the link names one', () => {
    for (const id of SCENARIO_IDS) {
      const p = decodeParams(`scenario=${id}`);
      expect(p.people).toBe(SCENARIOS[id].people);
      expect(encodeParams(p)).toBe(id === 'scramble' ? '' : `scenario=${id}`);
      expect(decodeParams(encodeParams(p))).toEqual(p);
    }
    expect(decodeParams('scenario=sidewalk&people=400').people).toBe(400);
    expect(decodeParams('scenario=sidewalk&people=99999').people).toBe(SCENARIOS.sidewalk.maxPeople);
  });
});

describe('bump counting', () => {
  it('counts the start of each contact, not each frame of it', () => {
    const tr = new Trip();
    const frames: number[][] = [[5], [5], [5], [], [5], [5, 7], [7], []];
    const onsets = frames.map((touching) => {
      for (const j of touching) tr.touch({ j, yvx: 0, yvy: 0, ovx: 0, ovy: 0, nx: 1, ny: 0 });
      return tr.consumeTouches().onsets;
    });
    expect(onsets).toEqual([1, 0, 0, 0, 1, 1, 0, 0]);
  });
});
