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
} from './sim/params';
import { SCENARIOS } from './sim/scenarios';
import { World, stepWorld } from './sim/world';
import { chk, el, mountSection, num, type Control } from './ui/controls';
import { Renderer, type Overlays } from './ui/render';
import { decodeParams, encodeParams } from './ui/url';

function must<T extends Element>(selector: string, type: { new (): T; prototype: T }): T {
  const found = document.querySelector(selector);
  if (!(found instanceof type)) throw new Error(`page is missing ${selector}`);
  return found;
}

const canvas = must('#view', HTMLCanvasElement);
const panel = must('#panel', HTMLElement);
const legend = must('#legend', HTMLElement);
const legendStanding = must('#legend .standing', HTMLElement);
const dialog = must('#results', HTMLDialogElement);
const dialogBody = must('#results .body', HTMLElement);
must('#results button', HTMLButtonElement).addEventListener('click', () => {
  dialog.close();
});

const params: Params = decodeParams(location.search.slice(1));
let world = new World(params);
const renderer = new Renderer(canvas);
const overlays: Overlays = { trail: true, sight: true, threats: true, goal: true };
const run = { speed: 1, paused: false, seeds: 16, trips: 2 };
let bench: Run | null = null;
let urlTimer = 0;

function syncUrl(): void {
  clearTimeout(urlTimer);
  urlTimer = window.setTimeout(() => {
    const q = encodeParams(params);
    history.replaceState(null, '', q ? `?${q}` : location.pathname);
  }, 250);
}

function rebuild(): void {
  world = new World(params);
  renderer.resetTrail();
  updateManual();
  syncUrl();
}

const pct = (v: number): string => `${Math.round(v * 100)}%`;
const inScene = (id: Params['scenario']) => (): boolean => params.scenario === id;
const using = (id: PolicyId) => (): boolean => params.you.policy === id;
const { you, you: { tune } } = params;

const sceneMain: Control[] = [
  {
    kind: 'sel',
    label: 'place',
    hint: SCENARIO_IDS.map((id) => `${SCENARIOS[id].label}: ${SCENARIOS[id].blurb}`).join('\n'),
    options: () => SCENARIO_IDS.map((id) => [id, SCENARIOS[id].label] as const),
    get: () => params.scenario,
    set: (v) => {
      if (!isScenarioId(v)) return;
      params.scenario = v;
      params.people = SCENARIOS[v].people;
      rebuild();
    },
  },
  num(params, 'people', 'people', { min: 20, max: () => SCENARIOS[params.scenario].maxPeople, step: 10, after: rebuild }),
  num(params, 'distracted', 'on their phone', { min: 0, max: 0.6, step: 0.05, show: pct, after: rebuild, hint: 'They walk straight at their goal and never yield.' }),
  num(params, 'standing', 'standing still', { min: 0, max: 0.4, step: 0.02, show: pct, after: rebuild, visible: inScene('plaza') }),
  chk(params, 'waves', 'walk signal', { visible: inScene('scramble'), after: syncUrl, hint: 'Everyone crosses together when the signal turns.' }),
];

const sceneMore: Control[] = [
  {
    kind: 'sel',
    label: 'everyone else steers by',
    options: () => AUTO_POLICIES.map((id) => [id, POLICY_LABEL[id]] as const),
    get: () => params.crowdPolicy,
    set: (v) => {
      if (isAutoPolicyId(v)) params.crowdPolicy = v;
    },
  },
];

