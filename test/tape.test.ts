import { describe, expect, it } from 'vitest';
import { DT } from '../src/sim/constants';
import { defaultParams } from '../src/sim/params';
import { World, stepWorld } from '../src/sim/world';
import { Tape } from '../src/ui/tape';

describe('replay tape', () => {
  const w = new World(defaultParams());
  const tape = new Tape(w.cap);
  const seen: { t: number; x: Float64Array; y: Float64Array }[] = [];
  for (let k = 0; k < 400; k++) {
    stepWorld(w);
    tape.record(w);
    seen.push({ t: w.t, x: w.x.slice(0, w.n), y: w.y.slice(0, w.n) });
  }

  it('plays back the frame recorded at a given time', () => {
    const screen = new World(w.params, w.cap);
    const want = seen[seen.length - 50];
    tape.play(want.t, screen, -Infinity);
    expect(screen.t).toBeCloseTo(want.t, 9);
    for (let i = 0; i < w.n; i++) {
      expect(screen.x[i]).toBeCloseTo(want.x[i], 4);
      expect(screen.y[i]).toBeCloseTo(want.y[i], 4);
    }
  });

  it('keeps only the last six seconds', () => {
    const [from, to] = tape.span(0, Infinity);
    expect(to).toBeCloseTo(w.t, 9);
    expect(to - from).toBeCloseTo(6 - DT, 6);
  });

  it('logs every bump with whom and when', () => {
    expect(tape.bumps.length).toBe(w.trip.bumps);
    for (const b of tape.bumps) expect(b.j).toBeGreaterThan(0);
  });
});
