import {
  ARRIVE_STOP,
  CELL,
  DT,
  GOAL_DIR,
  GOAL_POINT,
  KIND_CROWD,
  MAX_DELAY,
  SPEED_CAP,
  SPEED_MEAN,
  SPEED_SD,
  WALL_A,
  WALL_B,
  type Arrival,
  type GoalMode,
  type Kind,
} from './constants';
import { Grid } from './grid';
import { Neighbors, gatherAll, gatherGrid, type Sensing, type View } from './neighbors';
import { orca } from './orca';
import { CROWD_WALKER, type Params, type PolicyId, type Walker } from './params';
import { socialForce, straight, ttcForce, vision, type Self, type Vec } from './policies';
import { gaussian, mulberry32, type Rng } from './rng';
import { SCENARIOS, type Scenario } from './scenarios';
import { Trip, updateTrip } from './trip';

class Frame implements View {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  constructor(cap: number) {
    this.x = new Float64Array(cap);
    this.y = new Float64Array(cap);
    this.vx = new Float64Array(cap);
    this.vy = new Float64Array(cap);
  }
}

export class History {
  private readonly frames: Frame[];
  private head = -1;
  private count = 0;

  constructor(len: number, cap: number) {
    this.frames = Array.from({ length: len }, () => new Frame(cap));
  }

  push(w: World): void {
    this.head = (this.head + 1) % this.frames.length;
    const f = this.frames[this.head];
    const n = w.n;
    f.x.set(w.x.subarray(0, n));
    f.y.set(w.y.subarray(0, n));
    f.vx.set(w.vx.subarray(0, n));
    f.vy.set(w.vy.subarray(0, n));
    this.count = Math.min(this.count + 1, this.frames.length);
  }

  back(steps: number): View {
    const s = Math.min(steps, this.count - 1);
    const len = this.frames.length;
    return this.frames[(this.head - s + len) % len];
  }
}

export class World {
  readonly cap: number;
  n = 0;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
  readonly ax: Float64Array;
  readonly ay: Float64Array;
  readonly prevX: Float64Array;
  readonly prevY: Float64Array;
  readonly r: Float64Array;
  readonly v0: Float64Array;
  readonly gx: Float64Array;
  readonly gy: Float64Array;
  readonly kind: Uint8Array;
  readonly phase: Uint8Array;
  readonly goalMode: Uint8Array;
  readonly slow: Uint8Array;
  readonly tag: Int8Array;
  readonly grid: Grid;
  readonly hist: History;
  readonly nb = new Neighbors();
  readonly rng: Rng;
  readonly scenario: Scenario;
  readonly trip: Trip;
  t = 0;
  green = true;
  signalClock = 0;
  manualX = 0;
  manualY = 0;
  manualSlow = false;

  constructor(
    readonly params: Params,
    blankCap = 0,
  ) {
    this.scenario = SCENARIOS[params.scenario];
    const cap = blankCap > 0 ? blankCap : Math.max(1, Math.floor(params.people)) + 1;
    this.cap = cap;
    this.x = new Float64Array(cap);
    this.y = new Float64Array(cap);
    this.vx = new Float64Array(cap);
    this.vy = new Float64Array(cap);
    this.ax = new Float64Array(cap);
    this.ay = new Float64Array(cap);
    this.prevX = new Float64Array(cap);
    this.prevY = new Float64Array(cap);
    this.r = new Float64Array(cap);
    this.v0 = new Float64Array(cap);
    this.gx = new Float64Array(cap);
    this.gy = new Float64Array(cap);
    this.kind = new Uint8Array(cap);
    this.phase = new Uint8Array(cap);
    this.goalMode = new Uint8Array(cap);
    this.slow = new Uint8Array(cap);
    this.tag = new Int8Array(cap);
    this.grid = new Grid(cap);
    this.grid.configure(this.scenario.width, this.scenario.height, this.scenario.periodic, CELL, 3);
    this.hist = new History(Math.ceil(MAX_DELAY / DT) + 1, cap);
    this.rng = mulberry32(params.seed * 2654435761);
    this.trip = new Trip();
    if (blankCap > 0) return;
    this.scenario.populate(this);
    this.settle(40);
    this.prevX.set(this.x);
    this.prevY.set(this.y);
  }

  cloneNear(radius: number, params: Params): World {
    const L = this.scenario.periodic;
    const keep: number[] = [0];
    for (let i = 1; i < this.n; i++) {
      let dx = this.x[i] - this.x[0];
      if (L > 0) dx -= L * Math.round(dx / L);
      const dy = this.y[i] - this.y[0];
      if (dx * dx + dy * dy <= radius * radius) keep.push(i);
    }
    const c = new World(params, keep.length);
    const fields = ['x', 'y', 'vx', 'vy', 'r', 'v0', 'gx', 'gy', 'kind', 'phase', 'goalMode', 'slow', 'tag'] as const;
    keep.forEach((src, dst) => {
      for (const f of fields) c[f][dst] = this[f][src];
    });
    c.n = keep.length;
    c.prevX.set(c.x);
    c.prevY.set(c.y);
    c.t = this.t;
    c.green = this.green;
    c.signalClock = this.signalClock;
    return c;
  }