const youMain: Control[] = [
  {
    kind: 'sel',
    label: 'strategy',
    hint: POLICIES.map((id) => `${POLICY_LABEL[id]}: ${POLICY_NOTE[id]}`).join('\n'),
    options: () => POLICIES.map((id) => [id, POLICY_LABEL[id]] as const),
    get: () => you.policy,
    set: (v) => {
      if (isPolicyId(v)) you.policy = v;
    },
  },
  num(you, 'speed', 'walking speed', { min: 0.6, max: 2, step: 0.02, unit: ' m/s' }),
  num(you, 'delay', 'reaction delay', { min: 0, max: 1, step: 0.05, unit: ' s', hint: 'You see where people were this long ago. Humans: about 0.2–0.5 s.' }),
  chk(you, 'extrapolate', 'extrapolate what you saw', { visible: () => you.delay > 0, hint: 'Project each person forward by velocity × delay before steering.' }),
];

const youMore: Control[] = [
  num(you, 'maxAccel', 'max acceleration', { min: 0.3, max: 8, step: 0.1, unit: ' m/s²' }),
  num(you, 'fov', 'field of view', { min: 40, max: 360, step: 10, unit: '°' }),
  num(you, 'sense', 'attention range', { min: 1, max: 12, step: 0.5, unit: ' m' }),
  num(you, 'margin', 'personal space', { min: 0, max: 0.6, step: 0.02, unit: ' m' }),
  num(you, 'radius', 'body radius', { min: 0.15, max: 0.35, step: 0.01, unit: ' m' }),
  num(tune, 'socialA', 'strength A', { min: 0, max: 12, step: 0.1, unit: ' m/s²', visible: using('social') }),
  num(tune, 'socialB', 'range B', { min: 0.05, max: 1.5, step: 0.01, unit: ' m', visible: using('social') }),
  num(tune, 'socialLambda', 'rear weight λ', { min: 0, max: 1, step: 0.05, visible: using('social') }),
  num(tune, 'ttcK', 'strength k', { min: 0.1, max: 6, step: 0.1, visible: using('ttc') }),
  num(tune, 'ttcTau0', 'anticipation τ₀', { min: 0.3, max: 8, step: 0.1, unit: ' s', visible: using('ttc') }),
  num(tune, 'orcaHorizon', 'time horizon', { min: 0.3, max: 8, step: 0.1, unit: ' s', visible: using('orca') }),
  num(tune, 'orcaNeighbors', 'neighbours considered', { min: 1, max: 30, step: 1, visible: using('orca') }),
  num(tune, 'visionDmax', 'horizon distance', { min: 1, max: 15, step: 0.5, unit: ' m', visible: using('vision') }),
  num(tune, 'visionTau', 'safety time τ', { min: 0.1, max: 2, step: 0.05, unit: ' s', visible: using('vision') }),
  num(tune, 'planHorizon', 'look ahead', { min: 0.5, max: 8, step: 0.1, unit: ' s', visible: using('plan') }),
  num(tune, 'planCaution', 'caution', { min: 0, max: 8, step: 0.1, visible: using('plan') }),
];

const view: Control[] = [
  chk(overlays, 'trail', 'trail'),
  chk(overlays, 'sight', 'field of view'),
  chk(overlays, 'threats', 'collision lines'),
  chk(overlays, 'goal', 'goal'),
];

function button(text: string, onClick: () => void, cls?: string): HTMLButtonElement {
  const b = Object.assign(el('button', cls, text), { type: 'button' });
  b.addEventListener('click', () => {
    b.blur();
    onClick();
  });
  return b;
}

function picker(label: string, values: readonly number[], show: (v: number) => string, key: keyof typeof run): HTMLSelectElement {
  const s = el('select');
  s.setAttribute('aria-label', label);
  s.append(...values.map((v) => Object.assign(el('option', undefined, show(v)), { value: String(v) })));
  s.value = String(run[key]);
  s.addEventListener('change', () => Object.assign(run, { [key]: Number(s.value) }));
  return s;
}

const refreshAll = (): void => {
  for (const s of sections) s.refresh();
  syncUrl();
};
const resetYou = button('reset', () => {
  Object.assign(you, defaultYou(), { tune });
  Object.assign(tune, DEFAULT_TUNING);
  refreshAll();
});
const sections = [
  mountSection('place', sceneMain, refreshAll, { label: 'crowd', controls: sceneMore }),
  mountSection('you', youMain, refreshAll, { label: 'body, senses, tuning', controls: youMore, extra: [resetYou] }),
  mountSection('', [], refreshAll, { label: 'display', controls: view }),
];

