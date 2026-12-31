/** The switch for talking with people through a language model, and a way to give the space of its download back. */
import { graphicsObstacle, settingWords } from '@drusniel/population-simulator/talk';
import type { Talk } from '../talk/Talk';
import { h, segmented } from './dom';

export async function talkSettings({ store, config }: Talk, refresh: () => void): Promise<HTMLElement[]> {
  const { title, about, kept, remove } = settingWords(config);
  const { enabled } = store;
  const obstacle = enabled ? await graphicsObstacle(config.model) : null;
  // Only once it is off is nobody using it.
  const removable = !enabled && await store.holdsAnything();
  return [h('h3', {}, title), segmented(title, [{ id: 'off', label: 'Off' }, { id: 'on', label: 'On' }], enabled ? 'on' : 'off', (id) => store.setEnabled(id === 'on')),
    h('p.meta', {}, about),
    ...(obstacle ? [h('p.meta', { role: 'status' }, config.words.notice[obstacle])] : []),
    ...(removable ? [h('p.meta', {}, kept), h('div.chips', {}, h('button.button', { onclick: () => void store.removeDownload().then(refresh) }, remove))] : [])];
}
