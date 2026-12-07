import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { runJob, type Job, type JobResult } from '../src/bench/run';

const defaultThreads = Math.max(1, availableParallelism() - 1);

export async function runTagged<J, R>(tag: string, jobs: readonly J[], threads = defaultThreads): Promise<R[]> {
  const results: R[] = new Array<R>(jobs.length);
  const t0 = performance.now();
  let next = 0;
  let finished = 0;
  await Promise.all(
    Array.from({ length: Math.min(threads, jobs.length) }, async () => {
      const wk = new Worker(new URL(import.meta.url), { workerData: tag });
      while (next < jobs.length) {
        const key = next++;
        results[key] = await new Promise<R>((resolve, reject) => {
          const onError = (e: Error): void => {
            wk.off('message', onMessage);
            reject(e);
          };
          const onMessage = (r: R): void => {
            wk.off('error', onError);
            resolve(r);
          };
          wk.once('message', onMessage);
          wk.once('error', onError);
          wk.postMessage(jobs[key]);
        });
        finished++;
        process.stderr.write(`\r${finished}/${jobs.length}`);
      }
      await wk.terminate();
    }),
  );
  process.stderr.write(`\r${jobs.length} jobs in ${((performance.now() - t0) / 1000).toFixed(1)}s\n`);
  return results;
}

export function serve<J, R>(tag: string, handler: (job: J) => R): void {
  if (isMainThread || workerData !== tag || !parentPort) return;
  const port = parentPort;
  port.on('message', (job: J) => port.postMessage(handler(job)));
}

export function runThreaded(jobs: readonly Job[], threads = defaultThreads): Promise<JobResult[]> {
  return runTagged<Job, JobResult>('job', jobs, threads);
}

serve('job', runJob);
