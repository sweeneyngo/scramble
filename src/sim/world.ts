import { DT, GOAL_DIR, GOAL_STOP, KIND_CROWD, MAX_DELAY, SPEED_CAP, SPEED_MEAN, SPEED_SD, WALL_A, WALL_B, type Goal, type Kind } from './constants';
import { Grid } from './grid';
import { Neighbors, gatherAll, gatherGrid, type View } from './neighbors';
import { orca } from './orca';
import { CROWD_WALKER, type AutoPolicyId, type Params, type PolicyId } from './params';
import { plan, socialForce, straight, ttcForce, vision, type Self, type Steer, type Vec } from './policies';
import { gaussian, mulberry32, type Rng } from './rng';
import { SCENARIOS, type Scenario } from './scenarios';
import { Trip, updateTrip } from './trip';

const frame = (cap: number): View => ({ x: new Float64Array(cap), y: new Float64Array(cap), vx: new Float64Array(cap), vy: new Float64Array(cap) });

class History {
  private readonly frames: View[];
  private head = -1;
  private count = 0;

  constructor(len: number, cap: number) {
    this.frames = Array.from({ length: len }, () => frame(cap));
  }

  push(w: World): void {
    this.head = (this.head + 1) % this.frames.length;
    const f = this.frames[this.head];
    for (const k of ['x', 'y', 'vx', 'vy'] as const) f[k].set(w[k].subarray(0, w.n));
    this.count = Math.min(this.count + 1, this.frames.length);
  }

  back(steps: number): View {
    const len = this.frames.length;
    return this.frames[(this.head - Math.min(steps, this.count - 1) + len) % len];
  }
}

const FIELDS = ['x', 'y', 'vx', 'vy', 'r', 'v0', 'gx', 'gy', 'kind', 'phase', 'goalMode', 'tag'] as const;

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
  readonly tag: Int8Array;
  readonly grid: Grid;
  readonly hist: History;
  readonly nb = new Neighbors();
  readonly rng: Rng;
  readonly scenario: Scenario;
  readonly trip = new Trip();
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
    const f64 = (): Float64Array => new Float64Array(cap);
    [this.x, this.y, this.vx, this.vy, this.ax, this.ay, this.prevX, this.prevY, this.r, this.v0, this.gx, this.gy] = Array.from({ length: 12 }, f64);
    this.kind = new Uint8Array(cap);
    this.phase = new Uint8Array(cap);
    this.goalMode = new Uint8Array(cap);
    this.tag = new Int8Array(cap);
    this.grid = new Grid(cap, this.scenario);
    this.hist = new History(Math.ceil(MAX_DELAY / DT) + 1, cap);
    this.rng = mulberry32(params.seed * 2654435761);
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
    keep.forEach((src, dst) => {
      for (const f of FIELDS) c[f][dst] = this[f][src];
    });
    c.n = keep.length;
    c.prevX.set(c.x);
    c.prevY.set(c.y);
    c.t = this.t;
    c.green = this.green;
    c.signalClock = this.signalClock;
    return c;
  }

  add(kind: Kind, x: number, y: number): number {
    const i = this.n++;
    this.kind[i] = kind;
    this.x[i] = x;
    this.y[i] = y;
    this.vx[i] = 0;
    this.vy[i] = 0;
    this.r[i] = 0.2 + 0.06 * this.rng();
    this.v0[i] = Math.min(2, Math.max(0.7, SPEED_MEAN + SPEED_SD * gaussian(this.rng)));
    this.goal(i, x, y, GOAL_STOP);
    return i;
  }

  goal(i: number, gx: number, gy: number, mode: Goal): void {
    this.gx[i] = gx;
    this.gy[i] = gy;
    this.goalMode[i] = mode;
  }

  teleport(i: number, x: number, y: number, vx: number, vy: number): void {
    this.x[i] = this.prevX[i] = x;
    this.y[i] = this.prevY[i] = y;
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
      this.grid.build(this.x, this.y, this.n, this.vx, this.vy, this.r);
      resolveContacts(this, false);
    }
  }
}

