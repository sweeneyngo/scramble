import { afterEach, describe, expect, it, vi } from 'vitest';
import { runPool } from '../src/bench/pool';
import type { Job } from '../src/bench/run';
import { defaultParams } from '../src/sim/params';

class StandInWorker {
  static made: StandInWorker[] = [];
  static crashOn = -1;
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = false;
  constructor() {
    StandInWorker.made.push(this);
  }
  postMessage(data: { key: number; job: Job }): void {
    setTimeout(() => {
      if (this.terminated) return;
      if (data.key === StandInWorker.crashOn) {
        this.onerror?.(Object.assign(new Event('error'), { message: 'boom' }) as ErrorEvent);
        return;
      }
      this.onmessage?.({ data: { key: data.key, result: { policy: data.job.policy, seed: data.job.seed, trips: [] } } } as MessageEvent);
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
    const results = await runPool(jobs, () => {}).done;
    expect(results.map((r) => r.seed)).toEqual(jobs.map((j) => j.seed));
    expect(StandInWorker.made.length).toBe(4);
    expect(StandInWorker.made.every((w) => w.terminated)).toBe(true);
  });

  it('stops every worker when one crashes', async () => {
    vi.stubGlobal('Worker', StandInWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 5 });
    StandInWorker.crashOn = 2;
    await expect(runPool(jobs, () => {}).done).rejects.toThrow('boom');
    expect(StandInWorker.made.every((w) => w.terminated)).toBe(true);
  });

  it('settles and stops every worker when cancelled', async () => {
    vi.stubGlobal('Worker', StandInWorker);
    vi.stubGlobal('navigator', { hardwareConcurrency: 5 });
    const run = runPool(jobs, () => {});
    run.cancel();
    await expect(run.done).rejects.toThrow('cancelled');
    expect(StandInWorker.made.every((w) => w.terminated)).toBe(true);
  });
});
