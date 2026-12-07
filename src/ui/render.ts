import { GOAL_DIR, KIND_CROWD, KIND_DISTRACTED, KIND_STANDING } from '../sim/constants';
import { timeToCollision } from '../sim/policies';
import { SIGNAL } from '../sim/scenarios';
import type { ScenarioId } from '../sim/params';
import type { World } from '../sim/world';

export interface Overlays {
  trail: boolean;
  sight: boolean;
  threats: boolean;
  goal: boolean;
}

interface Palette {
  bg: string;
  ink: string;
  dim: string;
  faint: string;
  accent: string;
  warn: string;
}

function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string): string => css.getPropertyValue(name).trim();
  return { bg: v('--bg'), ink: v('--ink'), dim: v('--dim'), faint: v('--faint'), accent: v('--accent'), warn: v('--warn') };
}

const TRAIL = 900;
const THREAT_HORIZON = 4;
const TAU = Math.PI * 2;

export class Renderer {
  private readonly ctx: CanvasRenderingContext2D;
  private palette: Palette;
  private scale = 1;
  private ox = 0;
  private oy = 0;
  private cssW = 0;
  private cssH = 0;
  private readonly trailX = new Float64Array(TRAIL);
  private readonly trailY = new Float64Array(TRAIL);
  private trailHead = 0;
  private trailCount = 0;
  private lastTrailT = -1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('2D canvas unavailable');
    this.ctx = ctx;
    this.palette = readPalette();
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      this.palette = readPalette();
    });
  }

  resetTrail(): void {
    this.trailCount = 0;
    this.lastTrailT = -1;
  }

  layout(w: World, insetRight: number, insetBottom: number): void {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = this.canvas.clientWidth;
    const ch = this.canvas.clientHeight;
    if (this.canvas.width !== Math.round(cw * dpr) || this.canvas.height !== Math.round(ch * dpr)) {
      this.canvas.width = Math.round(cw * dpr);
      this.canvas.height = Math.round(ch * dpr);
    }
    this.cssW = cw;
    this.cssH = ch;
    const pad = 24;
    const availW = Math.max(100, cw - insetRight - 2 * pad);
    const availH = Math.max(100, ch - insetBottom - 2 * pad);
    const sc = w.scenario;
    this.scale = Math.min(availW / sc.width, availH / sc.height);
    this.ox = pad + (availW - sc.width * this.scale) / 2;
    this.oy = pad + (availH - sc.height * this.scale) / 2 + sc.height * this.scale;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private wrapX(w: World, x: number): number {
    const L = w.scenario.periodic;
    return L > 0 ? x - L * Math.floor(x / L) : x;
  }

  private sx(x: number): number {
    return this.ox + x * this.scale;
  }

  private sy(y: number): number {
    return this.oy - y * this.scale;
  }

  draw(w: World, alpha: number, ov: Overlays): void {
    const ctx = this.ctx;
    const pal = this.palette;
    ctx.fillStyle = pal.bg;
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    this.backdrop(w);
    this.recordTrail(w);
    if (ov.trail) this.drawTrail(w);
    if (ov.sight) this.drawSight(w);
    if (ov.threats) this.drawThreats(w);
    this.drawPeople(w, alpha);
    this.drawYou(w, alpha, ov.goal);
  }

  private backdrop(w: World): void {
    this.ctx.lineWidth = 1;
    this.ctx.strokeStyle = this.palette.faint;
    this.ctx.fillStyle = this.palette.faint;
    this.backdrops[w.scenario.id](w);
  }

  private readonly backdrops: Record<ScenarioId, (w: World) => void> = {
    scramble: (w) => {
      this.scrambleBackdrop(w);
    },
    sidewalk: (w) => {
      const ctx = this.ctx;
      ctx.strokeStyle = this.palette.dim;
      ctx.beginPath();
      for (const y of w.scenario.corridor ?? []) {
        ctx.moveTo(this.sx(0), this.sy(y));
        ctx.lineTo(this.sx(w.scenario.width), this.sy(y));
      }
      ctx.stroke();
    },
    cross: (w) => {
      const [lo, hi] = SIGNAL.band;
      const { width, height } = w.scenario;
      this.ctx.globalAlpha = 0.35;
      this.ctx.fillRect(this.sx(0), this.sy(hi), width * this.scale, (hi - lo) * this.scale);
      this.ctx.fillRect(this.sx(lo), this.sy(height), (hi - lo) * this.scale, height * this.scale);
      this.ctx.globalAlpha = 1;
    },
    plaza: (w) => {
      this.ctx.strokeRect(this.sx(0), this.sy(w.scenario.height), w.scenario.width * this.scale, w.scenario.height * this.scale);
    },
  };

  private scrambleBackdrop(w: World): void {
    const ctx = this.ctx;
    const s = this.scale;
    const C = SIGNAL.corner;
    const S = SIGNAL.size;
    ctx.globalAlpha = 0.5;
    for (const [x, y] of [
      [0, 0],
      [S - C, 0],
      [S - C, S - C],
      [0, S - C],
    ] as const) {
      ctx.fillRect(this.sx(x), this.sy(y + C), C * s, C * s);
    }
    ctx.globalAlpha = 1;
    ctx.setLineDash([2, 6]);
    ctx.beginPath();
    ctx.moveTo(this.sx(C), this.sy(C));
    ctx.lineTo(this.sx(S - C), this.sy(S - C));
    ctx.moveTo(this.sx(S - C), this.sy(C));
    ctx.lineTo(this.sx(C), this.sy(S - C));
    ctx.rect(this.sx(C), this.sy(S - C), (S - 2 * C) * s, (S - 2 * C) * s);
    ctx.stroke();
    ctx.setLineDash([]);
    if (!w.params.waves) return;
    ctx.font = '500 13px Allo, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = w.green ? this.palette.ink : this.palette.dim;
    ctx.fillText(`${w.green ? 'walk' : 'wait'} · ${Math.ceil(w.signalClock)}s`, this.sx(S / 2), this.sy(S / 2));
  }

  private recordTrail(w: World): void {
    if (w.t === this.lastTrailT) return;
    if (w.t < this.lastTrailT) this.trailCount = 0;
    this.lastTrailT = w.t;
    this.trailHead = (this.trailHead + 1) % TRAIL;
    this.trailX[this.trailHead] = w.x[0];
    this.trailY[this.trailHead] = w.y[0];
    this.trailCount = Math.min(this.trailCount + 1, TRAIL);
  }

  private drawTrail(w: World): void {
    if (this.trailCount < 2) return;
    const ctx = this.ctx;
    ctx.strokeStyle = this.palette.accent;
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    let prevX = NaN;
    for (let k = this.trailCount - 1; k >= 0; k--) {
      const idx = (this.trailHead - k + TRAIL) % TRAIL;
      const x = this.wrapX(w, this.trailX[idx]);
      const X = this.sx(x);
      const Y = this.sy(this.trailY[idx]);
      if (Number.isNaN(prevX) || Math.abs(x - prevX) > 2) ctx.moveTo(X, Y);
      else ctx.lineTo(X, Y);
      prevX = x;
    }
    ctx.stroke();
    ctx.globalAlpha = 1;
  }

  private drawSight(w: World): void {
    const you = w.params.you;
    if (you.policy === 'straight' || you.policy === 'manual') return;
    const ctx = this.ctx;
    const x = this.sx(this.wrapX(w, w.x[0]));
    const y = this.sy(w.y[0]);
    const sp = Math.hypot(w.vx[0], w.vy[0]);
    const heading = sp > 0.1 ? Math.atan2(w.vy[0], w.vx[0]) : Math.atan2(w.gy[0] - w.y[0], w.gx[0] - w.x[0]);
    const half = (Math.min(you.fov, 360) * Math.PI) / 360;
    const R = you.sense * this.scale;
    ctx.save();
    const sc = w.scenario;
    if (sc.corridor) {
      ctx.beginPath();
      ctx.rect(this.sx(0), this.sy(sc.corridor[1]), sc.width * this.scale, (sc.corridor[1] - sc.corridor[0]) * this.scale);
      ctx.clip();
    }
    ctx.fillStyle = this.palette.accent;
    ctx.globalAlpha = 0.06;
    ctx.beginPath();
    if (half >= Math.PI) ctx.arc(x, y, R, 0, TAU);
    else {
      ctx.moveTo(x, y);
      ctx.arc(x, y, R, -heading - half, -heading + half);
      ctx.closePath();
    }
    ctx.fill();
    ctx.restore();
  }

  private drawThreats(w: World): void {
    const ctx = this.ctx;
    const L = w.scenario.periodic;
    const reach = w.params.you.sense;
    const X = this.sx(this.wrapX(w, w.x[0]));
    const Y = this.sy(w.y[0]);
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = this.palette.warn;
    for (let j = 1; j < w.n; j++) {
      let px = w.x[j] - w.x[0];
      if (L > 0) px -= L * Math.round(px / L);
      const py = w.y[j] - w.y[0];
      if (px * px + py * py > reach * reach) continue;
      const t = timeToCollision(px, py, w.vx[0] - w.vx[j], w.vy[0] - w.vy[j], w.r[0] + w.r[j]);
      if (t > THREAT_HORIZON) continue;
      ctx.globalAlpha = Math.max(0.15, 1 - t / THREAT_HORIZON);
      ctx.beginPath();
      ctx.moveTo(X, Y);
      ctx.lineTo(X + px * this.scale, Y - py * this.scale);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  private drawPeople(w: World, alpha: number): void {
    const ctx = this.ctx;
    const pal = this.palette;
    const groups: readonly [number, string, boolean][] = [
      [KIND_CROWD, pal.ink, true],
      [KIND_DISTRACTED, pal.dim, true],
      [KIND_STANDING, pal.ink, false],
    ];
    const s = this.scale;
    for (const [kind, color, fill] of groups) {
      ctx.beginPath();
      let any = false;
      for (let i = 1; i < w.n; i++) {
        if (w.kind[i] !== kind) continue;
        any = true;
        let x = w.x[i];
        let y = w.y[i];
        const pxv = w.prevX[i];
        const pyv = w.prevY[i];
        if (Math.abs(x - pxv) < 1 && Math.abs(y - pyv) < 1) {
          x = pxv + (x - pxv) * alpha;
          y = pyv + (y - pyv) * alpha;
        }
        const X = this.sx(this.wrapX(w, x));
        const Y = this.sy(y);
        const R = w.r[i] * s;
        ctx.moveTo(X + R, Y);
        ctx.arc(X, Y, R, 0, TAU);
      }
      if (!any) continue;
      if (fill) {
        ctx.fillStyle = color;
        ctx.fill();
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.25;
        ctx.stroke();
      }
    }
  }

  private drawYou(w: World, alpha: number, goal: boolean): void {
    const ctx = this.ctx;
    const pal = this.palette;
    const s = this.scale;
    let x = w.x[0];
    let y = w.y[0];
    if (Math.abs(x - w.prevX[0]) < 1) x = w.prevX[0] + (x - w.prevX[0]) * alpha;
    if (Math.abs(y - w.prevY[0]) < 1) y = w.prevY[0] + (y - w.prevY[0]) * alpha;
    const X = this.sx(this.wrapX(w, x));
    const Y = this.sy(y);
    if (goal && w.trip.active && w.goalMode[0] !== GOAL_DIR) {
      const gx = this.sx(this.wrapX(w, w.trip.tx));
      const gy = this.sy(w.trip.ty);
      ctx.strokeStyle = pal.accent;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(gx, gy, w.scenario.arrive * s, 0, TAU);
      ctx.moveTo(gx - 4, gy - 4);
      ctx.lineTo(gx + 4, gy + 4);
      ctx.moveTo(gx + 4, gy - 4);
      ctx.lineTo(gx - 4, gy + 4);
      ctx.stroke();
    }
    const since = w.t - w.trip.lastBump;
    if (since < 0.6) {
      ctx.strokeStyle = pal.warn;
      ctx.globalAlpha = 1 - since / 0.6;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(X, Y, (w.r[0] + 0.6 * since + 0.15) * s, 0, TAU);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = pal.accent;
    ctx.beginPath();
    ctx.arc(X, Y, Math.max(3, w.r[0] * s), 0, TAU);
    ctx.fill();
    const vx = w.vx[0];
    const vy = w.vy[0];
    ctx.strokeStyle = pal.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(X, Y);
    ctx.lineTo(X + vx * s, Y - vy * s);
    ctx.stroke();
  }
}
