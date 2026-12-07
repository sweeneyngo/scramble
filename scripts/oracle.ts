import { isMainThread } from 'node:worker_threads';
import type { Job, JobResult } from '../src/bench/run';
import { DT } from '../src/sim/constants';
import { SCENARIO_IDS, cloneParams, defaultParams, type Params } from '../src/sim/params';
import { SCENARIOS } from '../src/sim/scenarios';
import type { BumpEvent } from '../src/sim/trip';
import { World, stepWorld } from '../src/sim/world';
import { runTagged, runThreaded, serve } from './threads';

interface OracleJob {
  params: Params;
  seed: number;
  trips: number;
  horizon: number;
  every: number;
  radius: number;
}

const HEADINGS = [-90, -60, -35, -15, 0, 15, 35, 60, 90].map((d) => (d * Math.PI) / 180);
const CANDIDATES: { angle: number; slow: boolean; stop: boolean }[] = [
  ...HEADINGS.flatMap((angle) => [
    { angle, slow: false, stop: false },
    { angle, slow: true, stop: false },
  ]),
  { angle: 0, slow: false, stop: true },
];

function plan(w: World, job: OracleJob, probe: Params): void {
  const tr = w.trip;
  const gx = tr.active ? tr.tx : w.gx[0];
  const gy = tr.active ? tr.ty : w.gy[0];
  const goalAngle = Math.atan2(gy - w.y[0], gx - w.x[0]);
  const steps = Math.round(job.horizon / DT);
  let best = Infinity;
  let pick = CANDIDATES[CANDIDATES.length - 1]!;
  for (const cand of CANDIDATES) {
    const c = w.cloneNear(job.radius, probe);
    const a = goalAngle + cand.angle;
    c.manualX = cand.stop ? 0 : Math.cos(a);
    c.manualY = cand.stop ? 0 : Math.sin(a);
    c.manualSlow = cand.slow;
    c.trip.active = true;
    c.trip.tx = gx;
    c.trip.ty = gy;
    c.trip.time = -1e9;
    let contact = 0;
    let worst = 0;
    for (let k = 0; k < steps; k++) {
      stepWorld(c);
      if (c.trip.clearance < 0) contact += DT;
      worst = Math.max(worst, Math.max(0, 0.15 - c.trip.clearance));
    }
    const left = Math.hypot(gx - c.x[0], gy - c.y[0]);
    const score = 100 * c.trip.bumps + 20 * contact + 5 * worst + left;
    if (score < best - 1e-9) {
      best = score;
      pick = cand;
    }
  }
  const a = goalAngle + pick.angle;
  w.manualX = pick.stop ? 0 : Math.cos(a);
  w.manualY = pick.stop ? 0 : Math.sin(a);
  w.manualSlow = pick.slow;
}

function runOracle(job: OracleJob): JobResult {
  const p = cloneParams(job.params);
  p.you.policy = 'manual';
  p.seed = job.seed;
  const probe = cloneParams(p);
  probe.distracted = p.distracted;
  const w = new World(p);
  const warm = Math.round(SCENARIOS[p.scenario].warmup / DT);
  w.manualX = 0;
  w.manualY = 0;
  for (let k = 0; k < warm; k++) stepWorld(w);
  w.trip.active = false;
  w.trip.results.length = 0;
  const events: BumpEvent[] = [];
  w.trip.log = events;
  const limit = Math.round((job.trips * 150) / DT);
  const every = Math.max(1, Math.round(job.every / DT));
  for (let k = 0; k < limit && w.trip.results.length < job.trips; k++) {
    if (k % every === 0) {
      if (w.trip.active) plan(w, job, probe);
      else {
        w.manualX = 0;
        w.manualY = 0;
      }
    }
    stepWorld(w);
  }
  return { policy: 'ttc', seed: job.seed, trips: w.trip.results.slice(0, job.trips), events };
}

serve('oracle', runOracle);

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
}

async function main(): Promise<void> {
  const seeds = Number(arg('seeds') ?? 16);
  const seed0 = Number(arg('seed0') ?? 1);
  const trips = Number(arg('trips') ?? 2);
  const horizon = Number(arg('horizon') ?? 2);
  const scenes = (arg('scenes') ?? SCENARIO_IDS.join(',')).split(',');
  const oracleJobs: OracleJob[] = [];
  const baseJobs: Job[] = [];
  for (const scene of SCENARIO_IDS.filter((s) => scenes.includes(s))) {
    const params = defaultParams();
    params.scenario = scene;
    params.people = SCENARIOS[scene].people;
    for (let s = 0; s < seeds; s++) {
      oracleJobs.push({ params, seed: seed0 + s, trips, horizon, every: 0.25, radius: 12 });
      for (const policy of ['ttc', 'orca', 'vision'] as const) baseJobs.push({ params, policy, seed: seed0 + s, trips });
    }
  }
  const base = await runThreaded(baseJobs);
  const oracle = await runTagged<OracleJob, JobResult>('oracle', oracleJobs);
  const rate = (rs: JobResult[]): string => {
    const t = rs.reduce((a, r) => a + r.trips.length, 0);
    const b = rs.reduce((a, r) => a + r.trips.reduce((x, tt) => x + tt.collisions, 0), 0);
    const stuck = rs.reduce((a, r) => a + r.trips.filter((tt) => tt.timeout).length, 0);
    const delay = rs.reduce((a, r) => a + r.trips.reduce((x, tt) => x + tt.time / tt.ideal - 1, 0), 0);
    return `${(b / t).toFixed(2)} bumps/trip (${t} trips, stuck ${stuck}, delay ${((100 * delay) / t).toFixed(0)}%)`;
  };
  for (const scene of SCENARIO_IDS.filter((s) => scenes.includes(s))) {
    const pick = <T extends { params: Params }>(jobs: readonly T[], rs: JobResult[]) => rs.filter((_, k) => jobs[k]!.params.scenario === scene);
    console.log(`\n${scene}`);
    for (const policy of ['ttc', 'orca', 'vision'] as const) console.log(`  ${policy.padEnd(7)} ${rate(pick(baseJobs, base).filter((r) => r.policy === policy))}`);
    console.log(`  oracle  ${rate(pick(oracleJobs, oracle))}`);
  }
  console.log(`\npooled`);
  for (const policy of ['ttc', 'orca', 'vision'] as const) console.log(`  ${policy.padEnd(7)} ${rate(base.filter((r) => r.policy === policy))}`);
  console.log(`  oracle  ${rate(oracle)}`);
  const ev = oracle.flatMap((r) => r.events);
  const theyLed = ev.filter((e) => Math.max(0, e.themClosing) > 0.65 * (Math.max(0, e.themClosing) + Math.max(0, e.youClosing))).length;
  console.log(`  oracle bumps they-led: ${theyLed}/${ev.length}`);
}

if (isMainThread && process.argv[1]?.includes('oracle')) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
