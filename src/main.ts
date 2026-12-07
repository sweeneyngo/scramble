import './style.css';
import { runPool, type Run } from './bench/pool';
import type { Job, JobResult } from './bench/run';
import { METRICS, bootstrap, perSeed, type Estimate } from './bench/stats';
import { DT } from './sim/constants';
import {
  AUTO_POLICIES,
  DEFAULT_TUNING,
  POLICIES,
  POLICY_LABEL,
  POLICY_NOTE,
  SCENARIO_IDS,
  cloneParams,
  defaultYou,
  isAutoPolicyId,
  isPolicyId,
  isScenarioId,
  type AutoPolicyId,
  type Params,
  type PolicyId,
  type ScenarioId,
} from './sim/params';
import { SCENARIOS } from './sim/scenarios';
import { World, stepWorld } from './sim/world';
import { el, mountSection, type Control, type Mounted } from './ui/controls';
import { Renderer, type Overlays } from './ui/render';
import { decodeParams, encodeParams } from './ui/url';

function must<T extends Element>(selector: string, type: { new (): T; prototype: T }): T {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`page is missing ${selector}`);
  return found;
}

const canvas = must('#view', HTMLCanvasElement);
const panel = must('#panel', HTMLElement);
const hud = must('#hud', HTMLElement);
const hudBumps = must('#hud .score b', HTMLElement);
const hudLabel = must('#hud .score span', HTMLElement);
const hudTrip = must('#hud .trip', HTMLElement);
const hudAvg = must('#hud .avg', HTMLElement);
const hudThreat = must('#hud .threat', HTMLElement);
const hudStatus = must('#hud .status', HTMLElement);
const legend = must('#legend', HTMLElement);
const legendStanding = must('#legend .standing', HTMLElement);
const dialog = must('#results', HTMLDialogElement);
const dialogBody = must('#results .body', HTMLElement);
const dialogClose = must('#results button', HTMLButtonElement);

const params: Params = decodeParams(location.search.slice(1));
let world = new World(params);
const renderer = new Renderer(canvas);
const overlays: Overlays = { trail: true, sight: true, threats: true, goal: true };
const SPEEDS = [0.25, 0.5, 1, 2, 4, 8] as const;
let speed = 1;
let paused = false;
let benchSeeds = 16;
let benchTrips = 2;
let bench: Run | null = null;

function rebuild(): void {
  world = new World(params);
  renderer.resetTrail();
  updateManual();
  syncUrl();
}

