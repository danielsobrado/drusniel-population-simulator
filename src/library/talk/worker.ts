/** One model, off the main thread, for `createTalkEngine`: `load` it, then ask for a `reply` at a time. */
import { MLCEngine, type ChatCompletionMessageParam } from '@mlc-ai/web-llm';
import type { Reply, ReplyRequest, TalkNews, TalkTask } from './protocol';

const scope = globalThis as unknown as { onmessage: ((event: MessageEvent<TalkTask>) => void) | null; postMessage(message: TalkNews): void };
const engine = new MLCEngine({ initProgressCallback: ({ progress }) => scope.postMessage({ kind: 'part', value: progress }) });

async function reply({ messages, maxTokens, temperature }: ReplyRequest): Promise<Reply> {
  const chunks = await engine.chat.completions.create({
    messages: messages as ChatCompletionMessageParam[], temperature, max_tokens: maxTokens, stream: true, extra_body: { enable_thinking: false }
  });
  let text = '';
  let cutOff = false;
  for await (const { choices: [choice] } of chunks) {
    if (!choice) continue;
    text += choice.delta.content ?? '';
    cutOff = choice.finish_reason === 'length';
    scope.postMessage({ kind: 'part', value: text });
  }
  return { text, cutOff };
}

scope.onmessage = async ({ data }) => {
  try {
    if (data.kind === 'load') {
      await engine.reload(data.value.id);
      scope.postMessage({ kind: 'done' });
    } else scope.postMessage({ kind: 'done', value: await reply(data.value) });
  } catch (error) {
    scope.postMessage({ kind: 'failed', value: String((error as Error | undefined)?.message ?? error) });
  }
};
