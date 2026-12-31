import type { TalkConfig, TalkModel } from './config';
import { fill } from './fill';
import { TALK, type TalkSession } from './session';

const MB_PER_GB = 1000;

/** Megabytes as people read them. */
const gigabytes = (megabytes: number): string => `${(megabytes / MB_PER_GB).toFixed(1).replace('.0', '')} GB`;
const ofModel = ({ name, licence, source, downloadMB, memoryMB }: TalkModel): Record<string, string> => ({ name, licence, source, download: gigabytes(downloadMB), memory: gigabytes(memoryMB) });

/** What the switch for talking says. */
export function settingWords({ model, words: { setting } }: Pick<TalkConfig, 'model' | 'words'>): TalkConfig['words']['setting'] {
  return { ...setting, about: fill(setting.about, ofModel(model)) };
}

/** What is told of a conversation that cannot go on by itself; empty while they talk. */
export function talkNotice({ state, obstacle, progress, loaded }: Pick<TalkSession, 'state' | 'obstacle' | 'progress' | 'loaded'>, { model, words: { notice } }: Pick<TalkConfig, 'model' | 'words'>): string {
  switch (state) {
    case TALK.checking: return notice.checking;
    case TALK.consent: return fill(notice.consent, ofModel(model));
    case TALK.loading: return fill(notice.loading, { progress: Math.round(progress * 100) });
    case TALK.unavailable: return obstacle ? notice[obstacle] : '';
    case TALK.failed: return loaded ? notice.stopped : notice.unloaded;
    default: return '';
  }
}
