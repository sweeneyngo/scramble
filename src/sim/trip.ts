import { ARRIVE_PASS, ARRIVE_STOP, DT, GOAL_POINT, KIND_CROWD, isKind, type Kind } from './constants';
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

const TOUCH_CAP = 32;
const CLEAR_REACH = 1.5;

export class Trip {
  active = false;
  sx = 0;
  sy = 0;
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
  private lastSpeed = 0;
  private lastHeading = 0;
  private prev = new Int32Array(TOUCH_CAP);
  private now = new Int32Array(TOUCH_CAP);
  private nPrev = 0;
  private nNow = 0;
  private readonly snap = new Float64Array(TOUCH_CAP * 6);
  readonly results: TripResult[] = [];
  log: BumpEvent[] | null = null;
  readonly fresh: Contact[] = [];

  touch(j: number, yvx = 0, yvy = 0, ovx = 0, ovy = 0, nx = 0, ny = 0): void {
    if (this.nNow >= TOUCH_CAP) return;
    const k = this.nNow++;
    this.now[k] = j;
    const o = k * 6;
    this.snap[o] = yvx;
    this.snap[o + 1] = yvy;
    this.snap[o + 2] = ovx;
    this.snap[o + 3] = ovy;
    this.snap[o + 4] = nx;
    this.snap[o + 5] = ny;
  }

  consumeTouches(): { onsets: number; touching: boolean } {
    let onsets = 0;
    this.fresh.length = 0;
    for (let k = 0; k < this.nNow; k++) {
      const j = this.now[k];
      let seen = false;
      for (let q = 0; q < this.nPrev; q++) {
        if (this.prev[q] === j) {
          seen = true;
          break;
        }
      }
      if (seen) continue;
      onsets++;
      if (this.log) {
        const o = k * 6;
        const sn = this.snap;
        this.fresh.push({ j, yvx: sn[o], yvy: sn[o + 1], ovx: sn[o + 2], ovy: sn[o + 3], nx: sn[o + 4], ny: sn[o + 5] });
      }
    }
    const touching = this.nNow > 0;
    const swap = this.prev;
    this.prev = this.now;
    this.now = swap;
    this.nPrev = this.nNow;
    this.nNow = 0;
    return { onsets, touching };
  }

  begin({ sx, sy, tx, ty, speed, arrive }: { sx: number; sy: number; tx: number; ty: number; speed: number; arrive: number }): void {
    this.active = true;
    this.sx = sx;
    this.sy = sy;
    this.tx = tx;
    this.ty = ty;
    this.dist = Math.max(0.1, Math.hypot(tx - sx, ty - sy) - arrive);
    this.ideal = this.dist / speed;
    this.time = 0;
    this.path = 0;
    this.collisions = 0;
    this.contact = 0;
    this.minClear = CLEAR_REACH;
    this.dSpeed = 0;
    this.dHeading = 0;
  }

  finish(timeout: boolean): TripResult {
    this.active = false;
    const t = Math.max(this.time, DT);
    const result: TripResult = {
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
    };
    this.results.push(result);
    if (this.results.length > 1000) this.results.shift();
    return result;
  }

  observeKinematics(speed: number, heading: number): { dSpeed: number; dHeading: number } {
    const dSpeed = Math.abs(speed - this.lastSpeed);
    let dHeading = 0;
    if (speed > 0.3 && this.lastSpeed > 0.3) {
      dHeading = heading - this.lastHeading;
      dHeading = Math.abs(dHeading - 2 * Math.PI * Math.round(dHeading / (2 * Math.PI)));
    }
    this.lastSpeed = speed;
    this.lastHeading = heading;
    return { dSpeed, dHeading };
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

export function updateTrip(w: World): void {
  const tr = w.trip;
  const { onsets, touching } = tr.consumeTouches();
  tr.bumps += onsets;
  if (onsets > 0) tr.lastBump = w.t;
  tr.clearance = clearanceOf(w, 0);
  const speed = Math.hypot(w.vx[0], w.vy[0]);
  const kin = tr.observeKinematics(speed, Math.atan2(w.vy[0], w.vx[0]));

  if (tr.active) {
    if (tr.log) for (const c of tr.fresh) tr.log.push(describeBump(w, c));
    tr.time += DT;
    tr.path += Math.hypot(w.x[0] - w.prevX[0], w.y[0] - w.prevY[0]);
    tr.collisions += onsets;
    if (touching) tr.contact += DT;
    if (tr.clearance < tr.minClear) tr.minClear = tr.clearance;
    tr.dSpeed += kin.dSpeed;
    tr.dHeading += kin.dHeading;
    const left = Math.hypot(tr.tx - w.x[0], tr.ty - w.y[0]);
    if (left < w.scenario.arrive) {
      tr.finish(false);
      w.goal(0, w.x[0], w.y[0], GOAL_POINT, ARRIVE_STOP);
    } else if (tr.time > Math.max(60, 4 * tr.ideal)) {
      tr.finish(true);
      w.goal(0, w.x[0], w.y[0], GOAL_POINT, ARRIVE_STOP);
    }
    return;
  }

  const target = w.scenario.youTarget(w);
  if (target) {
    tr.begin({ sx: w.x[0], sy: w.y[0], tx: target[0], ty: target[1], speed: w.params.you.speed, arrive: w.scenario.arrive });
    w.goal(0, target[0], target[1], GOAL_POINT, ARRIVE_PASS);
  }
}
