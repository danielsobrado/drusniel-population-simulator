import { ESCORTS } from '../economy/escorts';
import { groupBy, sorted } from '../numeric/collections';
import type { Cast, Incident, Participant, SettlementState } from '../simulation/types';

const TRADER_ROLES: Record<string, string> = { raid: 'caravan-master', smuggling: 'smuggler', dismissed: 'dismissed-master', opened: 'investor', closed: 'owner' };

/** Finds the named people behind what the economy reports: the master, the guards who rode along, the outlaws of the road. */
export function linkPeople(incidents: readonly Incident[], cast: Cast, towns: readonly SettlementState[]): Incident[] {
  const holders = new Map(cast.people.filter((p) => p.traderId).map((p) => [p.traderId as string, p.id]));
  const posts = new Set(towns.flatMap((s) => s.society.businesses.filter((b) => b.kind === ESCORTS).map((b) => b.id)));
  const guards = groupBy(cast.people.filter((p) => p.alive && p.businessId && posts.has(p.businessId)), (p) => p.businessId?.split(':')[2]);
  const source = new Map(towns.map((s) => [s.settlementId, String(s.sourceId)]));
  return incidents.map((incident): Incident => {
    const participants: Participant[] = [...(incident.participants ?? [])];
    const holder = incident.trader ? holders.get(incident.trader) : undefined;
    if (holder) participants.push({ personId: holder, role: TRADER_ROLES[incident.kind] ?? 'trader' });
    if (incident.kind === 'raid') {
      const own = sorted((guards.get(source.get(incident.settlementId ?? '')) ?? []).map((p) => p.id));
      participants.push(...own.slice(0, incident.guards ?? 0).map((personId) => ({ personId, role: 'guard' })));
      participants.push(...cast.people.filter((p) => p.alive && p.role === 'outlaw' && p.routeId === incident.routeId).map((p) => ({ personId: p.id, role: 'bandit' })));
    }
    return { ...incident, participants, relatedEntities: [...(incident.relatedEntities ?? []), ...(incident.trader ? [incident.trader] : [])] };
  });
}
