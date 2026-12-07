import { ARRIVE_PASS, ARRIVE_STOP, DT, GOAL_DIR, GOAL_POINT, KIND_CROWD, KIND_DISTRACTED, KIND_STANDING, KIND_YOU, type Kind } from './constants';
import type { ScenarioId } from './params';
import { uniform } from './rng';
import type { World } from './world';

export type Target = readonly [number, number];

export interface Scenario {
  readonly id: ScenarioId;
  readonly label: string;
  readonly blurb: string;
  readonly width: number;
  readonly height: number;
  readonly periodic: number;
  readonly corridor: readonly [number, number] | null;
  readonly arrive: number;
  readonly warmup: number;
  readonly people: number;
  readonly maxPeople: number;
  populate(w: World): void;
  tick(w: World): void;
  youTarget(w: World): Target | null;
}

function crowdKind(w: World): Kind {
  return w.rng() < w.params.distracted ? KIND_DISTRACTED : KIND_CROWD;
}

const SQ = 40;
const CORNER = 8;
const GREEN = 30;
const RED = 25;
const FIRST_GREEN = 6;
const PHASE_WAIT = 0;
const PHASE_CROSS = 1;
const PHASE_EXIT = 2;

function cornerOrigin(c: number): Target {
  const right = c === 1 || c === 2;
  const top = c === 2 || c === 3;
  return [right ? SQ - CORNER : 0, top ? SQ - CORNER : 0];
}

function cornerAt(x: number, y: number): number {
  const left = x < CORNER;
  const right = x > SQ - CORNER;
  const bottom = y < CORNER;
  const top = y > SQ - CORNER;
  if (left && bottom) return 0;
  if (right && bottom) return 1;
  if (right && top) return 2;
  if (left && top) return 3;
  return -1;
}

function cornerSpot(w: World, c: number): Target {
  const [ox, oy] = cornerOrigin(c);
  return [ox + uniform(w.rng, 0.6, CORNER - 0.6), oy + uniform(w.rng, 0.6, CORNER - 0.6)];
}

function cornerEdge(w: World, c: number, outside: number): Target {
  const [ox, oy] = cornerOrigin(c);
  const right = c === 1 || c === 2;
  const top = c === 2 || c === 3;
  const along = uniform(w.rng, 0.6, CORNER - 0.6);
  if (w.rng() < 0.5) return [right ? SQ + outside : -outside, oy + along];
  return [ox + along, top ? SQ + outside : -outside];
}

function pickDestination(w: World, c: number): number {
  const u = w.rng();
  if (u < 0.3) return (c + 2) % 4;
  return u < 0.65 ? (c + 1) % 4 : (c + 3) % 4;
}

const YOU_FROM: Target = [6, 6];
const YOU_TO: Target = [SQ - 6, SQ - 6];

const scramble: Scenario = {
  id: 'scramble',
  label: 'Scramble crossing',
  blurb: 'A Shibuya-style intersection. Crowds gather at four corners and everyone crosses at once, diagonals included, when the signal turns.',
  width: SQ,
  height: SQ,
  periodic: 0,
  corridor: null,
  arrive: 2,
  warmup: 0,
  people: 400,
  maxPeople: 1000,
  populate(w) {
    w.add(KIND_YOU, YOU_FROM[0], YOU_FROM[1]);
    const total = w.cap - 1;
    for (let k = 0; k < total; k++) {
      const c = Math.floor(w.rng() * 4);
      const [x, y] = cornerSpot(w, c);
      const i = w.add(crowdKind(w), x, y);
      w.phase[i] = PHASE_WAIT;
      w.tag[i] = pickDestination(w, c);
    }
    w.green = !w.params.waves;
    w.signalClock = FIRST_GREEN;
  },
  tick(w) {
    if (w.params.waves) {
      w.signalClock -= DT;
      if (w.signalClock <= 0) {
        w.green = !w.green;
        w.signalClock = w.green ? GREEN : RED;
      }
    } else {
      w.green = true;
    }
    for (let i = 1; i < w.n; i++) {
      const x = w.x[i];
      const y = w.y[i];
      const phase = w.phase[i];
      if (phase === PHASE_WAIT) {
        const here = cornerAt(x, y);
        if (w.green && here >= 0) {
          let dest = w.tag[i];
          if (dest === here) dest = (here + 2) % 4;
          const [gx, gy] = cornerSpot(w, dest);
          w.goal(i, gx, gy, GOAL_POINT, ARRIVE_PASS);
          w.phase[i] = PHASE_CROSS;
          w.tag[i] = dest;
        } else if (w.slow[i] && Math.hypot(w.gx[i] - x, w.gy[i] - y) < 1.2) {
          w.goal(i, x, y, GOAL_POINT, ARRIVE_STOP);
        }
      } else if (phase === PHASE_CROSS) {
        if (cornerAt(x, y) === w.tag[i]) {
          const [ex, ey] = cornerEdge(w, w.tag[i], 2);
          w.goal(i, ex, ey, GOAL_POINT, ARRIVE_PASS);
          w.phase[i] = PHASE_EXIT;
        }
      } else if (x < -1 || x > SQ + 1 || y < -1 || y > SQ + 1) {
        const c = Math.floor(w.rng() * 4);
        const [sx, sy] = cornerEdge(w, c, 0.8);
        w.teleport(i, sx, sy, 0, 0);
        const [gx, gy] = cornerSpot(w, c);
        w.goal(i, gx, gy, GOAL_POINT, ARRIVE_STOP);
        w.phase[i] = PHASE_WAIT;
        w.tag[i] = pickDestination(w, c);
      }
    }
  },
  youTarget(w) {
    if (!w.green) return null;
    return w.y[0] < SQ / 2 ? YOU_TO : YOU_FROM;
  },
};

