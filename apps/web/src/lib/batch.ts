/**
 * Runs `fn` at most once per `ms`, after the burst that asked for it. (A timer, not an animation
 * frame: frames stop in a hidden tab, and the board must keep up there too.)
 */
export function batched(fn: () => void, ms: number) {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    timer ??= setTimeout(() => {
      timer = null;
      fn();
    }, ms);
  };
  run.cancel = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };
  return run;
}

/** One screen frame: as often as anyone can see. */
export const FRAME_MS = 16;
