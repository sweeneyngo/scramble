export class Grid {
  ncx = 1;
  ncy = 1;
  cw = 1;
  ch = 1;
  ox = 0;
  oy = 0;
  periodic = 0;
  start = new Int32Array(2);
  private fill = new Int32Array(1);
  readonly items: Int32Array;
  readonly sx: Float64Array;
  readonly sy: Float64Array;
  readonly svx: Float64Array;
  readonly svy: Float64Array;
  readonly sr: Float64Array;
  private readonly cellOf: Int32Array;

  constructor(cap: number) {
    this.items = new Int32Array(cap);
    this.cellOf = new Int32Array(cap);
    this.sx = new Float64Array(cap);
    this.sy = new Float64Array(cap);
    this.svx = new Float64Array(cap);
    this.svy = new Float64Array(cap);
    this.sr = new Float64Array(cap);
  }

  configure(width: number, height: number, periodic: number, size: number, pad: number): void {
    this.periodic = periodic;
    if (periodic > 0) {
      this.ox = 0;
      this.ncx = Math.max(3, Math.floor(periodic / size));
      this.cw = periodic / this.ncx;
    } else {
      this.ox = -pad;
      this.ncx = Math.ceil((width + 2 * pad) / size);
      this.cw = size;
    }
    this.oy = -pad;
    this.ncy = Math.ceil((height + 2 * pad) / size);
    this.ch = size;
    const cells = this.ncx * this.ncy;
    this.start = new Int32Array(cells + 1);
    this.fill = new Int32Array(cells);
  }

  cellX(x: number): number {
    const c = Math.floor((x - this.ox) / this.cw);
    if (this.periodic > 0) return ((c % this.ncx) + this.ncx) % this.ncx;
    return c < 0 ? 0 : c >= this.ncx ? this.ncx - 1 : c;
  }

  cellY(y: number): number {
    const c = Math.floor((y - this.oy) / this.ch);
    return c < 0 ? 0 : c >= this.ncy ? this.ncy - 1 : c;
  }

  rowBand(row: number, y: number): number {
    if (row === 0 || row === this.ncy - 1) return 0;
    const lo = this.oy + row * this.ch;
    const hi = lo + this.ch;
    return y < lo ? lo - y : y > hi ? y - hi : 0;
  }

  spans(row: number, xlo: number, xhi: number, out: Int32Array): number {
    const start = this.start;
    const n = this.ncx;
    const base = row * n;
    if (this.periodic > 0) {
      const a = Math.floor(xlo / this.cw);
      const b = Math.floor(xhi / this.cw);
      if (b - a + 1 >= n) {
        out[0] = start[base];
        out[1] = start[base + n];
        return 1;
      }
      const a0 = ((a % n) + n) % n;
      const b0 = ((b % n) + n) % n;
      if (a0 <= b0) {
        out[0] = start[base + a0];
        out[1] = start[base + b0 + 1];
        return 1;
      }
      out[0] = start[base + a0];
      out[1] = start[base + n];
      out[2] = start[base];
      out[3] = start[base + b0 + 1];
      return 2;
    }
    out[0] = start[base + this.cellX(xlo)];
    out[1] = start[base + this.cellX(xhi) + 1];
    return 1;
  }

  build(x: Float64Array, y: Float64Array, n: number, vx?: Float64Array, vy?: Float64Array, r?: Float64Array): void {
    const start = this.start;
    const cellOf = this.cellOf;
    const cells = this.ncx * this.ncy;
    start.fill(0);
    for (let i = 0; i < n; i++) {
      const c = this.cellY(y[i]) * this.ncx + this.cellX(x[i]);
      cellOf[i] = c;
      start[c + 1]++;
    }
    for (let c = 1; c <= cells; c++) start[c] += start[c - 1];
    this.fill.set(start.subarray(0, cells));
    const fill = this.fill;
    const items = this.items;
    for (let i = 0; i < n; i++) items[fill[cellOf[i]]++] = i;
    if (!vx || !vy || !r) return;
    const { sx, sy, svx, svy, sr } = this;
    for (let q = 0; q < n; q++) {
      const i = items[q];
      sx[q] = x[i];
      sy[q] = y[i];
      svx[q] = vx[i];
      svy[q] = vy[i];
      sr[q] = r[i];
    }
  }
}
