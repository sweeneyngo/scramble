import { RELAX } from './constants';
import type { Neighbors } from './neighbors';
import type { Tuning } from './params';

export interface Self {
  i: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ex: number;
  ey: number;
  vdes: number;
  r: number;
  margin: number;
  maxSpeed: number;
  hx: number;
  hy: number;
  fovHalf: number;
  sense: number;
  cosHalf: number;
}

export interface Vec {
  x: number;
  y: number;
}

export type Steer = (s: Self, nb: Neighbors, t: Tuning, out: Vec) => void;

export function straight(s: Self, out: Vec): void {
  out.x = (s.vdes * s.ex - s.vx) / RELAX;
  out.y = (s.vdes * s.ey - s.vy) / RELAX;
}

export function socialForce(s: Self, nb: Neighbors, t: Tuning, out: Vec): void {
  straight(s, out);
  const A = t.socialA;
  const B = t.socialB;
  const lam = t.socialLambda;
  for (let k = 0; k < nb.n; k++) {
    const d = Math.sqrt(nb.d2[k]);
    if (d < 1e-6) continue;
    const ux = nb.px[k] / d;
    const uy = nb.py[k] / d;
    const cosPhi = s.hx * ux + s.hy * uy;
    const aniso = lam + ((1 - lam) * (1 + cosPhi)) / 2;
    const mag = A * Math.exp((s.r + nb.r[k] + s.margin - d) / B) * aniso;
    out.x -= mag * ux;
    out.y -= mag * uy;
  }
}

export function timeToCollision(px: number, py: number, dvx: number, dvy: number, rr: number): number {
  const a = dvx * dvx + dvy * dvy;
  const b = px * dvx + py * dvy;
  const c = px * px + py * py - rr * rr;
  if (c < 0) return 0;
  if (b <= 0 || a < 1e-12) return Infinity;
  const disc = b * b - a * c;
  if (disc <= 0) return Infinity;
  return (b - Math.sqrt(disc)) / a;
}

export function ttcForce(s: Self, nb: Neighbors, t: Tuning, out: Vec): void {
  straight(s, out);
  const k = t.ttcK;
  const tau0 = t.ttcTau0;
  const horizon = 8 * tau0;
  for (let q = 0; q < nb.n; q++) {
    const px = nb.px[q];
    const py = nb.py[q];
    const dvx = s.vx - nb.vx[q];
    const dvy = s.vy - nb.vy[q];
    const base = s.r + nb.r[q];
    let rr = base + s.margin;
    if (nb.d2[q] < rr * rr) rr = base;
    const a = dvx * dvx + dvy * dvy;
    const b = px * dvx + py * dvy;
    const c = px * px + py * py - rr * rr;
    if (c < 0 || b <= 0 || a < 1e-12) continue;
    const disc = b * b - a * c;
    if (disc <= 0) continue;
    const sq = Math.sqrt(disc);
    const tau = (b - sq) / a;
    if (tau <= 0 || tau > horizon) continue;
    const mag = (k * Math.exp(-tau / tau0) * (2 / tau + 1 / tau0)) / (a * tau * tau);
    out.x -= mag * (dvx - (b * dvx - a * px) / sq);
    out.y -= mag * (dvy - (b * dvy - a * py) / sq);
  }
}

const ANGLE_STEP = (3 * Math.PI) / 180;

function firstContact(s: Self, nb: Neighbors, ux: number, uy: number, speed: number, dmax: number): number {
  const vix = speed * ux;
  const viy = speed * uy;
  let tmin = dmax / speed;
  for (let q = 0; q < nb.n; q++) {
    const px = nb.px[q];
    const py = nb.py[q];
    const wx = vix - nb.vx[q];
    const wy = viy - nb.vy[q];
    const rr = s.r + nb.r[q] + s.margin;
    const b = px * wx + py * wy;
    if (b <= 0) continue;
    const c = px * px + py * py - rr * rr;
    if (c <= 0) return 0;
    const a = wx * wx + wy * wy;
    const disc = b * b - a * c;
    if (disc <= 0) continue;
    const tc = (b - Math.sqrt(disc)) / a;
    if (tc < tmin) tmin = tc;
  }
  return Math.min(dmax, speed * tmin);
}