let urlTimer = 0;
function syncUrl(): void {
  clearTimeout(urlTimer);
  urlTimer = window.setTimeout(() => {
    const q = encodeParams(params);
    history.replaceState(null, '', q ? `?${q}` : location.pathname);
  }, 250);
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const isScenario = (id: ScenarioId) => () => params.scenario === id;
const isPolicy = (id: PolicyId) => () => params.you.policy === id;

const sceneMain: Control[] = [
  {
    kind: 'sel',
    label: 'place',
    options: () => SCENARIO_IDS.map((id) => [id, SCENARIOS[id].label] as const),
    get: () => params.scenario,
    set: (v) => {
      if (!isScenarioId(v)) return;
      params.scenario = v;
      params.people = SCENARIOS[v].people;
      rebuild();
    },
  },
  { kind: 'note', text: () => SCENARIOS[params.scenario].blurb },
  {
    kind: 'num',
    label: 'people',
    hint: 'Number of other pedestrians. Changing it restarts the scene.',
    min: 20,
    max: () => SCENARIOS[params.scenario].maxPeople,
    step: 10,
    get: () => params.people,
    set: (v) => {
      params.people = v;
      rebuild();
    },
  },
  {
    kind: 'num',
    label: 'not looking',
    hint: 'Share of the crowd on their phones. They walk straight at their goal and never yield. Restarts the scene.',
    min: 0,
    max: 0.6,
    step: 0.05,
    show: pct,
    get: () => params.distracted,
    set: (v) => {
      params.distracted = v;
      rebuild();
    },
  },
  {
    kind: 'num',
    label: 'standing still',
    hint: 'Share of people standing in place (tourists, photos). Restarts the scene.',
    min: 0,
    max: 0.4,
    step: 0.02,
    show: pct,
    get: () => params.standing,
    set: (v) => {
      params.standing = v;
      rebuild();
    },
    visible: isScenario('plaza'),
  },
  {
    kind: 'chk',
    label: 'walk signal (everyone crosses together)',
    get: () => params.waves,
    set: (v) => {
      params.waves = v;
      syncUrl();
    },
    visible: isScenario('scramble'),
  },
];

const sceneMore: Control[] = [
  {
    kind: 'sel',
    label: 'everyone else steers by',
    hint: 'How the rest of the crowd avoids each other. Changes apply immediately.',
    options: () => AUTO_POLICIES.map((id) => [id, POLICY_LABEL[id]] as const),
    get: () => params.crowdPolicy,
    set: (v) => {
      if (!isAutoPolicyId(v)) return;
      params.crowdPolicy = v;
      syncUrl();
    },
  },
];

const tune = params.you.tune;
const you: Control[] = [
  {
    kind: 'sel',
    label: 'strategy',
    options: () => POLICIES.map((id) => [id, POLICY_LABEL[id]] as const),
    get: () => params.you.policy,
    set: (v) => {
      if (!isPolicyId(v)) return;
      params.you.policy = v;
      syncUrl();
    },
  },
  { kind: 'note', text: () => POLICY_NOTE[params.you.policy] },
  { kind: 'num', label: 'walking speed', unit: ' m/s', min: 0.6, max: 2, step: 0.02, get: () => params.you.speed, set: (v) => (params.you.speed = v) },
  {
    kind: 'num',
    label: 'max acceleration',
    hint: 'How sharply you can brake, speed up or turn. Average adults manage about 1 to 3 m/s² while walking.',
    unit: ' m/s²',
    min: 0.3,
    max: 8,
    step: 0.1,
    get: () => params.you.maxAccel,
    set: (v) => (params.you.maxAccel = v),
  },
  {
    kind: 'num',
    label: 'reaction delay',
    hint: 'You see where people were this many seconds ago. Human visuomotor delay is about 0.2–0.5 s.',
    unit: ' s',
    min: 0,
    max: 1,
    step: 0.05,
    get: () => params.you.delay,
    set: (v) => (params.you.delay = v),
  },
  {
    kind: 'chk',
    label: 'extrapolate what you saw',
    hint: 'Project each person forward by their seen velocity × your delay before steering, as people do to cancel their own lag.',
    get: () => params.you.extrapolate,
    set: (v) => (params.you.extrapolate = v),
    visible: () => params.you.delay > 0,
  },
  {
    kind: 'num',
    label: 'field of view',
    hint: 'People outside this cone are ignored unless they are touching distance away.',
    unit: '°',
    min: 40,
    max: 360,
    step: 10,
    get: () => params.you.fov,
    set: (v) => (params.you.fov = v),
  },
  { kind: 'num', label: 'attention range', hint: 'How far away people are still noticed.', unit: ' m', min: 1, max: 12, step: 0.5, get: () => params.you.sense, set: (v) => (params.you.sense = v) },
  {
    kind: 'num',
    label: 'personal space',
    hint: 'Extra clearance you try to keep beyond body contact.',
    unit: ' m',
    min: 0,
    max: 0.6,
    step: 0.02,
    get: () => params.you.margin,
    set: (v) => (params.you.margin = v),
  },
  { kind: 'num', label: 'body radius', unit: ' m', min: 0.15, max: 0.35, step: 0.01, get: () => params.you.radius, set: (v) => (params.you.radius = v) },
  { kind: 'num', label: 'strength A', unit: ' m/s²', min: 0, max: 12, step: 0.1, get: () => tune.socialA, set: (v) => (tune.socialA = v), visible: isPolicy('social') },
  { kind: 'num', label: 'range B', unit: ' m', min: 0.05, max: 1.5, step: 0.01, get: () => tune.socialB, set: (v) => (tune.socialB = v), visible: isPolicy('social') },
  {
    kind: 'num',
    label: 'rear weight λ',
    hint: 'How much people behind you count compared with people in front (1 means equally).',
    min: 0,
    max: 1,
    step: 0.05,
    get: () => tune.socialLambda,
    set: (v) => (tune.socialLambda = v),
    visible: isPolicy('social'),
  },
  { kind: 'num', label: 'strength k', min: 0.1, max: 6, step: 0.1, get: () => tune.ttcK, set: (v) => (tune.ttcK = v), visible: isPolicy('ttc') },
  {
    kind: 'num',
    label: 'anticipation τ₀',
    hint: 'Look-ahead time. Collisions predicted much later than this are mostly ignored. The fit to real crowds is about 3 s.',
    unit: ' s',
    min: 0.3,
    max: 8,
    step: 0.1,
    get: () => tune.ttcTau0,
    set: (v) => (tune.ttcTau0 = v),
    visible: isPolicy('ttc'),
  },
  { kind: 'num', label: 'time horizon', unit: ' s', min: 0.3, max: 8, step: 0.1, get: () => tune.orcaHorizon, set: (v) => (tune.orcaHorizon = v), visible: isPolicy('orca') },
  { kind: 'num', label: 'neighbours considered', min: 1, max: 30, step: 1, get: () => tune.orcaNeighbors, set: (v) => (tune.orcaNeighbors = v), visible: isPolicy('orca') },
  { kind: 'num', label: 'horizon distance', unit: ' m', min: 1, max: 15, step: 0.5, get: () => tune.visionDmax, set: (v) => (tune.visionDmax = v), visible: isPolicy('vision') },
  {
    kind: 'num',
    label: 'safety time τ',
    hint: 'Speed is capped so the gap to the first obstacle is at least speed × τ.',
    unit: ' s',
    min: 0.1,
    max: 2,
    step: 0.05,
    get: () => tune.visionTau,
    set: (v) => (tune.visionTau = v),
    visible: isPolicy('vision'),
  },
];

const BASIC = new Set(['strategy', 'walking speed', 'reaction delay', 'extrapolate what you saw']);
const youMain = you.filter((c) => c.kind === 'note' || BASIC.has(c.label));
const youMore = you.filter((c) => c.kind !== 'note' && !BASIC.has(c.label));

const view: Control[] = [
  { kind: 'chk', label: 'your trail', get: () => overlays.trail, set: (v) => (overlays.trail = v) },
  { kind: 'chk', label: 'what you notice (field of view and range)', get: () => overlays.sight, set: (v) => (overlays.sight = v) },
  { kind: 'chk', label: 'lines to anyone on a collision course', get: () => overlays.threats, set: (v) => (overlays.threats = v) },
  { kind: 'chk', label: 'your goal', get: () => overlays.goal, set: (v) => (overlays.goal = v) },
];

function button(text: string, onClick: () => void, title?: string): HTMLButtonElement {
  const b = el('button', undefined, text);
  b.type = 'button';
  if (title) b.title = title;
  b.addEventListener('click', () => {
    b.blur();
    onClick();
  });
  return b;
}

const header = el('header');
const title = el('h1', undefined, 'scramble');
const intro = el(
  'p',
  'intro',
  'You are the orange dot, walking to the ✕ and back. Pick how you steer, watch the bump count, then compare every strategy on the same crowds.',
);
header.append(title, intro);

const transport = el('div', 'transport');
const pauseBtn = button('pause', () => togglePause(), 'Space');
const speedSel = el('select');
speedSel.setAttribute('aria-label', 'simulation speed');
for (const s of SPEEDS) speedSel.append(Object.assign(el('option', undefined, `${s}×`), { value: String(s) }));
speedSel.value = '1';
speedSel.addEventListener('change', () => (speed = Number(speedSel.value)));
transport.append(
  pauseBtn,
  button('restart', () => rebuild(), 'R'),
  button(
    'new crowd',
    () => {
      params.seed++;
      rebuild();
    },
    'N',
  ),
  speedSel,
);

const resetBtn = button('reset to defaults', () => {
  const d = defaultYou();
  Object.assign(params.you, d, { tune: params.you.tune });
  Object.assign(params.you.tune, DEFAULT_TUNING);
  refresh();
  syncUrl();
});
const sceneSec = mountSection('place', sceneMain, refresh, { label: 'crowd behaviour', controls: sceneMore });
const youSec = mountSection(
  'you',
  youMain,
  () => {
    refresh();
    syncUrl();
  },
  { label: 'body, senses and tuning', controls: youMore, extra: [resetBtn] },
);
const viewSec = mountSection('', [], refresh, { label: 'display', controls: view });
const sections: Mounted[] = [sceneSec, youSec, viewSec];

const compare = el('section');
compare.append(el('h2', undefined, 'compare'));
compare.append(el('p', 'note', 'Runs every strategy on the same crowds in the background and ranks them by bumps.'));
const benchRow = el('div', 'transport');
const seedsSel = el('select');
seedsSel.setAttribute('aria-label', 'seeds');
for (const n of [8, 16, 32, 64]) seedsSel.append(Object.assign(el('option', undefined, `${n} seeds`), { value: String(n) }));
seedsSel.value = String(benchSeeds);
seedsSel.addEventListener('change', () => (benchSeeds = Number(seedsSel.value)));
const tripsSel = el('select');
tripsSel.setAttribute('aria-label', 'trips per seed');
for (const n of [1, 2, 4]) tripsSel.append(Object.assign(el('option', undefined, `${n} trip${n > 1 ? 's' : ''}/seed`), { value: String(n) }));
tripsSel.value = String(benchTrips);
tripsSel.addEventListener('change', () => (benchTrips = Number(tripsSel.value)));
const RUN_LABEL = 'compare strategies';
const runBtn = button(RUN_LABEL, () => startBench());
runBtn.classList.add('primary');
const benchStatus = el('p', 'note');
benchRow.append(seedsSel, tripsSel);
compare.append(runBtn, benchRow, benchStatus);

const footer = el('footer');
footer.innerHTML =
  '<kbd>space</kbd> pause · <kbd>R</kbd> restart · <kbd>N</kbd> new crowd · <a href="https://github.com/sweeneyngo/scramble">source</a>';

panel.append(header, transport, sceneSec.root, youSec.root, compare, viewSec.root, footer);

function refresh(): void {
  for (const s of sections) s.refresh();
}
refresh();

function togglePause(): void {
  paused = !paused;
  pauseBtn.textContent = paused ? 'play' : 'pause';
}

function startBench(): void {
  if (bench) {
    bench.cancel();
    bench = null;
    runBtn.textContent = RUN_LABEL;
    benchStatus.textContent = 'Cancelled.';
    return;
  }
  const snapshot = cloneParams(params);
  const seeds = benchSeeds;
  const trips = benchTrips;
  const jobs: Job[] = [];
  for (const policy of AUTO_POLICIES) for (let s = 0; s < seeds; s++) jobs.push({ params: snapshot, policy, seed: 1000 + s, trips });
  const t0 = performance.now();
  runBtn.textContent = 'cancel';
  benchStatus.textContent = `0 of ${jobs.length} runs`;
  bench = runPool(jobs, (done, total) => {
    benchStatus.textContent = `${done} of ${total} runs`;
  });
  bench.done
    .then((results) => {
      benchStatus.textContent = `${jobs.length} runs in ${((performance.now() - t0) / 1000).toFixed(1)} s.`;
      showResults({ p: snapshot, seeds, trips, results });
    })
    .catch((e: unknown) => {
      benchStatus.textContent = `Failed: ${String(e)}`;
    })
    .finally(() => {
      bench = null;
      runBtn.textContent = RUN_LABEL;
    });
}

function showResults({ p, seeds, trips, results }: { p: Params; seeds: number; trips: number; results: readonly JobResult[] }): void {
  const rows = AUTO_POLICIES.map((policy) => {
    const perPolicy = results.filter((r) => r.policy === policy).map((r) => r.trips);
    return { policy, est: METRICS.map((m) => bootstrap(perSeed(perPolicy, m))) };
  });
  const BUMPS = METRICS.findIndex((m) => m.key === 'bumps');
  const contenders = rows.filter((r) => r.policy !== 'straight').sort((a, b) => a.est[BUMPS].mean - b.est[BUMPS].mean);
  const baselineRow = rows.find((r) => r.policy === 'straight');
  const ranked = baselineRow ? [...contenders, baselineRow] : contenders;
  const best = METRICS.map((m, k) => {
    const means = contenders.map((r) => r.est[k].mean).filter(Number.isFinite);
    const top = m.better === 'low' ? Math.min(...means) : Math.max(...means);
    return means.filter((v) => v === top).length === 1 ? top : NaN;
  });
  const table = el('table');
  const head = el('tr');
  head.append(el('th', undefined, 'strategy'));
  for (const m of METRICS) {
    const th = el('th');
    th.title = m.hint;
    th.append(el('span', undefined, m.label), el('small', undefined, m.unit));
    head.append(th);
  }
  table.append(head);
  for (const { policy, est } of ranked) {
    const baseline = policy === 'straight';
    const tr = el('tr', baseline ? 'baseline' : undefined);
    tr.append(el('th', undefined, baseline ? `${POLICY_LABEL[policy]} (baseline)` : POLICY_LABEL[policy]));
    METRICS.forEach((m, k) => {
      const e = est[k];
      const td = el('td');
      const top = el('span', !baseline && e.mean === best[k] ? 'best' : undefined, Number.isFinite(e.mean) ? e.mean.toFixed(m.digits) : '–');
      td.append(top, el('small', undefined, Number.isFinite(e.lo) ? `${e.lo.toFixed(m.digits)} to ${e.hi.toFixed(m.digits)}` : ''));
      tr.append(td);
    });
    table.append(tr);
  }
  const sc = SCENARIOS[p.scenario];
  dialogBody.replaceChildren(
    verdict(contenders, baselineRow, BUMPS),
    el(
      'p',
      'note',
      `${sc.label}, ${p.people} people, crowd steering by ${POLICY_LABEL[p.crowdPolicy].toLowerCase()}, ${pct(p.distracted)} not looking. ` +
        `Your speed ${p.you.speed} m/s, reaction delay ${p.you.delay} s${p.you.delay > 0 && p.you.extrapolate ? ' (extrapolated)' : ''}, field of view ${p.you.fov}°. ${seeds} seeds × ${trips} trip(s). ` +
        'Rows are sorted by bumps. Small text is the 95% interval: where intervals overlap, treat the difference as noise. Bumps count any contact, including people who walk into you.',
    ),
    table,
  );
  dialog.showModal();
}

type Row = { policy: AutoPolicyId; est: Estimate[] };

function verdict(contenders: readonly Row[], baseline: Row | undefined, k: number): HTMLElement {
  const p = el('p', 'verdict');
  const top = contenders[0];
  if (!top || !Number.isFinite(top.est[k].mean)) return p;
  const e = top.est[k];
  const tied = contenders.slice(1).filter((r) => r.est[k].lo <= e.hi);
  const names = tied.map((r) => POLICY_LABEL[r.policy]);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  const base = baseline ? ` Walking straight: ${baseline.est[k].mean.toFixed(2)}.` : '';
  const rest = tied.length === 0 ? ' Clearly ahead of the others.' : ` ${list} ${tied.length > 1 ? 'are' : 'is'} within noise of it.`;
  if (baseline && baseline.est[k].hi < e.lo) {
    p.append(el('b', undefined, `Walking straight bumps least here: ${baseline.est[k].mean.toFixed(2)} per trip.`), ` Every avoiding strategy does worse. The best of them is ${POLICY_LABEL[top.policy]}, at ${e.mean.toFixed(2)}.`);
    return p;
  }
  p.append(el('b', undefined, `Fewest bumps: ${POLICY_LABEL[top.policy]}, ${e.mean.toFixed(2)} per trip.`), rest + base);
  return p;
}

dialogClose.addEventListener('click', () => dialog.close());

const keys = new Set<string>();
function updateManual(): void {
  let x = 0;
  let y = 0;
  if (keys.has('ArrowLeft') || keys.has('KeyA')) x -= 1;
  if (keys.has('ArrowRight') || keys.has('KeyD')) x += 1;
  if (keys.has('ArrowUp') || keys.has('KeyW')) y += 1;
  if (keys.has('ArrowDown') || keys.has('KeyS')) y -= 1;
  world.manualX = x;
  world.manualY = y;
  world.manualSlow = keys.has('ShiftLeft') || keys.has('ShiftRight');
}

const STEER = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'ShiftLeft', 'ShiftRight']);
window.addEventListener('keydown', (e) => {
  const t = e.target;
  if ((t instanceof HTMLInputElement && t.type !== 'checkbox') || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (STEER.has(e.code) && params.you.policy === 'manual') {
    keys.add(e.code);
    updateManual();
    e.preventDefault();
    return;
  }
  if (e.code === 'Space') {
    togglePause();
    e.preventDefault();
  } else if (e.code === 'KeyR') rebuild();
  else if (e.code === 'KeyN') {
    params.seed++;
    rebuild();
  }
});
window.addEventListener('keyup', (e) => {
  if (keys.delete(e.code)) updateManual();
});
window.addEventListener('blur', () => {
  keys.clear();
  updateManual();
});

const BUDGET_MS = 14;
let last = performance.now();
let acc = 0;
let simRate = 1;
let hudAt = 0;

function insets(): [number, number, number] {
  const r = panel.getBoundingClientRect();
  const wide = r.left > window.innerWidth * 0.4;
  const top = hud.getBoundingClientRect().bottom;
  return wide ? [window.innerWidth - r.left, 0, top] : [0, window.innerHeight - r.top, top];
}

function frame(now: number): void {
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  let stepped = 0;
  if (!paused) {
    acc += real * speed;
    const t0 = performance.now();
    while (acc >= DT) {
      stepWorld(world);
      acc -= DT;
      stepped++;
      if (performance.now() - t0 > BUDGET_MS) {
        acc = 0;
        break;
      }
    }
    if (real > 0) simRate = 0.95 * simRate + (0.05 * (stepped * DT)) / real;
  }
  const [ir, ib, it] = insets();
  legend.style.bottom = `${ib + 12}px`;
  renderer.layout(world, ir, ib, it);
  renderer.draw(world, paused ? 1 : acc / DT, overlays);
  if (now - hudAt > 100) {
    hudAt = now;
    drawHud(now);
  }
  requestAnimationFrame(frame);
}

function fmt(v: number, d: number): string {
  return Number.isFinite(v) ? v.toFixed(d) : '–';
}

let shownBumps = -1;
let flashUntil = 0;

function setLine(node: HTMLElement, text: string): void {
  node.textContent = text || '\u00a0';
}

function drawHud(now: number): void {
  const tr = world.trip;
  const done = tr.results;
  const lastTrip = done[done.length - 1];
  let bumps = tr.collisions;
  let label = 'bumps this trip';
  if (!tr.active) {
    bumps = lastTrip ? lastTrip.collisions : 0;
    label = params.scenario === 'scramble' && params.waves && !world.green ? 'waiting for the walk signal' : lastTrip ? 'bumps last trip' : 'getting ready';
  }
  if (tr.active && bumps > shownBumps && shownBumps >= 0) flashUntil = now + 500;
  shownBumps = tr.active ? bumps : -1;
  hudBumps.textContent = String(bumps);
  hudBumps.classList.toggle('hit', now < flashUntil);
  hudLabel.textContent = label;
  setLine(hudTrip, tr.active ? `trip ${done.length + 1} · ${fmt(tr.time, 0)} s, about ${fmt(tr.ideal, 0)} s without anyone in the way` : '');
  if (done.length > 0) {
    let sum = 0;
    for (const t of done) sum += t.collisions;
    setLine(hudAvg, `average ${fmt(sum / done.length, 2)} bumps per trip over ${done.length} trip${done.length > 1 ? 's' : ''}`);
  } else setLine(hudAvg, 'average appears after the first trip');
  const th = renderer.threat;
  setLine(hudThreat, overlays.threats && Number.isFinite(th.ttc) ? `collision course: contact in ${fmt(th.ttc, 1)} s unless someone turns` : '');
  const steer = params.you.policy === 'manual' ? 'steer with arrow keys or WASD, Shift to slow down' : '';
  const slow = !paused && simRate < 0.9 ? `running at ${fmt(simRate, 1)}× real time` : '';
  setLine(hudStatus, paused ? 'paused · space to resume' : [steer, slow].filter(Boolean).join(' · '));
  legendStanding.hidden = !(params.scenario === 'plaza' && params.standing > 0);
}

requestAnimationFrame(frame);
