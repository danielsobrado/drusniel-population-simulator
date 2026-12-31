import type { TalkConfig } from './config';

export const TALK_EVENT = 'world:talk';

const browserStorage = (): Storage | null => {
  try { return globalThis.localStorage ?? null; } catch { return null; }
};

export interface TalkStoreOptions {
  readonly config: Pick<TalkConfig, 'storage' | 'model' | 'caches'>;
  readonly storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null;
  readonly caches?: Pick<CacheStorage, 'has' | 'delete'> | null;
  /** Is told when the setting changes. */
  readonly target?: EventTarget;
}

/** Whether somebody wants to talk with people, and what has been downloaded for it. */
export class TalkStore {
  private readonly config: TalkStoreOptions['config'];
  private readonly storage: NonNullable<TalkStoreOptions['storage']> | null;
  private readonly caches: NonNullable<TalkStoreOptions['caches']> | null;
  private readonly target: EventTarget;

  public constructor({ config, storage = browserStorage(), caches = globalThis.caches ?? null, target = globalThis as unknown as EventTarget }: TalkStoreOptions) {
    this.config = config;
    this.storage = storage;
    this.caches = caches;
    this.target = target;
  }

  private read(key: string): string | null {
    try { return this.storage?.getItem(key) ?? null; } catch { return null; }
  }

  private write(key: string, value: string | null): void {
    try {
      if (value === null) this.storage?.removeItem(key);
      else this.storage?.setItem(key, value);
    } catch { /* Private windows keep nothing. */ }
  }

  public get enabled(): boolean {
    return this.read(this.config.storage.enabled) === 'true';
  }

  public setEnabled(enabled: boolean): void {
    this.write(this.config.storage.enabled, String(enabled));
    this.target.dispatchEvent(new CustomEvent(TALK_EVENT, { detail: enabled }));
  }

  /** Gives back what stops listening. */
  public subscribe(listener: (enabled: boolean) => void): () => void {
    const follow = (event: Event): void => listener((event as CustomEvent<boolean>).detail);
    this.target.addEventListener(TALK_EVENT, follow);
    return () => this.target.removeEventListener(TALK_EVENT, follow);
  }

  /** Whether anything of a model is kept here, a download broken off included. */
  public async holdsAnything(): Promise<boolean> {
    const { caches } = this;
    if (!caches) return false;
    return (await Promise.all(this.config.caches.map((name) => caches.has(name)))).includes(true);
  }

  /** Whether the whole model is here, so that loading it downloads nothing. */
  public async isDownloaded(): Promise<boolean> {
    return this.read(this.config.storage.downloaded) === this.config.model.id && this.holdsAnything();
  }

  public markDownloaded(): void {
    this.write(this.config.storage.downloaded, this.config.model.id);
  }

  public async removeDownload(): Promise<void> {
    const { caches } = this;
    this.write(this.config.storage.downloaded, null);
    if (caches) await Promise.all(this.config.caches.map((name) => caches.delete(name)));
  }
}
