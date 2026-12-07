import { DT } from './constants';
import type { Neighbors } from './neighbors';
import type { Self, Vec } from './policies';
import type { Tuning } from './params';

const EPS = 1e-5;
const MAX_LINES = 64;

export class Lines {
  n = 0;
  readonly px = new Float64Array(MAX_LINES);
  readonly py = new Float64Array(MAX_LINES);
  readonly dx = new Float64Array(MAX_LINES);
  readonly dy = new Float64Array(MAX_LINES);

  push(px: number, py: number, dx: number, dy: number): void {
    const k = this.n;
    this.px[k] = px;
    this.py[k] = py;
    this.dx[k] = dx;
    this.dy[k] = dy;
    this.n = k + 1;
  }
}

const res: Vec = { x: 0, y: 0 };

function lp1(L: Lines, no: number, radius: number, optX: number, optY: number, dirOpt: boolean): boolean {
  const px = L.px[no];
  const py = L.py[no];
  const dx = L.dx[no];
  const dy = L.dy[no];
  const dot = px * dx + py * dy;
  const disc = dot * dot + radius * radius - (px * px + py * py);
  if (disc < 0) return false;
  const sq = Math.sqrt(disc);
  let tLeft = -dot - sq;
  let tRight = -dot + sq;
  for (let i = 0; i < no; i++) {
    const denom = dx * L.dy[i] - dy * L.dx[i];
    const numer = L.dx[i] * (py - L.py[i]) - L.dy[i] * (px - L.px[i]);
    if (Math.abs(denom) <= EPS) {
      if (numer < 0) return false;
      continue;
    }
    const t = numer / denom;
    if (denom >= 0) tRight = Math.min(tRight, t);
    else tLeft = Math.max(tLeft, t);
    if (tLeft > tRight) return false;
  }
  let t: number;
  if (dirOpt) {
    t = optX * dx + optY * dy > 0 ? tRight : tLeft;
  } else {
    t = dx * (optX - px) + dy * (optY - py);
    if (t < tLeft) t = tLeft;
    else if (t > tRight) t = tRight;
  }
  res.x = px + t * dx;
  res.y = py + t * dy;
  return true;
}

function lp2(L: Lines, radius: number, optX: number, optY: number, dirOpt: boolean): number {
  const m2 = optX * optX + optY * optY;
  if (dirOpt) {
    res.x = optX * radius;
    res.y = optY * radius;
  } else if (m2 > radius * radius) {
    const m = Math.sqrt(m2);
    res.x = (optX / m) * radius;
    res.y = (optY / m) * radius;
  } else {
    res.x = optX;
    res.y = optY;
  }
  for (let i = 0; i < L.n; i++) {
    if (L.dx[i] * (L.py[i] - res.y) - L.dy[i] * (L.px[i] - res.x) > 0) {
      const tx = res.x;
      const ty = res.y;
      if (!lp1(L, i, radius, optX, optY, dirOpt)) {
        res.x = tx;
        res.y = ty;
        return i;
      }
    }
  }
  return L.n;
}

const proj = new Lines();

function lp3(L: Lines, begin: number, radius: number): void {
  let distance = 0;
  for (let i = begin; i < L.n; i++) {
    if (L.dx[i] * (L.py[i] - res.y) - L.dy[i] * (L.px[i] - res.x) <= distance) continue;
    proj.n = 0;
    for (let j = 0; j < i; j++) {
      const det = L.dx[i] * L.dy[j] - L.dy[i] * L.dx[j];
      let ptx: number;
      let pty: number;
      if (Math.abs(det) <= EPS) {
        if (L.dx[i] * L.dx[j] + L.dy[i] * L.dy[j] > 0) continue;
        ptx = 0.5 * (L.px[i] + L.px[j]);
        pty = 0.5 * (L.py[i] + L.py[j]);
      } else {
        const t = (L.dx[j] * (L.py[i] - L.py[j]) - L.dy[j] * (L.px[i] - L.px[j])) / det;
        ptx = L.px[i] + t * L.dx[i];
        pty = L.py[i] + t * L.dy[i];
      }
      let ddx = L.dx[j] - L.dx[i];
      let ddy = L.dy[j] - L.dy[i];
      const m = Math.hypot(ddx, ddy);
      if (m < 1e-12) continue;
      ddx /= m;
      ddy /= m;
      proj.push(ptx, pty, ddx, ddy);
    }
    const tx = res.x;
    const ty = res.y;
    if (lp2(proj, radius, -L.dy[i], L.dx[i], true) < proj.n) {
      res.x = tx;
      res.y = ty;
    }
    distance = L.dx[i] * (L.py[i] - res.y) - L.dy[i] * (L.px[i] - res.x);
  }
}