const SW_L = 50;
const SW_W = 7;

const sidewalk: Scenario = {
  id: 'sidewalk',
  label: 'Two-way sidewalk',
  blurb: 'A packed Times Square sidewalk, half walking each way. Lanes tend to form on their own. You walk 40 m with the flow.',
  width: SW_L,
  height: SW_W,
  periodic: SW_L,
  corridor: [0, SW_W],
  arrive: 0.8,
  warmup: 10,
  people: 260,
  maxPeople: 600,
  populate(w) {
    w.add(KIND_YOU, 5, SW_W / 2);
    const total = w.cap - 1;
    for (let k = 0; k < total; k++) {
      const i = w.add(crowdKind(w), uniform(w.rng, 0, SW_L), uniform(w.rng, 0.3, SW_W - 0.3));
      const dir = w.rng() < 0.5 ? 1 : -1;
      w.goal(i, dir, 0, GOAL_DIR, ARRIVE_PASS);
      w.vx[i] = dir * w.v0[i];
    }
  },
  tick(w) {
    for (let i = 1; i < w.n; i++) {
      const x = w.x[i];
      if (x < 0 || x >= SW_L) {
        const wrapped = x - SW_L * Math.floor(x / SW_L);
        w.x[i] = wrapped;
        w.prevX[i] = wrapped;
      }
    }
  },
  youTarget(w) {
    return [w.x[0] + 40, SW_W / 2];
  },
};

const PZ = 40;

function edgePoint(w: World, side: number, outside: number): Target {
  const along = uniform(w.rng, 1, PZ - 1);
  switch (side) {
    case 0:
      return [along, -outside];
    case 1:
      return [PZ + outside, along];
    case 2:
      return [along, PZ + outside];
    default:
      return [-outside, along];
  }
}

function plazaGoal(w: World, i: number, from: number): void {
  const side = (from + 1 + Math.floor(w.rng() * 3)) % 4;
  const [gx, gy] = edgePoint(w, side, 0.8);
  w.goal(i, gx, gy, GOAL_POINT, ARRIVE_PASS);
}

const plaza: Scenario = {
  id: 'plaza',
  label: 'Open plaza',
  blurb: 'An open square where people cut across in every direction, around tourists standing still. You walk across it.',
  width: PZ,
  height: PZ,
  periodic: 0,
  corridor: null,
  arrive: 0.8,
  warmup: 10,
  people: 350,
  maxPeople: 1600,
  populate(w) {
    w.add(KIND_YOU, 3, PZ / 2);
    const total = w.cap - 1;
    for (let k = 0; k < total; k++) {
      const x = uniform(w.rng, 0.5, PZ - 0.5);
      const y = uniform(w.rng, 0.5, PZ - 0.5);
      if (w.rng() < w.params.standing) {
        const i = w.add(KIND_STANDING, x, y);
        w.v0[i] = 0.6;
        continue;
      }
      const i = w.add(crowdKind(w), x, y);
      plazaGoal(w, i, Math.floor(w.rng() * 4));
    }
  },
  tick(w) {
    for (let i = 1; i < w.n; i++) {
      if (w.kind[i] === KIND_STANDING) continue;
      const dx = w.gx[i] - w.x[i];
      const dy = w.gy[i] - w.y[i];
      if (dx * dx + dy * dy < 1) {
        const side = Math.floor(w.rng() * 4);
        const [sx, sy] = edgePoint(w, side, 0.6);
        w.teleport(i, sx, sy, 0, 0);
        plazaGoal(w, i, side);
      }
    }
  },
  youTarget(w) {
    const y = PZ / 2 + uniform(w.rng, -8, 8);
    return w.x[0] < PZ / 2 ? [PZ - 3, y] : [3, y];
  },
};

const CX = 40;
const BAND_LO = 14;
const BAND_HI = 26;

const cross: Scenario = {
  id: 'cross',
  label: 'Crossing streams',
  blurb: 'Two streams meet at right angles, as at a busy junction. Diagonal stripes usually form where they cross. You cut through on the diagonal.',
  width: CX,
  height: CX,
  periodic: 0,
  corridor: null,
  arrive: 0.8,
  warmup: 10,
  people: 300,
  maxPeople: 1000,
  populate(w) {
    w.add(KIND_YOU, 6, 6);
    const total = w.cap - 1;
    for (let k = 0; k < total; k++) {
      const east = k % 2 === 0;
      const along = uniform(w.rng, 0, CX);
      const across = uniform(w.rng, BAND_LO, BAND_HI);
      const i = w.add(crowdKind(w), east ? along : across, east ? across : along);
      w.goal(i, east ? 1 : 0, east ? 0 : 1, GOAL_DIR, ARRIVE_PASS);
      w.tag[i] = east ? 0 : 1;
    }
  },
  tick(w) {
    for (let i = 1; i < w.n; i++) {
      if (w.tag[i] === 0 && w.x[i] > CX + 0.8) {
        w.teleport(i, -0.8, uniform(w.rng, BAND_LO, BAND_HI), w.vx[i], 0);
      } else if (w.tag[i] === 1 && w.y[i] > CX + 0.8) {
        w.teleport(i, uniform(w.rng, BAND_LO, BAND_HI), -0.8, 0, w.vy[i]);
      }
    }
  },
  youTarget(w) {
    return w.x[0] < CX / 2 ? [CX - 6, CX - 6] : [6, 6];
  },
};

export const SCENARIOS: Record<ScenarioId, Scenario> = { scramble, sidewalk, plaza, cross };

export const SIGNAL = { green: GREEN, red: RED, corner: CORNER, size: SQ, band: [BAND_LO, BAND_HI] as const };
