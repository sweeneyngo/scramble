import type { Job, JobResult } from './run';

export interface Run {
  readonly done: Promise<JobResult[]>;
  cancel(): void;
}

export function runPool(jobs: readonly Job[], onProgress: (finished: number, total: number) => void): Run {
  const size = Math.max(1, Math.min(jobs.length, navigator.hardwareConcurrency - 1));
  const { promise, resolve, reject } = Promise.withResolvers<JobResult[]>();
  const results: JobResult[] = [];
  const workers: Worker[] = [];
  let next = 0;
  let finished = 0;
  const stop = (error?: Error): void => {
    for (const wk of workers) wk.terminate();
    if (error) reject(error);
    else resolve(results);
  };
  const feed = (wk: Worker): void => {
    if (next >= jobs.length) return;
    const key = next++;
    wk.postMessage({ key, job: jobs[key] });
  };
  for (let k = 0; k < size; k++) {
    const wk = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    wk.addEventListener('message', (e: MessageEvent<{ key: number; result: JobResult }>) => {
      results[e.data.key] = e.data.result;
      onProgress(++finished, jobs.length);
      if (finished === jobs.length) stop();
      else feed(wk);
    });
    wk.addEventListener('error', (err) => {
      stop(new Error(err.message));
    });
    workers.push(wk);
    feed(wk);
  }
  return {
    done: promise,
    cancel: () => {
      stop(new Error('cancelled'));
    },
  };
}
