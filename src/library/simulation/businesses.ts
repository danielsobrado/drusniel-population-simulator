/**
 * Businesses by the number of hands in a town and by what the map says about it. A mine or a workshop for some
 * good exists only where the map records that good; a sector without any gives its share of work to the farms.
 */
import { round, sumOf } from '../numeric/python';
import type { Settings, TownRecord } from '../world/types';
import type { Business } from './types';

export const SECTORS = ['agriculture', 'extraction', 'crafts', 'trade', 'services', 'security'] as const;

function allowed(requires: string | null | undefined, town: TownRecord): boolean {
  if (requires == null) return true;
  if (requires === 'marketCenter') return town.economy.marketCenter;
  if (requires === 'walls') return town.civicFeatures.includes('walls') || town.civicFeatures.includes('citadel');
  return town.civicFeatures.includes(requires);
}

function evidenceGoods(evidence: Settings, town: TownRecord): string[] {
  if (evidence.crafted === 'any') return town.economy.craftedGoods.map((g) => g.name);
  const names: string[] = evidence.extracted ?? [];
  const tags: string[] = evidence.extractedTags ?? [];
  return town.economy.extractedGoods.filter((g) => names.includes(g.name) || g.tags.some((t) => tags.includes(t))).map((g) => g.name);
}

const slug = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

function kindsFor(town: TownRecord, config: Settings): Settings[] {
  const out: Settings[] = [];
  for (const [kind, template] of Object.entries<Settings>(config.businesses)) {
    if (!allowed(template.requires, town)) continue;
    if (template.evidence) {
      for (const good of evidenceGoods(template.evidence, town)) {
        const crafted = kind === 'workshop';
        out.push({
          ...template,
          kind,
          good,
          label: crafted ? `${good} workshop` : template.label,
          weight: config.evidenceWeight,
          evidence: `Azgaar records ${crafted ? 'crafting' : 'extraction of'} ${good}`
        });
      }
    } else {
      out.push({ ...template, kind, good: null, weight: 1, evidence: template.requires ? `Azgaar civic feature: ${template.requires}` : null });
    }
  }
  return out;
}

export function createBusiness(fields: Pick<Business, 'id' | 'settlementId' | 'kind' | 'name' | 'sector' | 'profession' | 'staff' | 'wage'> & Partial<Business>): Business {
  return { good: null, filled: 0, evidence: null, ownerId: null, openedDay: null, idleMonths: 0, ...fields };
}

export function generateBusinesses(town: TownRecord, labour: number, config: Settings): Business[] {
  const shares: Record<string, number> = { ...config.labour.sectorShareByClass[town.class] };
  const kinds = kindsFor(town, config);
  for (const sector of SECTORS) {
    if (sector === 'agriculture' || kinds.some((k) => k.sector === sector)) continue;
    shares.agriculture += shares[sector] ?? 0;
    delete shares[sector];
  }
  const out: Business[] = [];
  for (const sector of SECTORS) {
    const own = kinds.filter((k) => k.sector === sector);
    const weight = sumOf(own, (k) => k.weight);
    for (const k of own) {
      const hands = (labour * (shares[sector] ?? 0) * k.weight) / weight;
      const count = Math.max(k.good || k.requires ? 1 : 0, round(hands / k.staff));
      const key = k.good ? `${k.kind}-${slug(k.good)}` : k.kind;
      for (let n = 1; n <= count; n += 1) {
        out.push(createBusiness({
          id: `business:azgaar-burg:${town.sourceId}:${key}:${n}`,
          settlementId: town.id,
          kind: k.kind,
          name: `${town.name} ${k.label}${count > 1 ? ` ${n}` : ''}`,
          sector,
          profession: k.profession,
          good: k.good,
          staff: k.staff,
          wage: k.wage,
          evidence: k.evidence
        }));
      }
    }
  }
  return out;
}
