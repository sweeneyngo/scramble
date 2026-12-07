import type { Job, JobResult } from './run';

export interface Run {
  readonly done: Promise<JobResult[]>;
  cancel(): void;
}

export function runPool(jobs: readonly Job[], onProgress: (finished: number, total: number) => void): Run {
  const size = Math.max(1, Math.min(jobs.length, (navigator.hardwareConcurrency || 4) - 1));
  const workers: Worker[] = [];
  const results: JobResult[] = new Array<JobResult>(jobs.length);
  let next = 0;
  let finished = 0;
  let cancelled = false;
  const stopAll = (): void => {
    cancelled = true;
    for (const wk of workers) wk.terminate();
  };
  const done = new Promise<JobResult[]>((resolve, reject) => {
    const feed = (wk: Worker): void => {
      if (cancelled) return;
      if (next >= jobs.length) {
        wk.terminate();
        return;
      }
      const key = next++;
      wk.postMessage({ key, job: jobs[key] });
    };
    for (let k = 0; k < size; k++) {
      const wk = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
      wk.onmessage = (e: MessageEvent<{ key: number; result: JobResult }>) => {
        results[e.data.key] = e.data.result;
        finished++;
        onProgress(finished, jobs.length);
        if (finished === jobs.length) {
          stopAll();
          resolve(results);
        } else feed(wk);
      };
      wk.onerror = (err) => {
        stopAll();
        reject(new Error(err.message));
      };
      workers.push(wk);
      feed(wk);
    }
  });
  return {
    done,
    cancel: stopAll,
  };
}
