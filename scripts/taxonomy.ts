import { isMainThread } from 'node:worker_threads';
import type { Job } from '../src/bench/run';
import { KIND_DISTRACTED, KIND_STANDING } from '../src/sim/constants';
import { SCENARIO_IDS, defaultParams, isAutoPolicyId, type AutoPolicyId } from '../src/sim/params';
import { SCENARIOS } from '../src/sim/scenarios';
import type { BumpEvent } from '../src/sim/trip';
import { runThreaded } from './threads';

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function initiator(e: BumpEvent): string {
  const you = Math.max(0, e.youClosing);
  const them = Math.max(0, e.themClosing);
  const total = you + them;
  if (total < 0.05) return 'squeezed';
  const share = you / total;
  return share > 0.65 ? 'you-led' : share < 0.35 ? 'they-led' : 'mutual';
}

function side(e: BumpEvent): string {
  return e.bearing < 60 ? 'front' : e.bearing < 120 ? 'side' : 'rear';
}

function kind(e: BumpEvent): string {
  return e.otherKind === KIND_DISTRACTED ? 'phone' : e.otherKind === KIND_STANDING ? 'standing' : 'attentive';
}

function motion(e: BumpEvent): string {
  return e.youSpeed < 0.2 ? 'you-still' : 'you-moving';
}

async function main(): Promise<void> {
  const seeds = Number(arg('seeds') ?? 32);
  const seed0 = Number(arg('seed0') ?? 1);
  const policies = (arg('policies') ?? 'ttc,orca,vision').split(',').filter(isAutoPolicyId);
  const scenes = (arg('scenes') ?? SCENARIO_IDS.join(',')).split(',').filter((s) => SCENARIO_IDS.some((id) => id === s));
  const jobs: Job[] = [];
  for (const scene of SCENARIO_IDS.filter((s) => scenes.includes(s))) {
    const params = defaultParams();
    params.scenario = scene;
    params.people = SCENARIOS[scene].people;
    for (const policy of policies) for (let s = 0; s < seeds; s++) jobs.push({ params, policy, seed: seed0 + s, trips: 2, log: true });
  }
  const results = await runThreaded(jobs);

  const byPolicy = new Map<AutoPolicyId, { events: BumpEvent[]; trips: number; scene: string }[]>();
  results.forEach((r, k) => {
    const list = byPolicy.get(r.policy) ?? [];
    list.push({ events: r.events, trips: r.trips.length, scene: jobs[k]!.params.scenario });
    byPolicy.set(r.policy, list);
  });

  const dims: [string, (e: BumpEvent) => string][] = [
    ['who closed', initiator],
    ['where', side],
    ['other', kind],
    ['you', motion],
  ];
  for (const [policy, runs] of byPolicy) {
    const events = runs.flatMap((r) => r.events);
    const trips = runs.reduce((a, r) => a + r.trips, 0);
    console.log(`\n## ${policy}: ${events.length} bumps over ${trips} trips (${(events.length / trips).toFixed(2)}/trip)`);
    for (const scene of scenes) {
      const sr = runs.filter((r) => r.scene === scene);
      const n = sr.reduce((a, r) => a + r.events.length, 0);
      const t = sr.reduce((a, r) => a + r.trips, 0);
      process.stdout.write(`  ${scene} ${(n / t).toFixed(2)}`);
    }
    console.log();
    for (const [label, f] of dims) {
      const counts = new Map<string, number>();
      for (const e of events) counts.set(f(e), (counts.get(f(e)) ?? 0) + 1);
      const parts = [...counts].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${((100 * v) / events.length).toFixed(0)}%`);
      console.log(`  ${label.padEnd(11)} ${parts.join(' · ')}`);
    }
    const combo = new Map<string, number>();
    for (const e of events) {
      const key = `${initiator(e)} / ${side(e)} / ${kind(e)} / ${motion(e)}`;
      combo.set(key, (combo.get(key) ?? 0) + 1);
    }
    console.log('  top classes:');
    for (const [k, v] of [...combo].sort((a, b) => b[1] - a[1]).slice(0, 8)) console.log(`    ${((100 * v) / events.length).toFixed(0).padStart(3)}%  ${k}`);
  }
}

if (isMainThread) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
