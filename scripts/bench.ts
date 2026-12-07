import { availableParallelism } from 'node:os';
import { writeFileSync } from 'node:fs';
import { isMainThread } from 'node:worker_threads';
import type { Job } from '../src/bench/run';
import { runThreaded } from './threads';
import { METRICS, bootstrap, perSeed } from '../src/bench/stats';
import { AUTO_POLICIES, isAutoPolicyId, type Params } from '../src/sim/params';
import { decodeParams } from '../src/ui/url';

function arg(name: string): string | undefined {
  return process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
}

const FLAG_KEY = { scenario: 'scenario', people: 'people', crowd: 'crowdPolicy', distracted: 'distracted', waves: 'waves', delay: 'you.delay', extrapolate: 'you.extrapolate', fov: 'you.fov' } as const;
const ON_OFF: Partial<Record<string, string>> = { on: 'true', off: 'false' };

function paramsFromFlags(): Params {
  const query = new URLSearchParams();
  for (const [flag, key] of Object.entries(FLAG_KEY)) {
    const v = arg(flag);
    if (v !== undefined) query.set(key, ON_OFF[v] ?? v);
  }
  const params = decodeParams(query.toString());
  for (const [flag, got] of [['scenario', params.scenario], ['crowd', params.crowdPolicy]] as const) {
    const asked = arg(flag);
    if (asked !== undefined && asked !== got) throw new Error(`unknown ${flag} ${asked}`);
  }
  return params;
}

function parseJobs(): Job[] {
  const params = paramsFromFlags();
  const policies = arg('policies')?.split(',') ?? [...AUTO_POLICIES];
  const unknown = policies.filter((p) => !isAutoPolicyId(p));
  if (unknown.length > 0) throw new Error(`unknown policies ${unknown.join(',')}`);
  const [seeds, seed0, trips] = [Number(arg('seeds') ?? 16), Number(arg('seed0') ?? 1), Number(arg('trips') ?? 2)];
  return policies.filter(isAutoPolicyId).flatMap((policy) => Array.from({ length: seeds }, (_, s) => ({ params, policy, seed: seed0 + s, trips })));
}

async function main(): Promise<void> {
  const jobs = parseJobs();
  const results = await runThreaded(jobs, Number(arg('threads') ?? Math.max(1, availableParallelism() - 1)));

  const first = jobs[0];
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
      const e = row[m.key];
      return `${e.mean.toFixed(m.digits)} [${e.lo.toFixed(m.digits)}, ${e.hi.toFixed(m.digits)}]`;
    });
    console.log(`| ${policy} | ${cells.join(' | ')} |`);
  }
  const out = arg('json');
  if (out !== undefined) writeFileSync(out, JSON.stringify({ args: process.argv.slice(2), table, results }, null, 1));
}

if (isMainThread) {
  main().catch((e: unknown) => {
    console.error(e);
    process.exit(1);
  });
}
