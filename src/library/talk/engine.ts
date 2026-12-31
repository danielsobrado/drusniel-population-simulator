import type { TalkModel } from './config';
import type { Reply, ReplyRequest, TalkNews, TalkTask } from './protocol';

export interface TalkEngine {
  /** `onProgress` gets a share from 0 to 1. */
  load(model: Pick<TalkModel, 'id'>, onProgress: (share: number) => void): Promise<void>;
  /** `onText` gets everything said so far. */
  reply(request: ReplyRequest, onText: (text: string) => void): Promise<Reply>;
  dispose(): void;
}

interface Task {
  readonly resolve: (value: unknown) => void;
  readonly reject: (reason: Error) => void;
  readonly onPart: (value: never) => void;
}

/** The language model in a worker of its own, one that runs `talk-worker`. Ending the worker gives all its memory back. */
export function createTalkEngine(worker: Pick<Worker, 'postMessage' | 'terminate' | 'onmessage' | 'onerror'>): TalkEngine {
  let task: Task | null = null;
  const take = (): Task | null => {
    const ended = task;
    task = null;
    return ended;
  };
  worker.onmessage = ({ data }: MessageEvent<TalkNews>) => {
    if (data.kind === 'part') task?.onPart(data.value as never);
    else if (data.kind === 'done') take()?.resolve(data.value);
    else take()?.reject(new Error(data.value));
  };
  worker.onerror = ({ message }: ErrorEvent) => take()?.reject(new Error(message || 'The language model could not start.'));
  const ask = <T>(message: TalkTask, onPart: Task['onPart']): Promise<T> => new Promise<T>((resolve, reject) => {
    task = { resolve: resolve as Task['resolve'], reject, onPart };
    worker.postMessage(message);
  });
  return {
    load: ({ id }, onProgress) => ask({ kind: 'load', value: { id } }, onProgress),
    reply: (value, onText) => ask({ kind: 'reply', value }, onText),
    dispose: () => {
      worker.terminate();
      take()?.reject(new Error('The conversation has ended.'));
    }
  };
}
