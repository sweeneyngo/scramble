import { DT } from '../sim/constants';
import { cloneParams, type AutoPolicyId, type Params } from '../sim/params';
import { SCENARIOS } from '../sim/scenarios';
import type { BumpEvent, TripResult } from '../sim/trip';
import { World, stepWorld } from '../sim/world';

export interface Job {
  params: Params;
  policy: AutoPolicyId;
  seed: number;
  trips: number;
  log?: boolean;
}

export interface JobResult {
  policy: AutoPolicyId;
  seed: number;
  trips: TripResult[];
  events: BumpEvent[];
}

const TRIP_BUDGET = 150;

export function runJob(job: Job): JobResult {
  const p = cloneParams(job.params);
  p.you.policy = job.policy;
  p.seed = job.seed;
  const w = new World(p);
  const warmSteps = Math.round(SCENARIOS[p.scenario].warmup / DT);
  for (let k = 0; k < warmSteps; k++) stepWorld(w);
  w.trip.active = false;
  w.trip.results.length = 0;
  const events: BumpEvent[] = [];
  if (job.log === true) w.trip.log = events;
  const limit = Math.round((job.trips * TRIP_BUDGET) / DT);
  for (let k = 0; k < limit && w.trip.results.length < job.trips; k++) stepWorld(w);
  return { policy: job.policy, seed: job.seed, trips: w.trip.results.slice(0, job.trips), events };
}