export function solve(L: Lines, radius: number, optX: number, optY: number, out: Vec): void {
  const fail = lp2(L, radius, optX, optY, false);
  if (fail < L.n) lp3(L, fail, radius);
  out.x = res.x;
  out.y = res.y;
}

const lines = new Lines();
const order = new Int32Array(1024);
const vel: Vec = { x: 0, y: 0 };

function nearest(nb: Neighbors, k: number): number {
  const m = Math.min(k, nb.n, order.length);
  if (m <= 0) return 0;
  let filled = 0;
  for (let q = 0; q < nb.n; q++) {
    const d = nb.d2[q];
    if (filled === m && d >= nb.d2[order[m - 1]]) continue;
    let pos = filled < m ? filled++ : m - 1;
    while (pos > 0 && nb.d2[order[pos - 1]] > d) {
      order[pos] = order[pos - 1];
      pos--;
    }
    order[pos] = q;
  }
  return filled;
}

export function buildLines(s: Self, nb: Neighbors, horizon: number, maxNeighbors: number, out: Lines): void {
  out.n = 0;
  const invH = 1 / horizon;
  const m = nearest(nb, Math.min(maxNeighbors, MAX_LINES));
  for (let o = 0; o < m; o++) {
    const q = order[o];
    const px = nb.px[q];
    const py = nb.py[q];
    const rvx = s.vx - nb.vx[q];
    const rvy = s.vy - nb.vy[q];
    const dist2 = nb.d2[q];
    const base = s.r + nb.r[q];
    let R = base + s.margin;
    if (dist2 <= R * R) R = base;
    const R2 = R * R;
    let dirx: number;
    let diry: number;
    let ux: number;
    let uy: number;
    if (dist2 > R2) {
      const wx = rvx - invH * px;
      const wy = rvy - invH * py;
      const wl2 = wx * wx + wy * wy;
      const dot1 = wx * px + wy * py;
      if (dot1 < 0 && dot1 * dot1 > R2 * wl2) {
        const wl = Math.sqrt(wl2);
        const nx = wx / wl;
        const ny = wy / wl;
        dirx = ny;
        diry = -nx;
        ux = (R * invH - wl) * nx;
        uy = (R * invH - wl) * ny;
      } else {
        const leg = Math.sqrt(dist2 - R2);
        if (px * wy - py * wx > 0) {
          dirx = (px * leg - py * R) / dist2;
          diry = (px * R + py * leg) / dist2;
        } else {
          dirx = -(px * leg + py * R) / dist2;
          diry = -(-px * R + py * leg) / dist2;
        }
        const dot2 = rvx * dirx + rvy * diry;
        ux = dot2 * dirx - rvx;
        uy = dot2 * diry - rvy;
      }
    } else {
      const invT = 1 / DT;
      const wx = rvx - invT * px;
      const wy = rvy - invT * py;
      const wl = Math.hypot(wx, wy) || 1e-9;
      const nx = wx / wl;
      const ny = wy / wl;
      dirx = ny;
      diry = -nx;
      ux = (R * invT - wl) * nx;
      uy = (R * invT - wl) * ny;
    }
    out.push(s.vx + 0.5 * ux, s.vy + 0.5 * uy, dirx, diry);
  }
}

export function orca(s: Self, nb: Neighbors, t: Tuning, out: Vec): void {
  buildLines(s, nb, t.orcaHorizon, t.orcaNeighbors, lines);
  solve(lines, s.maxSpeed, s.vdes * s.ex, s.vdes * s.ey, vel);
  out.x = (vel.x - s.vx) / DT;
  out.y = (vel.y - s.vy) / DT;
}
