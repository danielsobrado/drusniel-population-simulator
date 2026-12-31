# The library

## A simulation in the page or in Node

`SimulationHost` holds one world and one simulation.

| Call | What it gives |
|---|---|
| `loadWorld(map)` | reads an Azgaar export (text or object) and lists its states and towns |
| `create({ scope, seed, name, changes })` | begins; `scope` is `{ type: 'state' \| 'province', id }` or `{ type: 'settlements', settlementIds }`, else three towns on a road |
| `step(days)` | lets time pass, in months of 30 days; every month comes back as a frame |
| `overview()` | date, towns, routes, travellers and the figures of all months |
| `town(id)`, `people(id)`, `person(id)` | a town with its economy; its people; one life with ties, knowledge, plots and stories |
| `ask(personId, text)` | an answer out of what that person knows and would tell |
| `plots()`, `plot(id)` | plans under way and ended, with who is in them, how ready and how suspected they are |
| `rumours()`, `hearers(eventId)` | what is talked about, where it has come, where it is heading, and who has heard it |
| `events(query)`, `event(id)` | the history; one event with its causes and consequences |
| `intervene(spec)` | something an author brings about: `disaster`, `granary-loss`, `bandit-surge` |
| `keep()`, `goBack(i)`, `compareWith(i, { sameDay })` | moments to return to; with `sameDay` the moment is played on to today without what was done since |
| `save()`, `load(save)` | the whole simulation as JSON |
| `exportGame()` | people and towns as the game reads them |
| `verify()` | plays everything again and says whether it comes out the same |

## In a worker

A year of a few towns takes some tenths of a second, so a game runs it in a worker. The calls are the same, each a promise:

```ts
import { connectSimulation } from '@drusniel/population-simulator/worker-client';

const sim = connectSimulation(new Worker(new URL('@drusniel/population-simulator/worker', import.meta.url), { type: 'module' }));
await sim.loadWorld(map);
await sim.create({ seed: 42 });
const { overview } = await sim.step(30);
```

## Talking with people

`ask` answers in set sentences. `@drusniel/population-simulator/talk` lets a language model in the browser speak for somebody instead,
through [WebLLM](https://github.com/mlc-ai/web-llm). Whoever uses it installs `@mlc-ai/web-llm` beside the library and starts the
worker; no one else loads any of it.

```ts
// talk.worker.ts
import '@drusniel/population-simulator/talk-worker';
```

```ts
import { createTalkEngine, TALK_CONFIG, talkNotice, talkPerson, TalkSession, TalkStore } from '@drusniel/population-simulator/talk';

const store = new TalkStore({ config: TALK_CONFIG });
const session = new TalkSession({
  person: talkPerson(await sim.person(id)), config: TALK_CONFIG, store,
  createEngine: () => createTalkEngine(new Worker(new URL('./talk.worker.ts', import.meta.url), { type: 'module' })),
  onChange: ({ lines, speaking }) => draw(lines, speaking, talkNotice(session, TALK_CONFIG))
});
await session.start(); // stops at `consent` until the model is here; then `agree()`, `say(text)` and `close()`
```

- **Off until it is turned on.** `store.enabled` is the setting. The worker starts only once somebody has agreed to the download, or
  the model is here, and `close()` ends it with all its memory.
- **It only talks.** Nothing of it reaches the simulation, so the same seed gives the same history whoever talks. Show its words as text,
  never as markup.
- **Allowed facts only.** The prompt reads the fields that `personFacts` names. A person's record also holds their plots and what they
  would not tell, so a new fact is a line there and something they would say of themselves.
- **Its numbers and words** are `config/talk.yaml`: the model, the limits, the prompt, and what the setting and the notices say. The
  download's size is worked out from the model's weights, not measured.

## Rules

Every number is in `config/*.yaml`. `create({ changes })` changes some by their path, such as
`{ 'simulation.plots.hatchPerMonth': 0.1 }`; they are kept in the save. The Lab's sliders do the same.

## Plots and conspiracies

`config/plots.yaml` lists the kinds: what moves somebody (a dismissal, a feud, hunger, greed, no work), whom or what it is
aimed at, how long it takes and what it does. The leader wins over friends and kin; those who refuse may tell. Progress and
suspicion grow by the month, whispers become rumours, and the guards may be faster. With three or more members it is a
conspiracy (`isConspiracy`). A new kind is a row there, as long as its reason and deed exist in `src/library/plots/`.

## What differs from the first engine

The engine was ported from the Python World Simulator and compared with it value by value: with plots switched off and the
rules it had, both give the same history from the same seed. `tests/firstEngine.test.ts` keeps that. New here:

- plots and conspiracies, and rumours as something one can ask for;
- a master who has died or was dismissed no longer pays for or owns a business;
- moments, comparison on the same day, and rules changed by path;
- no server: it runs wherever JavaScript does.
