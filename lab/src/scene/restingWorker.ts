/**
 * A worker that is there while it has something to do. The libraries hire several each and keep them, and every one holds
 * on to a hundred megabytes after its last job. For workers that answer each message once and remember nothing between.
 */

/** Milliseconds without a job after which a worker goes. What it still writes to the browser's store is done by then. */
const IDLE = 3000;

export function restingWorker(hire: () => Worker, idle = IDLE): Worker {
  const events = new EventTarget();
  let worker: Worker | null = null;
  let open = 0;
  let rest: ReturnType<typeof setTimeout> | undefined;
  let ended = false;

  const dismiss = (): void => {
    clearTimeout(rest);
    worker?.terminate();
    worker = null;
    open = 0;
  };
  const awake = (): Worker => {
    if (worker) return worker;
    const hired = hire();
    hired.onmessage = ({ data }: MessageEvent) => {
      open -= 1;
      if (open === 0) rest = setTimeout(dismiss, idle);
      const event = new MessageEvent('message', { data });
      shell.onmessage?.(event);
      events.dispatchEvent(event);
    };
    hired.onerror = (event: ErrorEvent) => {
      event.preventDefault();
      // Whoever ordered decides whether to go on; a new worker is hired for the next job.
      dismiss();
      const told = Object.assign(new Event('error', { cancelable: true }), { message: event.message }) as ErrorEvent;
      shell.onerror?.(told);
      events.dispatchEvent(told);
    };
    worker = hired;
    return hired;
  };

  const shell = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onerror: null as ((event: ErrorEvent) => void) | null,
    postMessage(message: unknown, transfer: Transferable[] = []): void {
      if (ended) return;
      clearTimeout(rest);
      open += 1;
      awake().postMessage(message, transfer);
    },
    terminate(): void {
      ended = true;
      dismiss();
    },
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
    dispatchEvent: events.dispatchEvent.bind(events)
  };
  return shell as unknown as Worker;
}
