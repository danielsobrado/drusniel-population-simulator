/** What makes somebody worth talking to just now, worked out from their circumstances and never stored. */
import { indexBy, sorted, unique } from '../numeric/collections';
import { fixed } from '../numeric/python';
import { ageOf } from '../people/ages';
import type { Ties } from '../people/relationships';
import type { Cast, Person, SettlementState, Trade } from '../simulation/types';
import type { Settings } from '../world/types';

export interface Hook {
  readonly kind: string;
  readonly text: string;
  readonly basis: string;
}

export interface Outlook {
  readonly fears: readonly string[];
  readonly ambitions: readonly string[];
  readonly concerns: readonly string[];
  readonly mood: 'grieving' | 'anxious' | 'hopeful' | 'settled';
}

const lately = (p: Person, kinds: readonly string[], day: number, within: number): boolean => p.events.some((e) => kinds.includes(e.kind) && day - e.day <= within);

/** The three that weigh most. */
export function hooksOf(p: Person, cast: Cast, trade: Trade, town: SettlementState, day: number, config: Settings, ties: Ties, people: ReadonlyMap<string, Person> = indexBy(cast.people, (x) => x.id)): Hook[] {
  const year: number = config.daysPerYear;
  const spouse = ties.spouse(p.id);
  const family = sorted(unique([...ties.parents(p.id), ...ties.children(p.id), ...(spouse ? [spouse] : []), ...ties.of(p.id, 'sibling').map((t) => (t.a === p.id ? t.b : t.a))]));
  const trader = p.traderId ? trade.traders.find((t) => t.id === p.traderId) : undefined;
  const out: Hook[] = [];
  const say = (kind: string, text: string, basis: string): void => void out.push({ kind, text, basis });

  const road = p.role === 'outlaw' ? trade.routes.find((r) => r.id === p.routeId) : undefined;
  if (road) say('outlaw', `Lives outside the law on the road to ${road.centerName}`, 'role');
  if (p.role === 'unemployed' && ageOf(p, day, config) >= 15) say('work', p.idleMonths ? `Looking for work, ${p.idleMonths} months without it` : 'Looking for work', 'role');
  for (const id of family) {
    const relative = people.get(id);
    if (!relative?.alive) continue;
    if (relative.role === 'outlaw' || relative.role === 'imprisoned') {
      say('family-trouble', `Worried about ${relative.name}, who ${relative.role === 'imprisoned' ? 'is in prison' : 'took to the road'}`, `relative:${id}`);
    }
    const way = relative.role === 'trader' ? trade.routes.find((r) => r.settlementId === relative.settlementId) : undefined;
    if (way?.bandits) say('family-danger', `Worried about ${relative.name} on the road to ${way.centerName}, where ${way.bandits} bandits ride`, `relative:${id}`);
  }
  const lost = new Set(family.filter((id) => {
    const died = people.get(id)?.deathDay;
    return died != null && day - died <= 2 * year;
  }));
  if (lost.size > 0) for (const x of cast.people) if (lost.has(x.id)) say('grief', `Mourning ${x.name} ${x.family}`, `relative:${x.id}`);
  if (lately(p, ['married'], day, year) && spouse) say('new-family', `Newly married to ${people.get(spouse)?.name}`, 'event');
  if (lately(p, ['moved', 'promoted'], day, year) && p.role !== 'child' && p.role !== 'outlaw') say('newcomer', `Making a new life in ${town.name}`, 'event');
  const mentor = people.get(ties.of(p.id, 'mentor').find((t) => t.b === p.id)?.a ?? '');
  if (mentor) say('apprentice', `Learning the trade from ${mentor.name}`, 'relationship');
  if (trader) {
    if (trader.purse < 0) say('debt', `Owes ${fixed(-trader.purse).replaceAll(',', '')} and is tempted by riskier dealings`, 'purse');
    if (trader.scorecard.lossesValue && lately(p, ['raid'], day, year)) say('loss', 'Wants to recover what bandits took from the caravan', 'event');
    if (trader.owns.length > 0) say('ambition', 'Hoping to expand the businesses they funded', 'ownership');
  }
  if (town.economy.food.security < 1) say('hunger', 'Worried about food: the town is short of rations', 'settlement');
  if (town.economy.finances.tiers.length > 0 && town.economy.finances.foodAccess < 0.95) say('affordability', 'Families in town are finding food difficult to afford', 'settlement-economy');
  return out.slice(0, 3);
}

export function outlookOf(p: Person, trade: Trade, day: number, hooks: readonly Hook[], ties: Ties): Outlook {
  const { greed, caution } = p.personality;
  const trader = p.traderId ? trade.traders.find((t) => t.id === p.traderId) : undefined;
  const has = (kind: string): boolean => hooks.some((h) => h.kind === kind);
  const recent = (...kinds: string[]): boolean => lately(p, kinds, day, 180);
  const when = (rows: [string, unknown][]): string[] => rows.filter(([, on]) => on).map(([text]) => text);
  return {
    fears: when([
      ['poverty', greed > 0.6 || (trader && trader.purse < 0) || p.role === 'unemployed'],
      ['danger', caution > 0.6],
      ['losing family', p.profile?.values.includes('family')],
      ['betrayal', ties.of(p.id, 'rival').length > 0]
    ]),
    ambitions: when([
      ['own a shop', p.role === 'worker' && greed > 0.5],
      ['leave town', p.role === 'unemployed' && p.idleMonths > 6],
      ['become a master of the trade', has('apprentice')],
      ['expand their businesses', trader && trader.owns.length > 0]
    ]),
    concerns: hooks.map((h) => h.text),
    mood: recent('died') || has('grief') ? 'grieving'
      : recent('lost-work', 'raid', 'caught', 'smuggling') ? 'anxious'
        : recent('married', 'born', 'hired', 'trader', 'apprenticeship-started') ? 'hopeful' : 'settled'
  };
}
