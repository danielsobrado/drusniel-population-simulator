/** What the installed libraries offer against what the dressing wishes for. */
import { DRESSING } from '../town/dressing';
import { designsFor, houseCatalogue } from './providers/catalogue';
import { peopleCatalogue } from './providers/people';
import { stoneCatalogue } from './providers/stones';
import { valleyCatalogue } from './providers/valleys';

declare const __LIBRARIES__: Readonly<Record<'house' | 'npc' | 'stone' | 'valleys', string>>;

export interface LibraryReport {
  readonly name: string;
  readonly version: string;
  readonly offers: string;
  /** Wishes that fall back to something else. */
  readonly missing: readonly string[];
}

export function reportLibraries(): LibraryReport[] {
  const [designs, rocks, lands, folk] = [houseCatalogue(), stoneCatalogue(), valleyCatalogue(), peopleCatalogue()];
  const realms = Object.entries(DRESSING.realms);
  const absent = (wishes: readonly string[], known: readonly string[]): string[] => [...new Set(wishes)].filter((id) => !known.includes(id));
  const regions = [...new Set(designs.map((d) => d.region))].filter((r): r is string => r !== null);
  const unhoused = realms.flatMap(([realm, { houses: own }]) => (own.length === 0 ? [] : Object.keys(DRESSING.buildings)
    .filter((kind) => !designs.some((d) => d.id === designsFor(kind, own, designs)[0] && d.region !== null && own.includes(d.region)))
    .map((kind) => `${realm}: ${kind} (general design)`)));
  return [
    { name: 'Houses', version: __LIBRARIES__.house, offers: `${designs.length} designs of ${regions.length} realms`, missing: [...absent([...DRESSING.plaza.props, ...DRESSING.lanterns.props], designs.map((d) => d.id)), ...absent(realms.flatMap(([, r]) => r.houses), regions), ...unhoused] },
    { name: 'People', version: __LIBRARIES__.npc, offers: `${folk.professions.length} trades, ${folk.races.length} races, ${folk.cultures.length} realms`, missing: absent(realms.map(([, r]) => r.culture), folk.cultures) },
    { name: 'Valleys', version: __LIBRARIES__.valleys, offers: `${lands.length} landscapes`, missing: absent(realms.flatMap(([, r]) => r.valleys), lands) },
    { name: 'Stones', version: __LIBRARIES__.stone, offers: `${rocks.length} rocks and scenes`, missing: absent(realms.flatMap(([, r]) => r.stones), rocks) }
  ];
}
