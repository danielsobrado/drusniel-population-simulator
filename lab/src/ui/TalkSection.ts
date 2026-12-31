/** Asking somebody something: answered in set sentences from the record or, where it is switched on, by a language model. */
import type { PersonView } from '@drusniel/population-simulator';
import { TALK, talkNotice, talkPerson, type TalkSession } from '@drusniel/population-simulator/talk';
import type { Lab } from '../app/Lab';
import type { Talk } from '../talk/Talk';
import { h, icon } from './dom';

const QUESTIONS = ['Who are you?', 'Any news?', 'What about your family?', 'What is your work?', 'How are times?'];

/** What is drawn of one person. `update` follows the conversation without touching what is being typed. */
interface Section {
  readonly view: PersonView;
  readonly session: TalkSession | null;
  readonly offered: boolean;
  readonly update: () => void;
}

const greetingOf = ({ told }: PersonView): string => told.greeting || told.self;

export class TalkSection {
  /** By the element of each. Panels are drawn more often than they are shown, so the page says which one counts. */
  private readonly sections = new WeakMap<Element, Section>();

  public constructor(private readonly lab: Lab, private readonly talk: Talk) {
    talk.listen(() => this.follow());
    lab.on('detail', () => {
      if (lab.detail?.kind !== 'person' || !talk.with(lab.detail.id)) talk.end();
    });
  }

  /** Nothing for the dead, with whom any conversation has ended. */
  public of(view: PersonView): HTMLElement[] {
    if (!view.row.alive) {
      if (this.talk.with(view.row.id)) this.talk.end();
      return [];
    }
    const session = this.talk.with(view.row.id);
    // Time may have passed since they began to talk.
    if (session) session.person = talkPerson(view);
    const box = h('div.talk');
    this.build(box, view);
    return [h('h3', {}, 'Talk'), box];
  }

  private follow(): void {
    const box = document.querySelector<HTMLElement>('.talk');
    const section = box && this.sections.get(box);
    if (!section) return;
    if (section.session !== this.talk.with(section.view.row.id) || section.offered !== this.talk.offered) this.build(box, section.view);
    else section.update();
  }

  private build(box: HTMLElement, view: PersonView): void {
    const session = this.talk.with(view.row.id);
    const { parts, update } = session ? this.conversation(view, session) : { parts: this.answers(view), update: () => undefined };
    this.sections.set(box, { view, session, offered: this.talk.offered, update });
    update();
    box.replaceChildren(...parts);
  }

  private answers(view: PersonView): HTMLElement[] {
    const { lab, talk } = this;
    const { id } = view.row;
    const answer = h('p.speech', { 'aria-live': 'polite' }, greetingOf(view));
    const ask = async (question: string): Promise<void> => {
      answer.textContent = await lab.sim.ask(id, question);
    };
    const [form] = askForm((said) => void ask(said));
    return [answer, h('div.chips', {}, ...QUESTIONS.map((q) => h('button.chip', { onclick: () => void ask(q) }, q))), form,
      ...(talk.offered ? [h('button.button.wide', { onclick: () => talk.begin(id, talkPerson(view)) }, icon('people'), 'Talk freely')] : [])];
  }

  private conversation(view: PersonView, session: TalkSession): { parts: HTMLElement[]; update: () => void } {
    const { talk } = this;
    const { words, conversation } = talk.config;
    const log = h('div', { role: 'log' });
    const notice = h('p.meta', { role: 'status' });
    const bar = h('progress.talk-progress') as HTMLProgressElement;
    const agree = h('button.button.is-primary', { onclick: () => void session.agree() }, words.agree);
    const [form, submit] = askForm((said, field) => {
      field.value = '';
      void session.say(said);
    }, conversation.longest);
    const update = (): void => {
      const { state, lines, speaking, progress } = session;
      const talking = state === TALK.ready || state === TALK.answering;
      log.replaceChildren(h('p.speech', {}, greetingOf(view)), ...lines.map(({ role, content }) => h(role === 'user' ? 'p.speech.is-mine' : 'p.speech', {}, content)),
        ...(state === TALK.answering ? [h('p.speech', {}, speaking || '…')] : []));
      notice.textContent = talkNotice(session, talk.config);
      notice.hidden = talking;
      bar.hidden = state !== TALK.loading;
      bar.value = progress;
      agree.hidden = state !== TALK.consent;
      form.hidden = !talking;
      submit.disabled = state !== TALK.ready;
    };
    return { parts: [log, notice, bar, h('div.chips', {}, agree, h('button.button', { onclick: () => talk.end() }, 'Stop talking')), form, h('p.row-meta', {}, words.plain)], update };
  }
}

function askForm(onAsk: (said: string, field: HTMLInputElement) => void, longest = 200): [form: HTMLElement, submit: HTMLButtonElement] {
  const free = h('input', { type: 'text', placeholder: 'Ask something', 'aria-label': 'Ask something', maxlength: longest, autocomplete: 'off' }) as HTMLInputElement;
  const submit = h('button.button', { type: 'submit' }, 'Ask') as HTMLButtonElement;
  const form = h('form.ask', { onsubmit: (e: Event) => {
    e.preventDefault();
    if (!submit.disabled && free.value.trim()) onAsk(free.value, free);
  } }, free, submit);
  return [form, submit];
}
