/** Plain sentences put together from what the record holds of somebody, so nothing in them is made up. */
import { capitalize } from '../numeric/collections';
import type { PersonContext, StoryEvent } from './context';

export type StoryKind = 'greeting' | 'style' | 'self' | 'short' | 'detailed';

const PRONOUN = { female: 'she', male: 'he' };
const ROLE: Record<string, string> = {
  child: 'a young one', unemployed: 'looking for work', retired: 'retired', trader: 'caravan master', outlaw: 'living rough', imprisoned: 'in prison', worker: 'working'
};
const GREETING = { sociable: 'Good to see you again!', assertive: 'You again.', reserved: 'I know your face.' };
const GRUDGE = { sociable: 'I have nothing to say to you.', assertive: 'I will not forget it.', reserved: 'Leave me be.' };

const when = ({ date, precision }: StoryEvent): string => (precision === 'approximate' ? `Around ${date.slice(0, 4)}` : `In ${date.slice(0, 4)}`);
const topics = (context: PersonContext): string => context.hooks.map((h) => h.text.toLowerCase()).join('; ');

function greeting(context: PersonContext): string {
  const { traveller: view, work } = context;
  const temper = context.personality.temperament ?? 'reserved';
  if (!view) return '';
  if (view.kind === 'grudge') return `You killed my ${view.relation} ${view.relative}. ${GRUDGE[temper]}`;
  if (view.kind === 'heard') return `You must be the traveller my ${view.relation} ${view.relative} spoke of.`;
  const hail = GREETING[work.role === 'outlaw' ? 'assertive' : temper]; // an outlaw is glad of nobody
  return `${hail} We ${view.ago === 'today' || view.ago === 'yesterday' ? '' : 'first '}met ${view.ago}.`;
}

/** What somebody says of themselves, how they speak, or their life in short or at length. */
export function tell(kind: StoryKind, context: PersonContext): string {
  const { identity, work, hooks, milestones, outlook } = context;
  const { name } = identity;
  const they = PRONOUN[identity.sex];
  const trade = work.profession ?? ROLE[work.role] ?? work.role;
  if (kind === 'greeting') return greeting(context);
  if (kind === 'style') {
    return `${name} speaks in a ${context.personality.temperament ?? 'plain'} way and is ${outlook.mood} these days. ${capitalize(they)} talks most readily about ${topics(context) || 'daily work'}.`;
  }
  if (kind === 'self') {
    const role = work.profession ? `${trade} of ${identity.home}` : `of ${identity.home}, ${trade}`;
    return `I am ${name}, ${role}, born ${identity.born.slice(0, 4)} in ${identity.birthplace}. ${hooks.map((h) => `${h.text}.`).join(' ')}`.trim();
  }
  const lived = milestones.filter((m) => m.kind !== 'born');
  const lines = [`${name} was born in ${identity.born.slice(0, 4)} in ${identity.birthplace}.`];
  for (const m of kind === 'detailed' ? lived : lived.slice(0, 3)) {
    const what = m.summary.startsWith(name) ? m.summary.slice(name.length + 1) : m.summary;
    lines.push(`${when(m)}, ${what}.`.replaceAll('..', '.'));
  }
  if (work.workplace) lines.push(`${capitalize(they)} works as ${trade} at ${work.workplace}.`);
  if (kind === 'detailed' && hooks.length > 0) lines.push(`These days ${they} is ${outlook.mood}: ${topics(context)}.`);
  return lines.join(' ');
}

/** An answer to what somebody is asked. */
export function reply(said: string, context: PersonContext): string {
  const text = said.toLowerCase();
  const { identity, work, relationships, knowledge, settlementHistory, hooks } = context;
  const about = (...words: string[]): boolean => words.some((w) => text.includes(w));
  if (about('who are you', 'your name', 'hello', 'greetings', 'good day')) return `Good day. I'm ${identity.name}, ${work.profession ?? work.role} here in ${identity.home}.`;
  if (about('news', 'heard', 'rumour', 'rumor', 'happen')) {
    const told = knowledge.filter((k) => k.wouldTell).at(-1);
    if (told) return `They say: ${told.event}. I had it as a ${told.how} report, so take it as you will.`;
    return settlementHistory.length > 0 ? `The last I remember: ${settlementHistory[0].summary}.` : 'Nothing much I could tell you.';
  }
  if (about('family', 'wife', 'husband', 'children', 'son', 'daughter')) {
    const kin = relationships.filter((r) => ['spouse', 'parent', 'sibling'].includes(r.kind) && r.alive).map((r) => r.name);
    return kin.length > 0 ? `My family? ${kin.join(', ')}.` : 'I keep my own counsel about family.';
  }
  if (about('work', 'job', 'trade')) return work.workplace ? `I work as ${work.profession} at ${work.workplace}.` : "I'm without steady work just now.";
  return hooks.length > 0 ? `${hooks[0].text}.` : `Times are ${context.outlook.mood} enough, I suppose.`;
}
