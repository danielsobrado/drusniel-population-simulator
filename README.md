# Drusniel Population Simulator

Simulates the towns of an [Azgaar](https://azgaar.github.io/Fantasy-Map-Generator/) map in the browser: people with names, families and work, harvests and hunger, trade and bandits, rumours that travel with the caravans, and plots and conspiracies that ripen or are found out. Everything that happens has a cause you can follow. The same seed always gives the same history.

**Try it:** [danielsobrado.github.io/drusniel-population-simulator](https://danielsobrado.github.io/drusniel-population-simulator/)

It is two things:

- **A library**, `@drusniel/population-simulator`: plain TypeScript without dependencies, for a page, a worker or Node. It knows nothing of how a town looks.
- **A Lab** that shows the towns of Ilondar with the other Drusniel libraries: [houses](https://github.com/danielsobrado/drusniel-procedural-houses), [people](https://github.com/danielsobrado/drusniel-npcs), [valleys](https://github.com/danielsobrado/drusniel-procedural-valleys) and [stones](https://github.com/danielsobrado/drusniel-procedural-stones).

![Six towns of Ilondar: Contia among birches, Frostgard in snow and Elenoria seen from above, Lumeshire, Umbra'kor under the ground, and Grukmar](docs/images/lab-cities.jpg)

![Life in the towns: plots under way in Winchwark, a rumour spreading over the map, the life of a fisher who gave up a plot, and people at the wells of Frostgard and Elenoria](docs/images/lab-lives.jpg)

## The Lab

```
npm install
npm run install:lab
npm run dev
```

It opens on port 5290. The first visit to a town builds its houses, which takes a while; they are kept in the browser after that.

- **World**: eight scenes, the rules as sliders, settings for the picture and for talk, and moments kept to compare: *what would have happened without the change?*
- **News**: the chronicle of a town, and what is talked about. A rumour shows its way over the map and who has heard it.
- **Plots**: who plans what, how ready they are and how much is suspected. Those in it, and their target, are marked in the town.
- **People**: the life of everybody known by name. Ask them something, or go to them in the street. With *Talk to townspeople* switched on under World, Settings, you can also talk freely: a language model in your browser answers from what is recorded of them. It needs WebGPU and, once you agree, a download of about 1 GB; what is said changes nothing in the simulation.
- **Town**: figures over the years, what is lacking, work and prices, and *what if* the granary spoils or the tavern burns.
- **The strip below** holds all plots and the great events; click one to open it. Space lets time pass, `m` switches between town and map.

You can open an Azgaar map of your own, save a simulation, share it as a link and export its people for the game. On a phone the panels slide over the town.

### Resident activities

The town view uses [NPC library 35ae819](https://github.com/danielsobrado/drusniel-npcs/commit/35ae81908d3645b19ce1556524fe1d3253c639b1). Named residents and passers-by use revision 3 for orc and goblin bodies, including mapped ancestries. The remaining bodies use revision 2. To restore revision 2 for everyone, set `anatomy: []` in the dressing YAML and run `node scripts/generate-config.mjs` from the repository root. [Dressing settings](lab/config/dressing.yaml) select equipment by profession and activities by building. A farm worker with a fork digs. A free-handed worker sows and harvests. Workshops, woodcutters and temples have separate movements. Residents visit stalls, and nearby buyers and sellers face each other. Two guards stopping together can spar. These gestures do not change simulation outcomes.

To preview [revision 4](https://github.com/danielsobrado/drusniel-npcs/blob/main/docs/procedural-character-realism-and-locomotion.md#progress-ledger), set `realismRaces: [orc, goblin]` and `dialogueEnabled: true` in `lab/config/dressing.yaml`, then run `node scripts/generate-config.mjs` from the repository root. Restart the host and approach a moving resident. Check foot contact and watch for a duplicated body or pose reset as detail changes. Restore `[]` and `false` with the same steps after testing. Native visual and performance review remains open.

For revision 3 material comparisons set `materialMode` in `lab/config/dressing.yaml` to `reduced` or `hybrid` and regenerate configuration. Restore `procedural` after the test. Named residents and passers-by share this policy. The simulator retains far meshes without painting. The revised UVs separate the crown, collar, ears and inner folds. During visual QA compare these seams during speech and while walking. Hybrid mode shares worker-generated textures across residents. Test leaving town during generation. See the [UV and material QA steps](https://github.com/danielsobrado/drusniel-npcs/blob/main/docs/procedural-uv-and-texture-baking-plan.md).

For [visual QA](https://github.com/danielsobrado/drusniel-npcs/blob/main/docs/orc-goblin-art-direction.md#revision-3-review), compare an orc and goblin with the same IDs before and after the switch. Check the ears, jaw, tusks, hat and collar across crowd distances. Choose a town with farms, stalls and a guard post. Follow a named worker from People to their job, then to the well or a shop. Check that the equipped tool fits the work, both partners face each other and walking interrupts paired actions. Advance the simulation until a resident leaves or changes work. Check the old spot, then switch away and back. Repeat at low and high quality, recording the town, seed, time, resident ID and any clipping or missed transitions. Check repeated town loads for growth in worker memory and motion textures.

## The library

```ts
import { SimulationHost } from '@drusniel/population-simulator';

const host = new SimulationHost();
host.loadWorld(azgaarJson);
host.create({ scope: { type: 'state', id: 3 }, seed: 42 });
const { overview } = host.step(360);
for (const { label, members } of host.plots()) console.log(label, members.map((m) => m.name));
```

[The library guide](docs/library.md) tells the rest: workers, stories, rumours, plots, saves, rules and the export for the game. [examples/play.mjs](examples/play.mjs) runs as it is.

## New versions of the other libraries

The Lab asks each library what it has when it starts, and dresses towns by meaning ("the smithy of Stonehold"), not by a fixed list. [lab/config/dressing.yaml](lab/config/dressing.yaml) holds the wishes; any parameter a new version brings can be set there under `overrides`.

| Command | What it does |
|---|---|
| `npm run update:libraries -- --check` | says which libraries are behind |
| `npm run update:libraries` | pins their newest commits; then `npm run install:lab` |
| `npm run measure:houses` | measures the house designs after such an update, so that towns are laid out before their houses are built; a test says when it is due |
| `npm run check:libraries` | lists what each offers and which wishes fall back to something else |

## The world it plays in

Ilondar is the world of the Drusniel story, told in chapters at [drusniel.com](https://www.drusniel.com/). The simulator takes its towns, borders and roads from the map of Ilondar, and each realm brings its own peoples, houses and land:

| Realm | In the Lab | Lore |
|---|---|---|
| Lumeshire | Timber-framed towns among the grain | [Read](https://www.drusniel.com/en/category/lumeshire/) |
| Elenoria | Round houses with green roofs in the Eternal Woods | [Read](https://www.drusniel.com/en/category/elenoria/) |
| Umbra'kor | Lit windows in a cavern of glowing fungus | [Read](https://www.drusniel.com/en/category/umbrakor/) |
| Frostgard | Pine roads and snow | [Read](https://www.drusniel.com/en/category/frostgard/) |
| Stonehold | Mountain passes and granite | [Read](https://www.drusniel.com/en/category/stonehold/) |
| Contia | Birches by the water | [Read](https://www.drusniel.com/en/category/contian/) |
| Grukmar | Clans of orcs and goblins in the bog marches | [Read](https://www.drusniel.com/en/category/grukmar/) |
| Wyrmreach | Gray crust and red stone | [Read](https://www.drusniel.com/en/category/wyrmreach/) |

More of it: [all of Ilondar](https://www.drusniel.com/en/category/ilondar/) and [its magic](https://www.drusniel.com/magic-in-ilondar/). What people do here is made by the simulation and is not part of the story.

## Other Drusniel projects

| Project | What it is | Links |
|---|---|---|
| Lore | The world of Drusniel: its story, realms and peoples | [Site](https://www.drusniel.com/) · [Code](https://github.com/danielsobrado/drusniel) |
| Gods' End | A third-person exploration demo in the browser, set in that world | [Play](https://gods-end.com/) · [Code](https://github.com/danielsobrado/drusniel-gods-end) |
| World Builder | Three.js WebGPU RPG world builder, editor and simulation on Azgaar maps | [Code](https://github.com/danielsobrado/drusniel-world-builder) |
| Stones | Boulders, cliffs, spires and carved rocks | [Lab](https://danielsobrado.github.io/drusniel-procedural-stones/) · [Code](https://github.com/danielsobrado/drusniel-procedural-stones) |
| Houses | Medieval houses, towers, gates, walls and street props | [Lab](https://danielsobrado.github.io/drusniel-procedural-houses/) · [Code](https://github.com/danielsobrado/drusniel-procedural-houses) |
| Textures | Layered procedural materials, with PBR export | [Lab](https://danielsobrado.github.io/drusniel-procedural-textures/) · [Code](https://github.com/danielsobrado/drusniel-procedural-textures) |
| Valleys | Grass, trees, undergrowth and whole planted valleys | [Lab](https://danielsobrado.github.io/drusniel-procedural-valleys/) · [Code](https://github.com/danielsobrado/drusniel-procedural-valleys) |
| NPCs | Medieval townsfolk of six races, plus animals and monsters | [Code](https://github.com/danielsobrado/drusniel-npcs) |
| Population Simulator | Deterministic town simulation of people, trade, rumours and plots *(this project)* | [Lab](https://danielsobrado.github.io/drusniel-population-simulator/) · [Code](https://github.com/danielsobrado/drusniel-population-simulator) |

## Working on it

| Command | What it does |
|---|---|
| `npm test`, `npm run test:lab` | the library, and the layout of towns |
| `npm run verify` | configuration, both suites and both builds |
| `npm run pack:check` | packs the library, installs it elsewhere and plays a month |
| `npm run deploy` | builds the Lab and publishes it to GitHub Pages |
| `npm run import:ilondar -- <drusniel-world-builder>` | takes over the map and peoples of Ilondar again |

`config/` holds every number of the simulation and `lab/config/` those of the Lab. `src/library/` is written by hand, except `src/config/*.generated.json`, which `npm run generate:config` makes from the YAML.

This began as a port of the Python World Simulator in `drusniel-world-builder`, whose rules are frozen since 2026-12-30: rules change here only; [what differs](docs/library.md#what-differs-from-the-first-engine) is in the guide.

CC BY-NC-ND 4.0 for the code; the map and the Lab are covered in [LICENSE-LAB.md](LICENSE-LAB.md).
