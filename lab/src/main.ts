import './styles/base.css';
import './styles/layout.css';
import './styles/controls.css';
import { SCENES } from './app/config';
import { Lab } from './app/Lab';
import { fromHash } from './app/share';
import type { StageOptions } from './scene/TownStage';
import { Talk } from './talk/Talk';
import { DRESSING, type QualityId } from './town/dressing';
import { Shell, stageCode } from './ui/Shell';

function firstOptions(): StageOptions {
  const small = matchMedia('(max-width: 1023px), (pointer: coarse)').matches;
  const usual: StageOptions = { quality: small ? 'low' : 'medium', hour: 'morning', look: 'designed', style: 'realistic' };
  try {
    const kept = { ...usual, ...(JSON.parse(localStorage.getItem('population-lab-look') ?? '{}') as Partial<StageOptions>) };
    return kept.quality in DRESSING.quality && kept.hour in DRESSING.hours ? kept : usual;
  } catch {
    return usual;
  }
}

async function start(): Promise<void> {
  const app = document.querySelector<HTMLElement>('#app')!;
  const splash = document.querySelector<HTMLElement>('#boot-splash');
  const lab = new Lab();
  // A failure shows when the stage is made.
  stageCode().catch(() => undefined);
  try {
    const answer = await fetch(`${import.meta.env.BASE_URL}ilondar.map.json`);
    if (!answer.ok) throw new Error(`The map did not load (${answer.status})`);
    if (!(await lab.open(await answer.text()))) throw new Error(lab.error);
    const shell = new Shell(lab, app, firstOptions(), new Talk());
    const shared = fromHash(location.hash);
    const begun = shared ? await lab.begin(shared) : false;
    if (!begun) {
      const [first] = SCENES;
      const asked = new URLSearchParams(location.search).get('scene');
      await lab.playScene(SCENES.find((s) => s.id === asked) ?? first);
    }
    if (splash) splash.dataset.state = 'done';
    setTimeout(() => splash?.remove(), 400);
    await shell.loadStage();
    document.body.dataset.ready = 'true';
  } catch (error) {
    splash?.remove();
    app.textContent = '';
    const box = document.createElement('div');
    box.className = 'fatal';
    const [title, text] = [document.createElement('h1'), document.createElement('p')];
    title.textContent = 'The Lab could not start';
    text.textContent = (error as Error).message;
    box.append(title, text);
    app.append(box);
  }
}

export type { QualityId };
void start();
