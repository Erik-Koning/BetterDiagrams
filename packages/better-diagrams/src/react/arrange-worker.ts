/** arrange-worker.ts — `arrange-jobs.ts` off the page's own thread: a job in, its result or what went wrong out. */
import { doArrange, type ArrangeJob } from "./arrange-jobs";

self.onmessage = ({ data }: MessageEvent<ArrangeJob>) => {
  try {
    self.postMessage({ result: doArrange(data) });
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : String(error) });
  }
};
