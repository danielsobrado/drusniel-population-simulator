import type { Regard } from '../people/regard';
import type { TalkConfig } from './config';
import { fill } from './fill';

/** Somebody as the model may be told of them. */
export interface TalkPerson {
  readonly name: string;
  readonly age?: number | null;
  readonly sex?: string | null;
  readonly ancestry?: string | null;
  readonly town?: string | null;
  readonly profession?: string | null;
  readonly role?: string | null;
  readonly workplace?: string | null;
  readonly mood?: string | null;
  readonly household?: readonly { readonly name: string; readonly age?: number | null }[];
  readonly hooks?: readonly string[];
  readonly introduction?: string | null;
  readonly greeting?: string | null;
  readonly regard?: Regard['kind'] | null;
  /** Today, where they live. */
  readonly date: string;
}

export interface TalkMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

/** `darkElf` as people say it: dark elf. */
const inWords = (id: string): string => id.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
const lines = (texts: readonly string[]): string => texts.map((text) => `- ${text}`).join('\n');

/**
 * What somebody would tell of themselves, one plain sentence to a fact. Only the fields named here are read, since a record can
 * hold what its person keeps secret, such as a plot.
 */
export function personFacts(person: TalkPerson, regards: TalkConfig['prompt']['regard']): string[] {
  const { name, age, sex, ancestry, town, profession, role, workplace, mood, household = [], hooks, introduction, greeting, regard } = person;
  return [
    `Your name is ${name}.`,
    age && `You are ${age} years old.`,
    sex && `You are ${sex}.`,
    ancestry && `Your people: ${inWords(ancestry)}.`,
    town && `You live in ${town}.`,
    profession ? `Your trade: ${profession}.` : role && `Your place in town: ${role}.`,
    workplace && `You work at ${workplace}.`,
    household.length > 0 && `You share your home with ${household.map((other) => (other.age == null ? other.name : `${other.name} (${other.age})`)).join(', ')}.`,
    mood && `Your mood: ${mood}.`,
    ...(hooks ?? []).map((hook) => `On your mind: ${hook}.`),
    introduction && `How you introduce yourself: ${introduction}`,
    greeting && `You have just greeted the traveller: ${greeting}`,
    regard && regards[regard]
  ].filter((fact): fact is string => Boolean(fact));
}

export interface TalkTurn {
  readonly person: TalkPerson;
  readonly history: readonly TalkMessage[];
  readonly said: string;
  readonly config: Pick<TalkConfig, 'prompt' | 'conversation'>;
}

/** The messages for one answer. They hold the person's recorded facts, what was said in this conversation, and nothing else. */
export function talkMessages({ person, history, said, config: { prompt, conversation } }: TalkTurn): TalkMessage[] {
  const system = [
    fill(prompt.opening, { name: person.name, town: person.town ?? 'their home town', date: person.date }),
    prompt.factsHeading, lines(personFacts(person, prompt.regard)),
    prompt.rulesHeading, lines(prompt.rules)
  ].join('\n');
  return [{ role: 'system', content: system }, ...history.slice(-conversation.history), { role: 'user', content: said }];
}
