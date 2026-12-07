import { AUTO_POLICIES, SCENARIO_IDS, defaultParams, isAutoPolicyId, type AutoPolicyId, type ScenarioId } from '../src/sim/params';
import { SCENARIOS } from '../src/sim/scenarios';
import { World, stepWorld } from '../src/sim/world';

const args = process.argv.slice(2);
const only = args.find((a) => a.startsWith('--crowd='))?.slice(8);
const crowds: readonly AutoPolicyId[] = only !== undefined && isAutoPolicyId(only) ? [only] : AUTO_POLICIES.filter((p) => p !== 'straight');
const scale = Number(args.find((a) => a.startsWith('--scale='))?.slice(8) ?? '1');

function time(scenario: ScenarioId, crowd: AutoPolicyId, people: number): number {
  const p = defaultParams();
  p.scenario = scenario;
  p.people = people;
  p.crowdPolicy = crowd;
  const w = new World(p);
  for (let k = 0; k < 200; k++) stepWorld(w);
  const steps = 800;
  const t0 = performance.now();
  for (let k = 0; k < steps; k++) stepWorld(w);
  return (performance.now() - t0) / steps;
}

console.log(`ms per step (crowd × scenario, people × ${scale})`);
console.log(['crowd'.padEnd(9), ...SCENARIO_IDS.map((s) => `${s}(${Math.round(SCENARIOS[s].people * scale)})`.padStart(16))].join(''));
for (const crowd of crowds) {
  const row = SCENARIO_IDS.map((s) => time(s, crowd, Math.round(SCENARIOS[s].people * scale)).toFixed(3).padStart(16));
  console.log([crowd.padEnd(9), ...row].join(''));
}
