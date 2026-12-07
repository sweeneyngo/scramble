import { runJob, type Job } from './run';

self.onmessage = (e: MessageEvent<{ key: number; job: Job }>) => {
  const { key, job } = e.data;
  self.postMessage({ key, result: runJob(job) });
};
