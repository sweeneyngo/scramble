import { DT, GOAL_DIR, GOAL_PASS, GOAL_STOP, type Goal } from '../sim/constants';
import type { World } from '../sim/world';

const LEN = Math.round(6 / DT);
const BUMP_CAP = 5000;

interface Frame {
  t: number;
  n: number;
  green: boolean;
  clock: number;
  goal: Goal;
  gx: number;
  gy: number;
  trip: boolean;
  tx: number;
  ty: number;
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  readonly r: Float32Array;
  readonly kind: Uint8Array;
}

export interface Bump {
  readonly t: number;
  readonly j: number;
  readonly x: number;
  readonly y: number;
}

const GOALS = [GOAL_DIR, GOAL_PASS, GOAL_STOP] as const;
const goalOf = (mode: number): Goal => GOALS.find((g) => g === mode) ?? GOAL_STOP;

export class Tape {
  private readonly frames: Frame[];
  private head = -1;
  private count = 0;
  readonly bumps: Bump[] = [];

  constructor(cap: number) {
    const f32 = (): Float32Array => new Float32Array(cap);
    this.frames = Array.from({ length: LEN }, () => ({ t: 0, n: 0, green: true, clock: 0, goal: GOAL_STOP, gx: 0, gy: 0, trip: false, tx: 0, ty: 0, x: f32(), y: f32(), vx: f32(), vy: f32(), r: f32(), kind: new Uint8Array(cap) }));
  }

  record(w: World): void {
    this.head = (this.head + 1) % LEN;
    this.count = Math.min(this.count + 1, LEN);
    const f = this.frames[this.head];
    const n = w.n;
    for (const k of ['x', 'y', 'vx', 'vy', 'r', 'kind'] as const) f[k].set(w[k].subarray(0, n));
    Object.assign(f, { t: w.t, n, green: w.green, clock: w.signalClock, goal: goalOf(w.goalMode[0]), gx: w.gx[0], gy: w.gy[0], trip: w.trip.active, tx: w.trip.tx, ty: w.trip.ty });
    for (const c of w.trip.fresh) this.bumps.push({ t: w.t, j: c.j, x: w.x[0], y: w.y[0] });
    if (this.bumps.length > BUMP_CAP) this.bumps.shift();
  }

  span(from: number, to: number): readonly [number, number] {
    const oldest = this.frames[(this.head - this.count + 1 + LEN) % LEN].t;
    const newest = this.frames[this.head].t;
    return [Math.max(oldest, from), Math.min(newest, to)];
  }

  play(t: number, screen: World, lastBump: number): void {
    const back = Math.min(this.count - 1, Math.max(0, Math.round((this.frames[this.head].t - t) / DT)));
    const f = this.frames[(this.head - back + LEN) % LEN];
    const n = f.n;
    for (const k of ['x', 'y', 'vx', 'vy', 'r', 'kind'] as const) screen[k].set(f[k].subarray(0, n));
    screen.prevX.set(screen.x);
    screen.prevY.set(screen.y);
    screen.n = n;
    screen.t = f.t;
    screen.green = f.green;
    screen.signalClock = f.clock;
    screen.goal(0, f.gx, f.gy, f.goal);
    Object.assign(screen.trip, { active: f.trip, tx: f.tx, ty: f.ty, lastBump });
  }
}
