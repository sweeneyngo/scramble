import type { ScenarioId } from '../sim/params';
import { SIGNAL } from '../sim/scenarios';
import type { World } from '../sim/world';

const TAU = Math.PI * 2;

export interface Palette {
  bg: string;
  ink: string;
  dim: string;
  faint: string;
  accent: string;
  warn: string;
}

export function readPalette(): Palette {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string): string => css.getPropertyValue(name).trim();
  return { bg: v('--bg'), ink: v('--ink'), dim: v('--dim'), faint: v('--faint'), accent: v('--accent'), warn: v('--warn') };
}

export interface Spot {
  readonly x: number;
  readonly y: number;
}

export interface Pen {
  readonly ctx: CanvasRenderingContext2D;
  readonly palette: Palette;
  readonly scale: number;
  sx: (x: number) => number;
  sy: (y: number) => number;
}

export function drawBackdrop(w: World, pen: Pen): void {
  pen.ctx.lineWidth = 1;
  pen.ctx.strokeStyle = pen.palette.faint;
  pen.ctx.fillStyle = pen.palette.faint;
  BACKDROPS[w.scenario.id](w, pen);
}

const BACKDROPS: Record<ScenarioId, (w: World, pen: Pen) => void> = {
  scramble,
  sidewalk: (w, pen) => {
    const ctx = pen.ctx;
    ctx.strokeStyle = pen.palette.dim;
    ctx.beginPath();
    for (const y of w.scenario.corridor ?? []) {
      ctx.moveTo(pen.sx(0), pen.sy(y));
      ctx.lineTo(pen.sx(w.scenario.width), pen.sy(y));
    }
    ctx.stroke();
  },
  cross: (w, pen) => {
    const [lo, hi] = SIGNAL.band;
    const { width, height } = w.scenario;
    pen.ctx.globalAlpha = 0.35;
    pen.ctx.fillRect(pen.sx(0), pen.sy(hi), width * pen.scale, (hi - lo) * pen.scale);
    pen.ctx.fillRect(pen.sx(lo), pen.sy(height), (hi - lo) * pen.scale, height * pen.scale);
    pen.ctx.globalAlpha = 1;
  },
  plaza: (w, pen) => {
    pen.ctx.strokeRect(pen.sx(0), pen.sy(w.scenario.height), w.scenario.width * pen.scale, w.scenario.height * pen.scale);
  },
};

function scramble(w: World, pen: Pen): void {
  const ctx = pen.ctx;
  const s = pen.scale;
  const C = SIGNAL.corner;
  const S = SIGNAL.size;
  ctx.globalAlpha = 0.5;
  for (const [x, y] of [
    [0, 0],
    [S - C, 0],
    [S - C, S - C],
    [0, S - C],
  ] as const) {
    ctx.fillRect(pen.sx(x), pen.sy(y + C), C * s, C * s);
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([2, 6]);
  ctx.beginPath();
  ctx.moveTo(pen.sx(C), pen.sy(C));
  ctx.lineTo(pen.sx(S - C), pen.sy(S - C));
  ctx.moveTo(pen.sx(S - C), pen.sy(C));
  ctx.lineTo(pen.sx(C), pen.sy(S - C));
  ctx.rect(pen.sx(C), pen.sy(S - C), (S - 2 * C) * s, (S - 2 * C) * s);
  ctx.stroke();
  ctx.setLineDash([]);
  if (!w.params.waves) return;
  ctx.font = '500 13px Allo, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = w.green ? pen.palette.ink : pen.palette.dim;
  ctx.fillText(`${w.green ? 'walk' : 'wait'} · ${Math.ceil(w.signalClock)}s`, pen.sx(S / 2), pen.sy(S / 2));
}

export function bumpMap(scene: { width: number; height: number; periodic: number }, spots: readonly Spot[], width: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  const k = width / scene.width;
  const height = Math.max(24, Math.round(scene.height * k));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  Object.assign(canvas, { width: width * dpr, height: height * dpr });
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  const pal = readPalette();
  ctx.scale(dpr, dpr);
  ctx.strokeStyle = pal.faint;
  ctx.strokeRect(0.5, 0.5, width - 1, height - 1);
  ctx.fillStyle = pal.warn;
  ctx.globalAlpha = 0.25;
  const L = scene.periodic;
  for (const p of spots) {
    const x = L > 0 ? p.x - L * Math.floor(p.x / L) : p.x;
    ctx.beginPath();
    ctx.arc(x * k, height - p.y * (height / scene.height), Math.max(1.5, 0.7 * k), 0, TAU);
    ctx.fill();
  }
  return canvas;
}
