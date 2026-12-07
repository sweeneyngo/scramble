import { NEIGHBOR_CAP, TOUCH_SENSE } from './constants';
import type { Grid } from './grid';

export interface View {
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly vx: Float64Array;
  readonly vy: Float64Array;
}

export class Neighbors {
  n = 0;
  readonly id = new Int32Array(NEIGHBOR_CAP);
  readonly px = new Float64Array(NEIGHBOR_CAP);
  readonly py = new Float64Array(NEIGHBOR_CAP);
  readonly vx = new Float64Array(NEIGHBOR_CAP);
  readonly vy = new Float64Array(NEIGHBOR_CAP);
  readonly r = new Float64Array(NEIGHBOR_CAP);
  readonly d2 = new Float64Array(NEIGHBOR_CAP);
}

export interface Sensing {
  i: number;
  x: number;
  y: number;
  r: number;
  sense: number;
  cosHalf: number;
  hx: number;
  hy: number;
}

function consider(s: Sensing, j: number, view: View, lead: number, radii: Float64Array, periodic: number, out: Neighbors): void {
  let dx = view.x[j] + view.vx[j] * lead - s.x;
  if (periodic > 0) dx -= periodic * Math.round(dx / periodic);
  const dy = view.y[j] + view.vy[j] * lead - s.y;
  const d2 = dx * dx + dy * dy;
  if (d2 > s.sense * s.sense) return;
  if (s.cosHalf > -1) {
    const d = Math.sqrt(d2);
    if (d > s.r + radii[j] + TOUCH_SENSE && dx * s.hx + dy * s.hy < s.cosHalf * d) return;
  }
  const k = out.n;
  if (k >= NEIGHBOR_CAP) return;
  out.id[k] = j;
  out.px[k] = dx;
  out.py[k] = dy;
  out.vx[k] = view.vx[j];
  out.vy[k] = view.vy[j];
  out.r[k] = radii[j];
  out.d2[k] = d2;
  out.n = k + 1;
}

const spanBuf = new Int32Array(4);

export function gatherGrid(s: Sensing, grid: Grid, out: Neighbors): void {
  const { sx: X, sy: Y, svx: VX, svy: VY, sr: R, items } = grid;
  const { id, px, py, vx, vy, r, d2: D2 } = out;
  const L = grid.periodic;
  const self = s.i;
  const ox0 = s.x;
  const oy0 = s.y;
  const sense = s.sense;
  const sense2 = sense * sense;
  const cosHalf = s.cosHalf;
  const useFov = cosHalf > -1;
  const cos2 = cosHalf * cosHalf;
  const hx = s.hx;
  const hy = s.hy;
  const touch = s.r + TOUCH_SENSE;
  const rlo = grid.cellY(oy0 - sense);
  const rhi = grid.cellY(oy0 + sense);
  let n = 0;
  for (let row = rlo; row <= rhi; row++) {
    const gy = grid.rowBand(row, oy0);
    if (gy > sense) continue;
    const hw = Math.sqrt(sense2 - gy * gy);
    const ns = grid.spans(row, ox0 - hw, ox0 + hw, spanBuf);
    for (let k = 0; k < ns; k++) {
      const end = spanBuf[2 * k + 1];
      for (let q = spanBuf[2 * k]; q < end; q++) {
        const dy = Y[q] - oy0;
        if (dy * dy > sense2) continue;
        let dx = X[q] - ox0;
        if (L > 0) dx -= L * Math.round(dx / L);
        const dd = dx * dx + dy * dy;
        if (dd > sense2) continue;
        if (useFov) {
          const dot = dx * hx + dy * hy;
          const outside = cosHalf >= 0 ? dot < 0 || dot * dot < cos2 * dd : dot < 0 && dot * dot > cos2 * dd;
          if (outside) {
            const near = touch + R[q];
            if (dd > near * near) continue;
          }
        }
        const j = items[q];
        if (j === self || n >= NEIGHBOR_CAP) continue;
        id[n] = j;
        px[n] = dx;
        py[n] = dy;
        vx[n] = VX[q];
        vy[n] = VY[q];
        r[n] = R[q];
        D2[n] = dd;
        n++;
      }
    }
  }
  out.n = n;
}

export function gatherAll(s: Sensing, n: number, periodic: number, view: View, lead: number, radii: Float64Array, out: Neighbors): void {
  out.n = 0;
  for (let j = 0; j < n; j++) if (j !== s.i) consider(s, j, view, lead, radii, periodic, out);
}
