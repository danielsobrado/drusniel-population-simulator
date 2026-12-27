/** Caravan masters among the named people: a dead one's post is filled anew, and an empty one goes to somebody of the town. */
import { createTrader } from '../economy/roads';
import { groupBy, minBy } from '../numeric/collections';
import { Random } from '../numeric/random';
import type { SettlementState, Trade } from '../simulation/types';
import { ageOf } from './ages';
import type { Month } from './month';

export function fillCaravanPosts(trade: Trade, towns: readonly SettlementState[], m: Month): Trade {
  const everyone = [...m.people.values()];
  const byTown = groupBy(everyone, (p) => p.settlementId);
  const holders = new Map<string, string>();
  const held = new Set<string>();
  for (const p of everyone) {
    if (!p.traderId) continue;
    if (!holders.has(p.traderId)) holders.set(p.traderId, p.id);
    if (p.alive) held.add(p.traderId);
  }
  const traders = [...trade.traders];
  let seq = trade.traderSeq;
  trade.traders.forEach((t, i) => {
    const holder = holders.get(t.id);
    if (!t.active || !holder || m.alive(holder)) return;
    traders[i] = { ...t, active: false, dismissedDay: m.day };
    seq += 1;
    const { name, settlementId, settlementName, routeId } = t;
    traders.push(createTrader({ id: `npc:trader:${seq}`, name, settlementId, settlementName, routeId }, new Random(`${m.seed}:hire:${seq}`), m.economy, m.day));
  });
  const names = new Map(towns.map((s) => [s.settlementId, s.name]));
  traders.forEach((t, i) => {
    if (!t.active || held.has(t.id)) return;
    const local = (byTown.get(t.settlementId) ?? []).map((p) => m.person(p.id));
    const pick = minBy(
      local.filter((p) => p.alive && !p.journeyId && (p.role === 'unemployed' || p.role === 'worker')
        && ageOf(p, m.day, m.config) >= 18 && !p.events.some((e) => e.kind === 'dismissed')), // no second chances
      (p) => [p.role !== 'unemployed', -(p.personality.honesty + p.personality.caution), p.id]
    );
    if (!pick) return;
    if (pick.role === 'worker') m.ties.end(pick.id, m.day, ['employer'], pick.businessId);
    const ousted = local.filter((p) => p.events.at(-1)?.kind === 'dismissed' && p.events.at(-1)?.day === m.day);
    const ties = ousted.map((p) => m.ties.add('rival', p.id, pick.id, m.day, null, { routeId: t.routeId }).id);
    m.note(pick, 'trader', `Taken on as caravan master on the ${t.settlementName} road`, {
      message: `${pick.name} ${pick.family} of ${names.get(t.settlementId) ?? ''} was taken on as caravan master`,
      related: {
        routeId: t.routeId,
        relatedEntities: [t.id],
        participants: [{ personId: pick.id, role: 'new-master' }, ...ousted.map((p) => ({ personId: p.id, role: 'predecessor' }))],
        ties
      }
    }, { role: 'trader', traderId: t.id, businessId: null, profession: 'caravan master', idleMonths: 0 });
    held.add(t.id);
    traders[i] = { ...t, name: pick.name, personality: pick.personality };
  });
  return { ...trade, traders, traderSeq: seq };
}