  sampleSpeed(): number {
    const v = SPEED_MEAN + SPEED_SD * gaussian(this.rng);
    return Math.min(2, Math.max(0.7, v));
  }

  sampleRadius(): number {
    return 0.2 + 0.06 * this.rng();
  }

  add(kind: Kind, x: number, y: number): number {
    const i = this.n++;
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.r[i] = this.sampleRadius();
    this.v0[i] = this.sampleSpeed();
    this.goal(i, x, y, GOAL_POINT, ARRIVE_STOP);
    return i;
  }

  goal(i: number, gx: number, gy: number, mode: GoalMode, arrival: Arrival): void {
    this.gx[i] = gx;
    this.gy[i] = gy;
    this.goalMode[i] = mode;
    this.slow[i] = arrival;
  }

  teleport(i: number, x: number, y: number, vx: number, vy: number): void {
    this.x[i] = x;
    this.y[i] = y;
    this.prevX[i] = x;
    this.prevY[i] = y;
    this.vx[i] = vx;
    this.vy[i] = vy;
  }

  syncYou(): void {
    this.r[0] = this.params.you.radius;
    this.v0[0] = this.params.you.speed;
  }

  settle(iterations: number): void {
    this.syncYou();
    for (let k = 0; k < iterations; k++) {
      this.grid.build(this.x, this.y, this.n);
      resolveContacts(this, false);
    }
  }
}

const self: Self = { vx: 0, vy: 0, ex: 0, ey: 0, vdes: 0, r: 0, margin: 0, maxSpeed: 0, hx: 1, hy: 0, fovHalf: Math.PI, dt: DT };
const sensing: Sensing = { i: 0, x: 0, y: 0, r: 0, sense: 0, cosHalf: -2, hx: 1, hy: 0 };
const acc: Vec = { x: 0, y: 0 };

function assertNever(x: never): never {
  throw new Error(`unhandled policy ${String(x)}`);
}

function policyOf(w: World, i: number): PolicyId {
  if (i === 0) return w.params.you.policy;
  return w.kind[i] === KIND_CROWD ? w.params.crowdPolicy : 'straight';
}

function accel(w: World, i: number): void {
  const you = i === 0;
  const walker: Readonly<Walker> = you ? w.params.you : CROWD_WALKER;
  const policy = policyOf(w, i);
  const xi = w.x[i];
  const yi = w.y[i];
  const vxi = w.vx[i];
  const vyi = w.vy[i];
  const v0 = w.v0[i];
  let ex = 0;
  let ey = 0;
  let vdes = 0;
  if (policy === 'manual') {
    const m = Math.hypot(w.manualX, w.manualY);
    if (m > 0) {
      ex = w.manualX / m;
      ey = w.manualY / m;
      vdes = w.manualSlow ? 0.5 * v0 : v0;
    }
  } else if (w.goalMode[i] === GOAL_DIR) {
    ex = w.gx[i];
    ey = w.gy[i];
    vdes = v0;
  } else {
    const dx = w.gx[i] - xi;
    const dy = w.gy[i] - yi;
    const d = Math.hypot(dx, dy);
    if (d > 1e-6) {
      ex = dx / d;
      ey = dy / d;
      vdes = w.slow[i] ? v0 * Math.min(1, d) : v0;
    }
  }
  const speed = Math.hypot(vxi, vyi);
  let hx = 1;
  let hy = 0;
  if (speed > 0.1) {
    hx = vxi / speed;
    hy = vyi / speed;
  } else if (vdes > 0) {
    hx = ex;
    hy = ey;
  }
  const fovHalf = (Math.min(360, walker.fov) * Math.PI) / 360;
  self.vx = vxi;
  self.vy = vyi;
  self.ex = ex;
  self.ey = ey;
  self.vdes = vdes;
  self.r = w.r[i];
  self.margin = walker.margin;
  self.maxSpeed = v0 * SPEED_CAP;
  self.hx = hx;
  self.hy = hy;
  self.fovHalf = fovHalf;

  if (policy === 'straight' || policy === 'manual') {
    straight(self, acc);
  } else {
    sensing.i = i;
    sensing.x = xi;
    sensing.y = yi;
    sensing.r = w.r[i];
    sensing.sense = walker.sense;
    sensing.cosHalf = walker.fov >= 360 ? -2 : Math.cos(fovHalf);
    sensing.hx = hx;
    sensing.hy = hy;
    const delaySteps = you ? Math.round(walker.delay / DT) : 0;
    if (delaySteps > 0) {
      const lead = walker.extrapolate ? delaySteps * DT : 0;
      gatherAll(sensing, w.n, w.scenario.periodic, w.hist.back(delaySteps), lead, w.r, w.nb);
    }
    else gatherGrid(sensing, w.grid, w.nb);
    switch (policy) {
      case 'social':
        socialForce(self, w.nb, walker.tune, acc);
        break;
      case 'ttc':
        ttcForce(self, w.nb, walker.tune, acc);
        break;
      case 'orca':
        orca(self, w.nb, walker.tune, acc);
        break;
      case 'vision':
        vision(self, w.nb, walker.tune, acc);
        break;
      default:
        assertNever(policy);
    }
  }

  const corridor = w.scenario.corridor;
  if (corridor) {
    const ri = w.r[i];
    acc.y += WALL_A * Math.exp((ri - (yi - corridor[0])) / WALL_B);
    acc.y -= WALL_A * Math.exp((ri - (corridor[1] - yi)) / WALL_B);
  }

  const am = Math.hypot(acc.x, acc.y);
  const amax = walker.maxAccel;
  if (am > amax) {
    acc.x *= amax / am;
    acc.y *= amax / am;
  }
  if (!Number.isFinite(acc.x) || !Number.isFinite(acc.y)) {
    acc.x = 0;
    acc.y = 0;
  }
  w.ax[i] = acc.x;
  w.ay[i] = acc.y;
}