const pauseBtn = button('pause', togglePause);
const transport = el('div', 'transport');
transport.append(
  pauseBtn,
  button('restart', rebuild),
  button('new crowd', () => {
    params.seed++;
    rebuild();
  }),
  picker('simulation speed', [0.25, 0.5, 1, 2, 4, 8], (v) => `${v}×`, 'speed'),
);

const RUN_LABEL = 'compare strategies';
const runBtn = button(RUN_LABEL, startBench, 'primary');
const benchRow = el('div', 'transport');
benchRow.append(picker('seeds', [8, 16, 32, 64], (v) => `${v} crowds`, 'seeds'), picker('trips per seed', [1, 2, 4], (v) => `${v} trip${v > 1 ? 's' : ''} each`, 'trips'));
const compare = el('section');
compare.append(runBtn, benchRow);

const footer = el('footer');
footer.append(Object.assign(el('a', undefined, 'source'), { href: 'https://github.com/sweeneyngo/scramble' }));
panel.append(el('h1', undefined, 'scramble'), transport, sections[0].root, sections[1].root, compare, sections[2].root, footer);
refreshAll();

function togglePause(): void {
  run.paused = !run.paused;
  pauseBtn.textContent = run.paused ? 'play' : 'pause';
}

function startBench(): void {
  if (bench) {
    bench.cancel();
    return;
  }
  const snapshot = cloneParams(params);
  const { seeds, trips } = run;
  const jobs: Job[] = AUTO_POLICIES.flatMap((policy) => Array.from({ length: seeds }, (_, s) => ({ params: snapshot, policy, seed: 1000 + s, trips })));
  runBtn.textContent = `cancel · 0/${jobs.length}`;
  bench = runPool(jobs, (done, total) => {
    runBtn.textContent = `cancel · ${done}/${total}`;
  });
  bench.done
    .then((results) => {
      showResults(snapshot, seeds, trips, results);
    })
    .catch(() => undefined)
    .finally(() => {
      bench = null;
      runBtn.textContent = RUN_LABEL;
    });
}

type Row = { policy: AutoPolicyId; est: Estimate[] };
const BUMPS = METRICS.findIndex((m) => m.key === 'bumps');

function verdict(contenders: readonly Row[], baseline: Row | undefined): HTMLElement {
  const p = el('p', 'verdict');
  const top = contenders[0];
  if (!Number.isFinite(top.est[BUMPS].mean)) return p;
  const e = top.est[BUMPS];
  const f = (r: Row): string => r.est[BUMPS].mean.toFixed(2);
  if (baseline && baseline.est[BUMPS].hi < e.lo) {
    p.append(el('b', undefined, `Walking straight bumps least: ${f(baseline)} per trip.`), ` Best avoider: ${POLICY_LABEL[top.policy]}, ${f(top)}.`);
    return p;
  }
  const tied = contenders.slice(1).filter((r) => r.est[BUMPS].lo <= e.hi).map((r) => POLICY_LABEL[r.policy]);
  p.append(el('b', undefined, `Fewest bumps: ${POLICY_LABEL[top.policy]}, ${f(top)} per trip.`), tied.length > 0 ? ` Within noise: ${tied.join(', ')}.` : ' Clearly ahead.');
  return p;
}

function cell(e: Estimate, digits: number, best: boolean): HTMLElement {
  const td = el('td');
  td.append(
    el('span', best ? 'best' : undefined, Number.isFinite(e.mean) ? e.mean.toFixed(digits) : '–'),
    el('small', undefined, Number.isFinite(e.lo) ? `${e.lo.toFixed(digits)} to ${e.hi.toFixed(digits)}` : ''),
  );
  return td;
}

