import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { isMainThread } from 'node:worker_threads';
import type { Job } from '../src/bench/run';
import { runThreaded } from './threads';
import { METRICS, bootstrap, perSeed } from '../src/bench/stats';
import { AUTO_POLICIES, defaultParams, isAutoPolicyId, isScenarioId } from '../src/sim/params';
import { SCENARIOS } from '../src/sim/scenarios';

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
}

function parseJobs(): Job[] {
  const scenario = arg('scenario') ?? 'scramble';
  if (!isScenarioId(scenario)) throw new Error(`unknown scenario ${scenario}`);
  const params = defaultParams();
  params.scenario = scenario;
  params.people = Number(arg('people') ?? SCENARIOS[scenario].people);
  const crowd = arg('crowd') ?? params.crowdPolicy;
  if (!isAutoPolicyId(crowd)) throw new Error(`unknown crowd policy ${crowd}`);
  params.crowdPolicy = crowd;
  params.distracted = Number(arg('distracted') ?? params.distracted);
  params.waves = (arg('waves') ?? 'on') === 'on';
  params.you.delay = Number(arg('delay') ?? params.you.delay);
  params.you.extrapolate = arg('extrapolate') === 'on';
  params.you.fov = Number(arg('fov') ?? params.you.fov);
  const seeds = Number(arg('seeds') ?? 16);
  const seed0 = Number(arg('seed0') ?? 1);
  const trips = Number(arg('trips') ?? 2);
  const policies = arg('policies')?.split(',') ?? [...AUTO_POLICIES];
  const unknown = policies.filter((p) => !isAutoPolicyId(p));
  if (unknown.length) throw new Error(`unknown policies ${unknown.join(',')}`);
  const jobs: Job[] = [];
  for (const policy of policies.filter(isAutoPolicyId)) for (let s = 0; s < seeds; s++) jobs.push({ params, policy, seed: seed0 + s, trips });
  return jobs;
}

async function main(): Promise<void> {
  const jobs = parseJobs();
  const results = await runThreaded(jobs, Number(arg('threads') ?? Math.max(1, availableParallelism() - 1)));

  const first = jobs[0]!;
  const p = first.params;
  console.log(`scenario=${p.scenario} people=${p.people} crowd=${p.crowdPolicy} distracted=${p.distracted} waves=${p.waves} delay=${p.you.delay} extrapolate=${p.you.extrapolate} fov=${p.you.fov} seeds=${arg('seed0') ?? 1}..+${arg('seeds') ?? 16} trips/seed=${first.trips}`);
  console.log(`| policy | ${METRICS.map((m) => `${m.label} (${m.unit})`).join(' | ')} |`);
  console.log(`|---|${METRICS.map(() => '---').join('|')}|`);
  const policies = [...new Set(jobs.map((j) => j.policy))];
  const table: Record<string, Record<string, ReturnType<typeof bootstrap>>> = {};
  for (const policy of policies) {
    const seeds = results.filter((r) => r.policy === policy).map((r) => r.trips);
    const row: Record<string, ReturnType<typeof bootstrap>> = {};
    for (const m of METRICS) row[m.key] = bootstrap(perSeed(seeds, m));
    table[policy] = row;
    const cells = METRICS.map((m) => {
      const e = row[m.key]!;
      return `${e.mean.toFixed(m.digits)} [${e.lo.toFixed(m.digits)}, ${e.hi.toFixed(m.digits)}]`;
    });
    console.log(`| ${policy} | ${cells.join(' | ')} |`);
  }
  const out = arg('json');
  if (out) writeFileSync(out, JSON.stringify({ args: process.argv.slice(2), table, results }, null, 1));
}

if (isMainThread) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
