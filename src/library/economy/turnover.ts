/**
 * What traders' households live on, and the businesses that idle hands make. A town with people out of work opens
 * businesses in the sector furthest below its share, paid by a rich trader or else by the town. Those that the map
 * does not ask for close after months with nobody to work them.
 */
import { indexBy, minBy, sortBy } from '../numeric/collections';
import { count, fixed, round, sumOf } from '../numeric/python';
import { rankOpportunities } from '../peoples/decisions';
import { createBusiness, SECTORS } from '../simulation/businesses';
import type { Business, Incident, SettlementEconomy, SettlementState, Society, Trader } from '../simulation/types';
import type { Settings } from '../world/types';
import { ESCORTS } from './escorts';

/**
 * Living costs go from the purse to the town, dividends the other way. `closeAccounts`: a town pays no more than it
 * has, and who is no longer a master neither spends nor collects; what they owned passes to the town.
 */
export function traderHouseholds(
  traders: readonly Trader[],
  econs: Map<string, SettlementEconomy>,
  filled: ReadonlyMap<string, number>,
  config: Settings,
  closeAccounts = false
): Trader[] {
  const t = config.traders;
  const [low, high] = t.lifestyle;
  return traders.map((trader): Trader => {
    const { household, scorecard } = trader;
    if (closeAccounts && !trader.active) return trader.owns.length > 0 ? { ...trader, owns: [] } : trader;
    const upkeep = t.livingPerAdultMonth * (household.adults + 0.5 * household.children) * (low + (high - low) * trader.personality.greed);
    const home = econs.get(trader.settlementId);
    const due = config.turnover.dividendPerWorkerMonth * sumOf(trader.owns, (id) => filled.get(id) ?? 0);
    const dividends = closeAccounts ? round(Math.min(due, Math.max(0, home?.treasury ?? 0)), 2) : due;
    if (home) econs.set(trader.settlementId, { ...home, treasury: round(home.treasury + upkeep - dividends, 2) });
    return {
      ...trader,
      purse: round(trader.purse - upkeep + dividends, 2),
      scorecard: { ...scorecard, livingCosts: round(scorecard.livingCosts + upkeep, 2), dividends: round(scorecard.dividends + dividends, 2) }
    };
  });
}

/** A common kind of business in the sector that is furthest below its share. */
function nextKind(businesses: readonly Business[], supply: number, shares: Settings, templates: Settings, preferences: Settings): [string, Settings] | null {
  const common = Object.entries<Settings>(templates).filter(([, t]) => !t.requires && !t.evidence);
  const gap = (sector: string): number =>
    (shares[sector] ?? 0) * supply - sumOf(businesses.filter((b) => b.sector === sector), (b) => b.staff);
  let sectors: string[] = sortBy(SECTORS.filter((s) => common.some(([, t]) => t.sector === s)), (s) => [-gap(s), s]);
  if (sectors.length === 0) return null;
  if (Object.keys(preferences).length > 0) {
    const options = sectors.map((sector) => ({
      id: sector,
      income: gap(sector) / Math.max(1, supply),
      risk: 0,
      motives: {
        apprenticeship: sector === 'crafts' ? 0.1 : 0,
        autonomy: sector === 'trade' ? 0.12 : 0,
        stewardship: sector === 'agriculture' ? 0.12 : 0,
        loyalty: sector === 'security' ? 0.1 : 0
      }
    }));
    sectors = rankOpportunities(options, preferences).map((row) => row.id);
  }
  const own = common.filter(([, t]) => t.sector === sectors[0]);
  return minBy(own, ([kind]) => [count(businesses, (b) => b.kind === kind), kind]) ?? null;
}

export interface Turnover {
  readonly society: Society;
  readonly econ: SettlementEconomy;
  readonly traders: Trader[];
  readonly incidents: Incident[];
  /** Whether posts have to be filled again. */
  readonly changed: boolean;
}

