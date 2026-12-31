/** The conversation with one of the people through a language model, where that is switched on and this browser can. */
import {
  createTalkEngine, graphicsObstacle, TALK_CONFIG, TalkSession, TalkStore, type TalkEngine, type TalkPerson, type TalkSessionOptions
} from '@drusniel/population-simulator/talk';

const startEngine = (): TalkEngine => createTalkEngine(new Worker(new URL('./talk.worker.ts', import.meta.url), { type: 'module', name: 'townsperson-talk' }));

export interface TalkParts {
  readonly store?: TalkStore;
  readonly createEngine?: () => TalkEngine;
  readonly support?: TalkSessionOptions['support'];
  readonly graphics?: typeof graphicsObstacle;
}

export class Talk {
  public readonly config = TALK_CONFIG;
  public readonly store: TalkStore;
  /** Whether people can be talked with now. */
  public offered = false;
  private readonly createEngine: () => TalkEngine;
  private readonly support: TalkSessionOptions['support'];
  private readonly graphics: typeof graphicsObstacle;
  private readonly listeners = new Set<() => void>();
  private current: { readonly personId: string; readonly session: TalkSession } | null = null;

  public constructor({ store = new TalkStore({ config: TALK_CONFIG }), createEngine = startEngine, support, graphics = graphicsObstacle }: TalkParts = {}) {
    this.store = store;
    this.createEngine = createEngine;
    this.support = support;
    this.graphics = graphics;
    store.subscribe(() => void this.follow());
    void this.follow();
  }

  public listen(listener: () => void): void {
    this.listeners.add(listener);
  }

  /** The conversation under way with this person. */
  public with(personId: string): TalkSession | null {
    return this.current?.personId === personId ? this.current.session : null;
  }

  public begin(personId: string, person: TalkPerson): void {
    this.end();
    if (!this.offered) return;
    const { config, store, createEngine, support } = this;
    const session = new TalkSession({ person, config, store, createEngine, support, onChange: () => this.tell() });
    this.current = { personId, session };
    this.tell();
    void session.start();
  }

  /** Frees the model. */
  public end(): void {
    if (!this.current) return;
    this.current.session.close();
    this.current = null;
    this.tell();
  }

  private async follow(): Promise<void> {
    if (!this.store.enabled) {
      this.end();
      this.offer(false);
      return;
    }
    const obstacle = await this.graphics(this.config.model);
    this.offer(this.store.enabled && !obstacle);
  }

  private offer(offered: boolean): void {
    this.offered = offered;
    this.tell();
  }

  private tell(): void {
    for (const listener of this.listeners) listener();
  }
}
