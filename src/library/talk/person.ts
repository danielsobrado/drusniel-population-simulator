import type { PersonView } from '../worker/host';
import type { TalkPerson } from './prompt';

/** Somebody of a simulation as they would speak of themselves. Their life and their plots stay behind: both hold secrets. */
export function talkPerson({ context, told }: Pick<PersonView, 'context' | 'told'>): TalkPerson {
  const { identity, work, household, outlook, hooks, traveller, asOf } = context;
  return {
    name: identity.name,
    age: identity.age,
    sex: identity.sex,
    ancestry: identity.ancestry,
    town: identity.home,
    profession: work.profession,
    role: work.role,
    workplace: work.workplace,
    mood: outlook.mood,
    household: household?.members.map((name) => ({ name })) ?? [],
    hooks: hooks.map((hook) => hook.text),
    introduction: told.self,
    greeting: told.greeting,
    regard: traveller?.kind ?? null,
    date: asOf
  };
}
