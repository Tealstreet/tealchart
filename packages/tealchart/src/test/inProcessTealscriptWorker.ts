import type { Bar } from '../types';

import { createResultMessage, executeScript, parse } from '@tealstreet/tealscript';

interface InitMessage {
  type: 'init';
  scriptId: string;
  script: string;
  bars: Bar[];
  inputs?: Record<string, unknown>;
  metadata?: Parameters<typeof createResultMessage>[1]['metadata'];
}

/**
 * A TealScript worker that runs in the test process: the real compiler and runtime, answering
 * later through `setTimeout`, as a real worker's messages do. A host that runs scripts on the
 * page's own thread can answer sooner: pass `queueMicrotask`. It handles `init`, which is what
 * the manager sends for new bars and new inputs alike.
 */
export function createInProcessTealscriptWorker(
  answer: (deliver: () => void) => unknown = (deliver) => setTimeout(deliver, 0),
): Worker {
  let disposed = false;
  const worker = {
    onmessage: null as ((event: MessageEvent) => void) | null,
    onerror: null,
    postMessage(message: InitMessage | { type: string }) {
      if (message.type !== 'init') return;
      const { scriptId, script, bars, inputs, metadata } = message as InitMessage;
      const result = executeScript(parse(script), bars, new Map(Object.entries(inputs ?? {})));
      post(createResultMessage(scriptId, { ...result, alerts: result.alerts ?? [], metadata }));
    },
    terminate() {
      disposed = true;
    },
  };
  const post = (data: unknown) =>
    answer(() => {
      if (!disposed) worker.onmessage?.({ data } as MessageEvent);
    });
  post({ type: 'ready' });
  return worker as unknown as Worker;
}
