import { DT, GOAL_PASS, GOAL_STOP, KIND_CROWD, isKind, type Kind } from './constants';
import type { World } from './world';

export interface BumpEvent {
  t: number;
  otherKind: Kind;
  youSpeed: number;
  otherSpeed: number;
  youClosing: number;
  themClosing: number;
  bearing: number;
  x: number;
  y: number;
}

export interface Contact {
  j: number;
  yvx: number;
  yvy: number;
  ovx: number;
  ovy: number;
  nx: number;
  ny: number;
}

export interface TripResult {
  time: number;
  ideal: number;
  dist: number;
  path: number;
  collisions: number;
  contact: number;
  minClear: number;
  speedEffort: number;
  turnRate: number;
  timeout: boolean;
}

const CLEAR_REACH = 1.5;

export class Trip {
  active = false;
  tx = 0;
  ty = 0;
  dist = 0;
  ideal = 0;
  time = 0;
  path = 0;
  collisions = 0;
  contact = 0;
  minClear = CLEAR_REACH;
  dSpeed = 0;
  dHeading = 0;
  bumps = 0;
  lastBump = -Infinity;
  clearance = CLEAR_REACH;
  lastSpeed = 0;
  lastHeading = 0;
  private prev: number[] = [];
  private now: Contact[] = [];
  fresh: Contact[] = [];
  log: BumpEvent[] | null = null;
  readonly results: TripResult[] = [];

  touch(c: Contact): void {
    this.now.push(c);
  }

  consumeTouches(): { onsets: number; touching: boolean } {
    const prev = this.prev;
    const touching = this.now.length > 0;
    this.fresh = this.now.filter((c) => !prev.includes(c.j));
    this.prev = this.now.map((c) => c.j);
    this.now = [];
    return { onsets: this.fresh.length, touching };
  }

  finish(timeout: boolean): void {
    this.active = false;
    const t = Math.max(this.time, DT);
    this.results.push({
      time: this.time,
      ideal: this.ideal,
      dist: this.dist,
      path: this.path,
      collisions: this.collisions,
      contact: this.contact,
      minClear: this.minClear,
      speedEffort: this.dSpeed / t,
      turnRate: ((this.dHeading / t) * 180) / Math.PI,
      timeout,
    });
    if (this.results.length > 1000) this.results.shift();
  }
}

const clearSpans = new Int32Array(4);

export function clearanceOf(w: World, i: number): number {
  const g = w.grid;
  const L = w.scenario.periodic;
  const reach = CLEAR_REACH + 0.7;
  const xi = w.x[i];
  const yi = w.y[i];
  let best = CLEAR_REACH;
  for (let row = g.cellY(yi - reach); row <= g.cellY(yi + reach); row++) {
    const ns = g.spans(row, xi - reach, xi + reach, clearSpans);
    for (let k = 0; k < ns; k++) {
      for (let q = clearSpans[2 * k]; q < clearSpans[2 * k + 1]; q++) {
        const j = g.items[q];
        if (j === i) continue;
        let dx = w.x[j] - xi;
        if (L > 0) dx -= L * Math.round(dx / L);
        const dy = w.y[j] - yi;
        const gap = Math.hypot(dx, dy) - w.r[i] - w.r[j];
        if (gap < best) best = gap;
      }
    }
  }
  return best;
}

function describeBump(w: World, c: Contact): BumpEvent {
  const tr = w.trip;
  const k = w.kind[c.j];
  const youSpeed = Math.hypot(c.yvx, c.yvy);
  let hx = tr.tx - w.x[0];
  let hy = tr.ty - w.y[0];
  if (youSpeed > 0.2) {
    hx = c.yvx;
    hy = c.yvy;
  }
  const hm = Math.hypot(hx, hy) || 1;
  const cos = Math.max(-1, Math.min(1, (hx * c.nx + hy * c.ny) / hm));
  return {
    t: tr.time,
    otherKind: isKind(k) ? k : KIND_CROWD,
    youSpeed,
    otherSpeed: Math.hypot(c.ovx, c.ovy),
    youClosing: c.yvx * c.nx + c.yvy * c.ny,
    themClosing: -(c.ovx * c.nx + c.ovy * c.ny),
    bearing: (Math.acos(cos) * 180) / Math.PI,
    x: w.x[0],
    y: w.y[0],
  };
}

function begin(w: World, tx: number, ty: number): void {
  const tr = w.trip;
  tr.active = true;
  tr.tx = tx;
  tr.ty = ty;
  tr.dist = Math.max(0.1, Math.hypot(tx - w.x[0], ty - w.y[0]) - w.scenario.arrive);
  tr.ideal = tr.dist / w.params.you.speed;
  tr.time = tr.path = tr.collisions = tr.contact = tr.dSpeed = tr.dHeading = 0;
  tr.minClear = CLEAR_REACH;
  w.goal(0, tx, ty, GOAL_PASS);
}

export function updateTrip(w: World): void {
  const tr = w.trip;
  const { onsets, touching } = tr.consumeTouches();
  tr.bumps += onsets;
  if (onsets > 0) tr.lastBump = w.t;
  tr.clearance = clearanceOf(w, 0);
  const speed = Math.hypot(w.vx[0], w.vy[0]);
  const heading = Math.atan2(w.vy[0], w.vx[0]);
  const turn = heading - tr.lastHeading;
  const dSpeed = Math.abs(speed - tr.lastSpeed);
  const dHeading = speed > 0.3 && tr.lastSpeed > 0.3 ? Math.abs(turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI))) : 0;
  tr.lastSpeed = speed;
  tr.lastHeading = heading;
  if (!tr.active) {
    const target = w.scenario.youTarget(w);
    if (target) begin(w, target[0], target[1]);
    return;
  }
  if (tr.log) for (const c of tr.fresh) tr.log.push(describeBump(w, c));
  tr.time += DT;
  tr.path += Math.hypot(w.x[0] - w.prevX[0], w.y[0] - w.prevY[0]);
  tr.collisions += onsets;
  if (touching) tr.contact += DT;
  tr.minClear = Math.min(tr.minClear, tr.clearance);
  tr.dSpeed += dSpeed;
  tr.dHeading += dHeading;
  const arrived = Math.hypot(tr.tx - w.x[0], tr.ty - w.y[0]) < w.scenario.arrive;
  if (!arrived && tr.time <= Math.max(60, 4 * tr.ideal)) return;
  tr.finish(!arrived);
  w.goal(0, w.x[0], w.y[0], GOAL_STOP);
}