export function turnover(
  town: SettlementState,
  society: Society,
  startEcon: SettlementEconomy,
  traders: readonly Trader[],
  { day, config, labour, templates, preferences, closeAccounts = false }: {
    day: number;
    config: Settings;
    labour: Settings;
    templates: Settings;
    preferences: Settings;
    /** Only who still is a master puts money into a business, or is told of as its owner. */
    closeAccounts?: boolean;
  }
): Turnover {
  const tc = config.turnover;
  let econ = startEcon;
  const byId = indexBy(traders, (t) => t.id);
  const businesses: Business[] = [];
  const closed: Business[] = [];
  const counts = (id: string): boolean => !closeAccounts || Boolean(byId.get(id)?.active);
  for (const b of society.businesses) {
    const idleMonths = b.filled === 0 ? b.idleMonths + 1 : 0;
    const own = idleMonths === b.idleMonths ? b : { ...b, idleMonths };
    const lasting = b.evidence !== null || b.kind === ESCORTS;
    (!lasting && idleMonths >= tc.closeAfterIdleMonths ? closed : businesses).push(own);
  }
  const incidents = closed.map((b): Incident => ({
    kind: 'closed',
    message: `${b.name} closed after ${b.idleMonths} months with nobody to work it`,
    settlementId: town.settlementId,
    businessId: b.id,
    trader: b.ownerId && counts(b.ownerId) ? b.ownerId : null,
    facts: { idleMonths: b.idleMonths },
    effects: [{ entityId: b.id, kind: 'closed', severity: 1 }]
  }));
  for (const b of closed) {
    const owner = b.ownerId ? byId.get(b.ownerId) : undefined;
    if (owner) byId.set(owner.id, { ...owner, owns: owner.owns.filter((id) => id !== b.id) });
  }

  let idle = society.employment.unemployed;
  const supply = society.employment.labourSupply;
  const shares = labour.sectorShareByClass[econ.settlementClass || 'town'];
  let seq = econ.businessSeq;
  let opened = 0;
  while (idle >= tc.minIdle && opened < tc.maxOpeningsPerMonth) {
    const pick = nextKind(businesses, supply, shares, templates, preferences);
    if (!pick) break;
    const [kind, t] = pick;
    const cost = tc.costPerPost * t.staff;
    const owner = sortBy(
      [...byId.values()].filter((x) => counts(x.id) && x.settlementId === town.settlementId && x.purse > config.traders.investAbove && x.purse >= cost),
      (x) => [-x.purse, x.id]
    )[0];
    if (!owner && econ.treasury - cost < tc.treasuryReserve) break;
    seq += 1;
    const business = createBusiness({
      id: `business:azgaar-burg:${town.sourceId}:${kind}:o${seq}`,
      settlementId: town.settlementId,
      kind,
      name: `${town.name} ${t.label} (new ${seq})`,
      sector: t.sector,
      profession: t.profession,
      staff: t.staff,
      wage: t.wage,
      ownerId: owner?.id ?? null,
      openedDay: day
    });
    businesses.push(business);
    if (owner) {
      byId.set(owner.id, {
        ...owner,
        purse: round(owner.purse - cost, 2),
        owns: [...owner.owns, business.id],
        scorecard: { ...owner.scorecard, invested: round(owner.scorecard.invested + cost, 2) }
      });
    } else {
      econ = { ...econ, treasury: round(econ.treasury - cost, 2) };
    }
    incidents.push({
      kind: 'opened',
      message: `${business.name} opened with ${owner ? `${owner.name}'s money` : 'the town treasury'} for ${fixed(idle)} people without work`,
      trader: owner?.id ?? null,
      value: round(cost, 2),
      settlementId: town.settlementId,
      businessId: business.id,
      facts: { cost: round(cost, 2), posts: t.staff, idleAtOpening: idle, fundedBy: owner ? 'trader' : 'town' }
    });
    idle -= t.staff;
    opened += 1;
  }
  return {
    society: { ...society, businesses },
    econ: { ...econ, businessSeq: seq, opened: econ.opened + opened, closed: econ.closed + closed.length },
    traders: traders.map((t) => byId.get(t.id) as Trader),
    incidents,
    changed: opened > 0 || closed.length > 0
  };
}
