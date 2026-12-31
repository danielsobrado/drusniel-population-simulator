/** What goes between `createTalkEngine` and the worker of the model. */
import type { TalkMessage } from './prompt';

export interface ReplyRequest {
  readonly messages: readonly TalkMessage[];
  readonly maxTokens: number;
  readonly temperature: number;
}

export interface Reply {
  readonly text: string;
  /** Ended by the limit, not by the model. */
  readonly cutOff: boolean;
}

export type TalkTask = { readonly kind: 'load'; readonly value: { readonly id: string } } | { readonly kind: 'reply'; readonly value: ReplyRequest };

/** `part`: the share that is loaded, or everything said so far. */
export type TalkNews =
  | { readonly kind: 'part'; readonly value: number | string }
  | { readonly kind: 'done'; readonly value?: Reply }
  | { readonly kind: 'failed'; readonly value: string };