export function vision(s: Self, nb: Neighbors, t: Tuning, out: Vec): void {
  if (s.vdes < 1e-3) {
    straight(s, out);
    return;
  }
  const dmax = t.visionDmax;
  const tau = t.visionTau;
  const a0 = Math.atan2(s.ey, s.ex);
  const ah = Math.atan2(s.hy, s.hx);
  const half = Math.min(s.fovHalf, Math.PI);
  const steps = Math.max(1, Math.ceil(half / ANGLE_STEP));
  let best = Infinity;
  let bestA = a0;
  let bestF = dmax;
  const evaluate = (alpha: number): void => {
    const f = firstContact(s, nb, Math.cos(alpha), Math.sin(alpha), s.vdes, dmax);
    const d2 = dmax * dmax + f * f - 2 * dmax * f * Math.cos(a0 - alpha);
    if (d2 < best - 1e-9) {
      best = d2;
      bestA = alpha;
      bestF = f;
    }
  };
  let rel = a0 - ah;
  rel -= 2 * Math.PI * Math.round(rel / (2 * Math.PI));
  if (Math.abs(rel) <= half) evaluate(a0);
  for (let q = -steps; q <= steps; q++) evaluate(ah + (q * half) / steps);
  const v = Math.min(s.vdes, bestF / tau);
  out.x = (v * Math.cos(bestA) - s.vx) / tau;
  out.y = (v * Math.sin(bestA) - s.vy) / tau;
}

const PLAN_TURNS = [0, 10, -10, 20, -20, 35, -35, 50, -50, 70, -70, 90, -90, 120, -120, 150, -150, 180].map((d) => (d * Math.PI) / 180);
const PLAN_SPEEDS = [1, 0.7, 0.4];

function soonestContact(s: Self, nb: Neighbors, vx: number, vy: number, horizon: number): number {
  let tmin = horizon;
  for (let q = 0; q < nb.n; q++) {
    const px = nb.px[q];
    const py = nb.py[q];
    const wx = vx - nb.vx[q];
    const wy = vy - nb.vy[q];
    const base = s.r + nb.r[q];
    let rr = base + s.margin;
    const c0 = px * px + py * py;
    if (c0 < rr * rr) rr = base;
    const c = c0 - rr * rr;
    const b = px * wx + py * wy;
    if (c <= 0) {
      if (b > 0) return 0;
      continue;
    }
    if (b <= 0) continue;
    const a = wx * wx + wy * wy;
    const disc = b * b - a * c;
    if (disc <= 0) continue;
    const tc = (b - Math.sqrt(disc)) / a;
    if (tc < tmin) tmin = tc;
  }
  return tmin;
}

export function plan(s: Self, nb: Neighbors, t: Tuning, out: Vec): void {
  const horizon = t.planHorizon;
  const pvx = s.vdes * s.ex;
  const pvy = s.vdes * s.ey;
  const base = s.vdes > 1e-3 ? Math.atan2(s.ey, s.ex) : Math.atan2(s.hy, s.hx);
  const speed = Math.max(s.vdes, 0.5);
  let bestX = 0;
  let bestY = 0;
  let best = t.planCaution * (1 / soonestContact(s, nb, 0, 0, horizon) - 1 / horizon) + Math.hypot(pvx, pvy);
  for (const turn of PLAN_TURNS) {
    const ux = Math.cos(base + turn);
    const uy = Math.sin(base + turn);
    for (const f of PLAN_SPEEDS) {
      const vx = speed * f * ux;
      const vy = speed * f * uy;
      const tc = soonestContact(s, nb, vx, vy, horizon);
      const cost = t.planCaution * (1 / Math.max(tc, 1e-3) - 1 / horizon) + Math.hypot(vx - pvx, vy - pvy);
      if (cost < best) {
        best = cost;
        bestX = vx;
        bestY = vy;
      }
    }
  }
  out.x = (bestX - s.vx) / RELAX;
  out.y = (bestY - s.vy) / RELAX;
}
