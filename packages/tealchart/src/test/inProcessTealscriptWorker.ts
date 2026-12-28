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
 * later through `setTimeout`, as a real worker's messages do. It handles `init`, which is what
 * the manager sends for new bars and new inputs alike.
 */
export function createInProcessTealscriptWorker(): Worker {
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
    setTimeout(() => {
      if (!disposed) worker.onmessage?.({ data } as MessageEvent);
    }, 0);
  post({ type: 'ready' });
  return worker as unknown as Worker;
}