function showResults(p: Params, seeds: number, trips: number, results: readonly JobResult[]): void {
  const rows: Row[] = AUTO_POLICIES.map((policy) => ({ policy, est: METRICS.map((m) => bootstrap(perSeed(results.filter((r) => r.policy === policy).map((r) => r.trips), m))) }));
  const baseline = rows.find((r) => r.policy === 'straight');
  const contenders = rows.filter((r) => r.policy !== 'straight').toSorted((a, b) => a.est[BUMPS].mean - b.est[BUMPS].mean);
  const best = METRICS.map((m, k) => {
    const means = contenders.map((r) => r.est[k].mean);
    const top = m.better === 'low' ? Math.min(...means) : Math.max(...means);
    return means.filter((v) => v === top).length === 1 ? top : NaN;
  });
  const table = el('table');
  const head = el('tr');
  head.append(el('th', undefined, 'strategy'));
  for (const m of METRICS) {
    const th = Object.assign(el('th'), { title: m.hint });
    th.append(el('span', undefined, m.label), el('small', undefined, m.unit));
    head.append(th);
  }
  table.append(head);
  for (const { policy, est } of baseline ? [...contenders, baseline] : contenders) {
    const isBase = policy === 'straight';
    const tr = el('tr', isBase ? 'baseline' : undefined);
    tr.append(el('th', undefined, POLICY_LABEL[policy]), ...METRICS.map((m, k) => cell(est[k], m.digits, !isBase && est[k].mean === best[k])));
    table.append(tr);
  }
  const note = `${SCENARIOS[p.scenario].label}, ${p.people} people, ${seeds} crowds × ${trips} trip${trips > 1 ? 's' : ''}. Small text: 95% interval.`;
  dialogBody.replaceChildren(verdict(contenders, baseline), el('p', 'note', note), table);
  dialog.showModal();
}

const keys = new Set<string>();
const held = (...codes: string[]): number => (codes.some((c) => keys.has(c)) ? 1 : 0);

function updateManual(): void {
  world.manualX = held('ArrowRight', 'KeyD') - held('ArrowLeft', 'KeyA');
  world.manualY = held('ArrowUp', 'KeyW') - held('ArrowDown', 'KeyS');
  world.manualSlow = held('ShiftLeft', 'ShiftRight') === 1;
}

const STEER = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'ShiftLeft', 'ShiftRight']);
const SHORTCUT: Partial<Record<string, () => void>> = {
  Space: togglePause,
  KeyR: rebuild,
  KeyN: () => {
    params.seed++;
    rebuild();
  },
};
const typing = (e: KeyboardEvent): boolean => (e.target instanceof HTMLInputElement && e.target.type !== 'checkbox') || e.target instanceof HTMLSelectElement;

window.addEventListener('keydown', (e) => {
  if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
  const shortcut = SHORTCUT[e.code];
  if (STEER.has(e.code) && you.policy === 'manual') {
    keys.add(e.code);
    updateManual();
  } else if (shortcut) shortcut();
  else return;
  e.preventDefault();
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

function frame(now: number): void {
  const real = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!run.paused) {
    acc += real * run.speed;
    const t0 = performance.now();
    while (acc >= DT) {
      stepWorld(world);
      acc -= DT;
      if (performance.now() - t0 > BUDGET_MS) acc = 0;
    }
  }
  const r = panel.getBoundingClientRect();
  const wide = r.left > window.innerWidth * 0.4;
  const bottom = wide ? 0 : window.innerHeight - r.top;
  renderer.layout(world, wide ? window.innerWidth - r.left : 0, bottom + legend.offsetHeight);
  renderer.draw(world, run.paused ? 1 : acc / DT, overlays);
  legend.style.bottom = `${bottom + 12}px`;
  legendStanding.hidden = !(params.scenario === 'plaza' && params.standing > 0);
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