const self: Self = { i: 0, x: 0, y: 0, vx: 0, vy: 0, ex: 0, ey: 0, vdes: 0, r: 0, margin: 0, maxSpeed: 0, hx: 1, hy: 0, fovHalf: Math.PI, sense: 0, cosHalf: -2 };
const acc: Vec = { x: 0, y: 0 };
const STEER: Record<Exclude<AutoPolicyId, 'straight'>, Steer> = { social: socialForce, ttc: ttcForce, orca, vision, plan };

function aim(ex: number, ey: number, vdes: number): void {
  self.ex = ex;
  self.ey = ey;
  self.vdes = vdes;
}

function aimAt(w: World, i: number, manual: boolean): void {
  aim(0, 0, 0);
  const v0 = w.v0[i];
  if (manual) {
    const m = Math.hypot(w.manualX, w.manualY);
    if (m > 0) aim(w.manualX / m, w.manualY / m, w.manualSlow ? 0.5 * v0 : v0);
    return;
  }
  if (w.goalMode[i] === GOAL_DIR) {
    aim(w.gx[i], w.gy[i], v0);
    return;
  }
  const dx = w.gx[i] - w.x[i];
  const dy = w.gy[i] - w.y[i];
  const d = Math.hypot(dx, dy);
  if (d > 1e-6) aim(dx / d, dy / d, w.goalMode[i] === GOAL_STOP ? v0 * Math.min(1, d) : v0);
}

function face(vx: number, vy: number): void {
  const speed = Math.hypot(vx, vy);
  self.hx = 1;
  self.hy = 0;
  if (speed > 0.1) {
    self.hx = vx / speed;
    self.hy = vy / speed;
  } else if (self.vdes > 0) {
    self.hx = self.ex;
    self.hy = self.ey;
  }
}

function policyOf(w: World, i: number): PolicyId {
  if (i === 0) return w.params.you.policy;
  return w.kind[i] === KIND_CROWD ? w.params.crowdPolicy : 'straight';
}

function accel(w: World, i: number): void {
  const walker = i === 0 ? w.params.you : CROWD_WALKER;
  const policy = policyOf(w, i);
  aimAt(w, i, policy === 'manual');
  face(w.vx[i], w.vy[i]);
  self.i = i;
  self.x = w.x[i];
  self.y = w.y[i];
  self.vx = w.vx[i];
  self.vy = w.vy[i];
  self.r = w.r[i];
  self.margin = walker.margin;
  self.maxSpeed = w.v0[i] * SPEED_CAP;
  self.fovHalf = (Math.min(360, walker.fov) * Math.PI) / 360;
  self.sense = walker.sense;
  self.cosHalf = walker.fov >= 360 ? -2 : Math.cos(self.fovHalf);
  if (policy === 'straight' || policy === 'manual') straight(self, acc);
  else {
    const delaySteps = i === 0 ? Math.round(walker.delay / DT) : 0;
    if (delaySteps > 0) gatherAll(self, w.n, w.scenario.periodic, w.hist.back(delaySteps), walker.extrapolate ? delaySteps * DT : 0, w.r, w.nb);
    else gatherGrid(self, w.grid, w.nb);
    STEER[policy](self, w.nb, walker.tune, acc);
  }
  const corridor = w.scenario.corridor;
  if (corridor) {
    acc.y += WALL_A * Math.exp((self.r - (self.y - corridor[0])) / WALL_B);
    acc.y -= WALL_A * Math.exp((self.r - (corridor[1] - self.y)) / WALL_B);
  }
  const am = Math.hypot(acc.x, acc.y);
  if (am > walker.maxAccel) {
    acc.x *= walker.maxAccel / am;
    acc.y *= walker.maxAccel / am;
  }
  const finite = Number.isFinite(acc.x) && Number.isFinite(acc.y);
  w.ax[i] = finite ? acc.x : 0;
  w.ay[i] = finite ? acc.y : 0;
}

export function integrate(w: World): void {
  const corridor = w.scenario.corridor;
  for (let i = 0; i < w.n; i++) {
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
      if ((y < lo && vy < 0) || (y > hi && vy > 0)) w.vy[i] = 0;
      y = Math.min(hi, Math.max(lo, y));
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
        if (track && i === 0) w.trip.touch({ j, yvx: vx[i], yvy: vy[i], ovx: vx[j], ovy: vy[j], nx, ny });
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
