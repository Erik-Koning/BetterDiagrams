/**
 * use-arranger.ts — arranging a diagram without the page standing still.
 *
 * A small diagram is arranged on the spot, as part of the click that asked. A
 * larger one takes from a moment to several seconds, so it goes to a worker:
 * the page keeps answering, says what it is doing, and can call it off. Where a
 * page lets no worker start (a content security policy without `worker-src
 * blob:`), it is done here after all, once what says so has been drawn.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { doArrange, type ArrangeJob, type ArrangeResult } from "./arrange-jobs";

/** Boxes and lines up to which arranging takes less than a tenth of a second or so. */
const ON_THE_SPOT = 40;

/** Whether a job is done at once, before `run` returns. */
export const isQuick = ({ template }: ArrangeJob): boolean =>
  typeof Worker === "undefined" || template.nodes.length + template.edges.length <= ON_THE_SPOT;

/** The worker itself couldn't be had, which says nothing about the job. */
class NoWorker extends Error {}
/** Found once, a page's refusal holds for as long as it is open. */
let refused = false;

/** Once the browser has drawn what is waiting to be; a page in the background draws nothing, and isn't waited for. */
const drawn = () =>
  new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, 150);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      setTimeout(resolve, 0);
    });
  });

function ask<J extends ArrangeJob>(worker: Worker, job: J): Promise<ArrangeResult<J>> {
  return new Promise((resolve, reject) => {
    worker.onerror = (event) => {
      event.preventDefault?.();
      reject(new NoWorker());
    };
    worker.onmessage = ({ data }: MessageEvent<{ result: ArrangeResult<J> } | { error: string }>) =>
      "error" in data ? reject(new Error(data.error)) : resolve(data.result);
    try {
      worker.postMessage(job);
    } catch {
      // Something in it that can't be sent.
      reject(new NoWorker());
    }
  });
}

/**
 * Why a job was called off: somebody `asked` for that, it was `replaced` by the
 * next one, or what it was for is `gone`.
 */
export type CalledOff = "asked" | "replaced" | "gone";

interface Told {
  failed?: (message: string) => void;
  stopped?: (why: CalledOff) => void;
}

export interface Arranger {
  /** What is being arranged in the background, or null. */
  underWay: ArrangeJob | null;
  /**
   * Do a job and hand its result to `then`: at once for a small diagram, later
   * for a larger one. A job asked for while another is under way takes its
   * place. `failed` is told what went wrong; a job called off tells nobody but
   * `stopped`, and why it was.
   */
  run: <J extends ArrangeJob>(job: J, then: (result: ArrangeResult<J>) => void, on?: Told) => void;
  /** Call off what is under way, as somebody asked. */
  stop: () => void;
  /** Call it off because what it was for is gone. */
  drop: () => void;
}

export function useArranger(): Arranger {
  const [underWay, setUnderWay] = useState<ArrangeJob | null>(null);
  const worker = useRef<Worker | null>(null);
  const current = useRef<Pick<Told, "stopped"> | null>(null);

  const end = useCallback((why: CalledOff) => {
    const was = current.current;
    if (!was) return;
    current.current = null;
    // Nothing else reaches a worker in the middle of a job.
    worker.current?.terminate();
    worker.current = null;
    setUnderWay(null);
    was.stopped?.(why);
  }, []);
  const stop = useCallback(() => end("asked"), [end]);
  const drop = useCallback(() => end("gone"), [end]);
  useEffect(
    () => () => {
      drop();
      worker.current?.terminate();
      worker.current = null;
    },
    [drop],
  );

  const run = useCallback<Arranger["run"]>(
    (job, then, on = {}) => {
      end("replaced");
      const failed = (error: unknown) => on.failed?.(error instanceof Error ? error.message : String(error));
      if (isQuick(job)) {
        let result: ArrangeResult<typeof job>;
        try {
          result = doArrange(job);
        } catch (error) {
          return failed(error);
        }
        return then(result);
      }
      const mine = { stopped: on.stopped };
      current.current = mine;
      setUnderWay(job);
      const still = () => current.current === mine;
      const inWorker = async () => {
        if (refused) throw new NoWorker();
        const { default: ArrangeWorker } = await import("./arrange-worker?worker&inline").catch(() => {
          throw new NoWorker();
        });
        if (!still()) return undefined;
        try {
          worker.current ??= new ArrangeWorker();
        } catch {
          refused = true;
          throw new NoWorker();
        }
        return ask(worker.current, job);
      };
      const here = async (error: unknown) => {
        if (!(error instanceof NoWorker)) throw error;
        // The worker there is by now is another job's.
        if (!still()) return undefined;
        worker.current?.terminate();
        worker.current = null;
        await drawn();
        return still() ? doArrange(job) : undefined;
      };
      inWorker()
        .catch(here)
        .then(
          (result) => {
            if (!still()) return;
            current.current = null;
            setUnderWay(null);
            then(result as ArrangeResult<typeof job>);
          },
          (error: unknown) => {
            if (!still()) return;
            current.current = null;
            setUnderWay(null);
            failed(error);
          },
        );
    },
    [end],
  );

  return useMemo(() => ({ underWay, run, stop, drop }), [underWay, run, stop, drop]);
}

/**
 * What a job comes to, for something that only shows it: at once for a small
 * diagram, and `null` while a larger one is worked out in the background. Keep
 * `job` the same object until something in it changes.
 */
export function useArranged<J extends ArrangeJob>(job: J | null): { result: ArrangeResult<J> | null; pending: boolean } {
  const here = useMemo(() => (job && isQuick(job) ? doArrange(job) : null), [job]);
  const { run, drop } = useArranger();
  const [late, setLate] = useState<{ job: J; result: ArrangeResult<J> | null } | null>(null);
  useEffect(() => {
    if (!job || isQuick(job)) return;
    run(job, (result) => setLate({ job, result }), { failed: () => setLate({ job, result: null }) });
    return drop;
  }, [job, run, drop]);
  if (here || !job) return { result: here, pending: false };
  // What was worked out for the diagram a moment ago stays up until it has been for this one.
  return { result: late?.result ?? null, pending: late?.job !== job };
}