export function integrate(w: World): void {
  const n = w.n;
  const corridor = w.scenario.corridor;
  for (let i = 0; i < n; i++) {
    let vx = w.vx[i] + w.ax[i] * DT;
    let vy = w.vy[i] + w.ay[i] * DT;
    const vmax = w.v0[i] * SPEED_CAP;
    const s = Math.hypot(vx, vy);
    if (s > vmax) {
      vx *= vmax / s;
      vy *= vmax / s;
    }
    w.vx[i] = vx;
    w.vy[i] = vy;
    w.x[i] += vx * DT;
    let y = w.y[i] + vy * DT;
    if (corridor) {
      const lo = corridor[0] + w.r[i];
      const hi = corridor[1] - w.r[i];
      if (y < lo) {
        y = lo;
        if (w.vy[i] < 0) w.vy[i] = 0;
      } else if (y > hi) {
        y = hi;
        if (w.vy[i] > 0) w.vy[i] = 0;
      }
    }
    w.y[i] = y;
  }
}

const CONTACT_REACH = 0.7;
const contactSpans = new Int32Array(4);

function contactsFor(w: World, i: number, track: boolean): void {
  const g = w.grid;
  const L = w.scenario.periodic;
  const { x, y, vx, vy, r } = w;
  const items = g.items;
  const xi = x[i];
  const yi = y[i];
  const rlo = g.cellY(yi - CONTACT_REACH);
  const rhi = g.cellY(yi + CONTACT_REACH);
  for (let row = rlo; row <= rhi; row++) {
    const ns = g.spans(row, xi - CONTACT_REACH, xi + CONTACT_REACH, contactSpans);
    for (let k = 0; k < ns; k++) {
      const end = contactSpans[2 * k + 1];
      for (let q = contactSpans[2 * k]; q < end; q++) {
        const j = items[q];
        if (j <= i) continue;
        let dx = x[j] - x[i];
        if (L > 0) dx -= L * Math.round(dx / L);
        let dy = y[j] - y[i];
        const rs = r[i] + r[j];
        let d2 = dx * dx + dy * dy;
        if (d2 >= rs * rs) continue;
        if (d2 < 1e-12) {
          dx = 1e-3 * (((i + j) & 1) * 2 - 1);
          dy = 1e-3;
          d2 = dx * dx + dy * dy;
        }
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        if (track && i === 0) w.trip.touch(j, vx[i], vy[i], vx[j], vy[j], nx, ny);
        const half = (rs - d) / 2;
        x[i] -= nx * half;
        y[i] -= ny * half;
        x[j] += nx * half;
        y[j] += ny * half;
        const vn = (vx[j] - vx[i]) * nx + (vy[j] - vy[i]) * ny;
        if (vn < 0) {
          const h = vn / 2;
          vx[i] += nx * h;
          vy[i] += ny * h;
          vx[j] -= nx * h;
          vy[j] -= ny * h;
        }
      }
    }
  }
}

export function resolveContacts(w: World, track: boolean): void {
  for (let i = 0; i < w.n; i++) contactsFor(w, i, track);
}

export function stepWorld(w: World): void {
  const n = w.n;
  w.syncYou();
  w.prevX.set(w.x.subarray(0, n));
  w.prevY.set(w.y.subarray(0, n));
  w.grid.build(w.x, w.y, n, w.vx, w.vy, w.r);
  w.hist.push(w);
  for (let i = 0; i < n; i++) accel(w, i);
  integrate(w);
  resolveContacts(w, true);
  w.scenario.tick(w);
  updateTrip(w);
  w.t += DT;
}
