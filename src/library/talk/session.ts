import type { TalkConfig, TalkModel } from './config';
import type { TalkEngine } from './engine';
import { talkMessages, type TalkMessage, type TalkPerson } from './prompt';
import type { TalkStore } from './store';
import { graphicsObstacle, spaceObstacle, type Obstacle } from './support';
import { tidyReply } from './tidyReply';

export const TALK = Object.freeze({
  checking: 'checking', consent: 'consent', loading: 'loading', ready: 'ready', answering: 'answering',
  unavailable: 'unavailable', failed: 'failed', closed: 'closed'
});
export type TalkState = keyof typeof TALK;

export interface TalkSupport {
  readonly graphics: (model: TalkModel) => Promise<Obstacle | null>;
  readonly space: (model: TalkModel) => Promise<Obstacle | null>;
}

export interface TalkSessionOptions {
  readonly person: TalkPerson;
  readonly config: TalkConfig;
  readonly store: Pick<TalkStore, 'isDownloaded' | 'markDownloaded'>;
  readonly onChange: (session: TalkSession) => void;
  /** Starts the model's worker. Called only once somebody has agreed to the download, or it is here. */
  readonly createEngine: () => TalkEngine;
  readonly support?: TalkSupport;
}

/**
 * One conversation with one person. The model is loaded for it and freed with it. What is said stays in `lines` until then:
 * it is kept nowhere and told to nobody.
 */
export class TalkSession {
  /** Can be replaced while they talk, as their circumstances change. */
  public person: TalkPerson;
  public state: TalkState = TALK.checking;
  /** Why talk cannot be had. */
  public obstacle: Obstacle | null = null;
  public progress = 0;
  /** Whether the model has been ready in this conversation. */
  public loaded = false;
  public lines: readonly TalkMessage[] = [];
  /** The answer being given. */
  public speaking = '';
  private engine: TalkEngine | null = null;
  private stall: ReturnType<typeof setTimeout> | undefined;
  private readonly config: TalkConfig;
  private readonly store: TalkSessionOptions['store'];
  private readonly onChange: TalkSessionOptions['onChange'];
  private readonly createEngine: TalkSessionOptions['createEngine'];
  private readonly support: TalkSupport;

  public constructor({ person, config, store, onChange, createEngine, support = { graphics: graphicsObstacle, space: spaceObstacle } }: TalkSessionOptions) {
    this.person = person;
    this.config = config;
    this.store = store;
    this.onChange = onChange;
    this.createEngine = createEngine;
    this.support = support;
  }

  private get closed(): boolean {
    return this.state === TALK.closed;
  }

  private turn(state: TalkState, more: Partial<Pick<TalkSession, 'obstacle' | 'progress' | 'loaded' | 'lines' | 'speaking'>> = {}): void {
    if (this.closed) return;
    Object.assign(this, more, { state });
    this.onChange(this);
  }

  /** Loads a model that is already here, or stops at `consent`. */
  public async start(): Promise<void> {
    const { model } = this.config;
    const graphics = await this.support.graphics(model);
    if (graphics) {
      this.turn(TALK.unavailable, { obstacle: graphics });
      return;
    }
    if (await this.store.isDownloaded()) {
      await this.load();
      return;
    }
    const space = await this.support.space(model);
    this.turn(space ? TALK.unavailable : TALK.consent, { obstacle: space });
  }

  /** Yes to the download. */
  public async agree(): Promise<void> {
    if (this.state === TALK.consent) await this.load();
  }

  private async load(): Promise<void> {
    this.turn(TALK.loading);
    if (this.closed) return;
    try {
      this.engine = this.createEngine();
      await this.engine.load(this.config.model, (progress) => this.turn(TALK.loading, { progress }));
      if (this.closed) return;
      this.store.markDownloaded();
      this.turn(TALK.ready, { loaded: true });
    } catch (error) {
      this.fail(error);
    }
  }

  public async say(text: string): Promise<void> {
    const said = text.trim().slice(0, this.config.conversation.longest);
    const { engine } = this;
    if (this.state !== TALK.ready || !engine || !said) return;
    const { reply: { maxTokens, temperature } } = this.config;
    const messages = talkMessages({ person: this.person, history: this.lines, said, config: this.config });
    this.turn(TALK.answering, { lines: [...this.lines, { role: 'user', content: said }], speaking: '' });
    this.watch();
    try {
      const { text: answer, cutOff } = await engine.reply({ messages, maxTokens, temperature }, (part) => {
        this.watch();
        this.turn(TALK.answering, { speaking: tidyReply(part) });
      });
      this.rest();
      const content = tidyReply(answer, { cutOff });
      if (!content) throw new Error('The language model gave an empty answer.');
      this.turn(TALK.ready, { lines: [...this.lines, { role: 'assistant', content }], speaking: '' });
    } catch (error) {
      this.fail(error);
    }
  }

  /** A model whose graphics device is gone may never answer. */
  private watch(): void {
    this.rest();
    if (this.closed) return;
    this.stall = setTimeout(() => this.fail(new Error('The language model stopped answering.')), this.config.reply.stallSeconds * 1000);
  }

  private rest(): void {
    clearTimeout(this.stall);
  }

  private free(): void {
    this.rest();
    this.engine?.dispose();
    this.engine = null;
  }

  private fail(error: unknown): void {
    if (this.closed || this.state === TALK.failed) return;
    console.warn('Talk stopped.', error);
    this.turn(TALK.failed, { speaking: '' });
    this.free();
  }

  /** Ends the conversation, a download or an answer under way included, and frees the model. */
  public close(): void {
    this.state = TALK.closed;
    this.free();
  }
}
