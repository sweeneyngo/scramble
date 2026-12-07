import { afterEach, describe, expect, it, vi } from 'vitest';
import { runPool } from '../src/bench/pool';
import type { Job, JobResult } from '../src/bench/run';
import { defaultParams } from '../src/sim/params';

type Heard = { data?: { key: number; result: JobResult }; message?: string };

class StandInWorker {
  static made: StandInWorker[] = [];
  static crashOn = -1;
  private readonly listeners = new Map<string, (e: Heard) => void>();
  terminated = false;
  constructor() {
    StandInWorker.made.push(this);
  }
  addEventListener(type: string, listener: (e: Heard) => void): void {
    this.listeners.set(type, listener);
  }
  postMessage(data: { key: number; job: Job }): void {
    setTimeout(() => {
      if (this.terminated) return;
      if (data.key === StandInWorker.crashOn) this.listeners.get('error')?.({ message: 'boom' });
      else this.listeners.get('message')?.({ data: { key: data.key, result: { policy: data.job.policy, seed: data.job.seed, trips: [], events: [] } } });
    }, 1);
  }
  terminate(): void {
    this.terminated = true;
  }
}

const jobs: Job[] = Array.from({ length: 12 }, (_, k) => ({ params: defaultParams(), policy: 'ttc', seed: k, trips: 1 }));

describe('worker pool', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    StandInWorker.made = [];
    StandInWorker.crashOn = -1;
  });

  it('returns every result in job order and shuts its workers down', async () => {
    vi.stubGlobal('Worker', StandInWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 5 });
    const results = await runPool(jobs, () => undefined).done;
    expect(results.map((r) => r.seed)).toEqual(jobs.map((j) => j.seed));
    expect(StandInWorker.made.length).toBe(4);
    expect(StandInWorker.made.every((w) => w.terminated)).toBe(true);
  });

  it('stops every worker when one crashes', async () => {
    vi.stubGlobal('Worker', StandInWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 5 });
    StandInWorker.crashOn = 2;
    await expect(runPool(jobs, () => undefined).done).rejects.toThrow('boom');
    expect(StandInWorker.made.every((w) => w.terminated)).toBe(true);
  });

  it('settles and stops every worker when cancelled', async () => {
    vi.stubGlobal('Worker', StandInWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 5 });
    const run = runPool(jobs, () => undefined);
    run.cancel();
    await expect(run.done).rejects.toThrow('cancelled');
    expect(StandInWorker.made.every((w) => w.terminated)).toBe(true);
  });
});
