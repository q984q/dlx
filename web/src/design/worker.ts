/** Runs the lighting recommendation off the main thread. */
import { design, type DesignOption, type DesignRequest } from './design';

export type WorkerMessage =
  | { type: 'progress'; done: number; total: number; label: string }
  | { type: 'result'; options: DesignOption[] }
  | { type: 'error'; message: string };

const post = (message: WorkerMessage) => (self as unknown as Worker).postMessage(message);

self.onmessage = (e: MessageEvent<DesignRequest>) => {
  try {
    const options = design(e.data, (done, total, label) => post({ type: 'progress', done, total, label }));
    post({ type: 'result', options });
  } catch (error) {
    post({ type: 'error', message: (error as Error).message });
  }
};
