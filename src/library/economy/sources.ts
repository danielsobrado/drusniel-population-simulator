/** A town's economy as the map records it: what it makes, what it buys for itself, its market, and trade beyond the scenario. */
import { sorted } from '../numeric/collections';
import { round } from '../numeric/python';
import type { Business, ProductionLine } from '../simulation/types';
import type { WorldModel } from '../world/model';
import type { Settings } from '../world/types';

export class MapEconomy {
  private readonly goods: Map<number, Settings>;
  private readonly burgs: Map<number, Settings>;
  public readonly markets: Map<number, Settings>;
  private readonly deals: Settings[];
  private readonly idOf: Map<string, number>;

  public constructor(world: WorldModel) {
    const { pack } = world.document;
    const table = (rows: unknown): Map<number, Settings> =>
      new Map(((rows as Settings[]) ?? []).filter((r) => typeof r === 'object' && r !== null).map((r) => [r.i, r]));
    this.goods = table(pack.goods);
    this.burgs = table(pack.burgs);
    this.markets = table(pack.markets);
    this.deals = (pack.deals ?? []).filter((d: Settings) => d && this.goods.has(d.good));
    this.idOf = new Map([...this.goods].map(([id, good]) => [good.name, id]));
  }

  private name(id: number): string {
    return this.goods.get(id)?.name;
  }

  public burg(sourceId: number): Settings {
    return this.burgs.get(sourceId) ?? {};
  }

  public marketOf(sourceId: number): number | null {
    const { market } = this.burg(sourceId);
    return this.markets.has(market) ? market : null;
  }

  /** In order of first appearance, so that inputs come before what is made of them. */
  public production(sourceId: number, businesses: readonly Business[]): ProductionLine[] {
    const merged = new Map<string, { units: number; inputs: Record<string, number>; recipe: boolean }>();
    for (const entry of this.burg(sourceId).production ?? []) {
      if (!entry || !this.goods.has(entry.goodId)) continue;
      const good = this.name(entry.goodId);
      let line = merged.get(good);
      if (!line) merged.set(good, (line = { units: 0, inputs: {}, recipe: false }));
      line.units += Number(entry.units ?? 0);
      for (const part of entry.recipe ?? []) {
        if (!this.goods.has(part.goodId)) continue;
        const input = this.name(part.goodId);
        line.recipe = true;
        line.inputs[input] = (line.inputs[input] ?? 0) + Number(part.units ?? 0);
      }
    }
    const staffed = new Set(businesses.filter((b) => b.good && ['agriculture', 'extraction'].includes(b.sector)).map((b) => b.good));
    return [...merged].map(([good, line]): ProductionLine => ({
      good,
      source: line.recipe ? 'workshop' : staffed.has(good) ? 'extraction' : 'hinterland',
      units: round(line.units, 4),
      inputs: Object.fromEntries(Object.entries(line.inputs).map(([g, u]) => [g, round(u, 4)])),
      produced: 0,
      limitedBy: null
    }));
  }

  /** What the market sold the town beyond the inputs of its trades. */
  public consumption(sourceId: number, lines: readonly ProductionLine[]): Record<string, number> {
    const bought: Record<string, number> = {};
    for (const d of this.deals) {
      if (d.buyerType !== 'burg' || d.buyer !== sourceId || d.sellerType !== 'market') continue;
      const good = this.name(d.good);
      bought[good] = (bought[good] ?? 0) + d.units;
    }
    for (const line of lines) {
      for (const [good, units] of Object.entries(line.inputs)) bought[good] = (bought[good] ?? 0) - units;
    }
    return Object.fromEntries(sorted(Object.keys(bought)).filter((g) => bought[g] > 1e-3).map((g) => [g, round(bought[g], 4)]));
  }

  /**
   * Supply and demand a month between a market and everybody outside the scenario. The map fills markets with rural
   * goods that no deal records, so what a market sold beyond what it bought counts as supply from outside, and the
   * other way round: with every town trading as recorded, each good then balances.
   */
  public outsideFlows(marketId: number, scoped: ReadonlySet<number>, goods: Iterable<string>): Map<string, [number, number]> {
    const zero = (): [number, number] => [0, 0];
    const sold = new Map(Array.from(goods, (g) => [g, zero()]));
    const bought = new Map(Array.from(sold.keys(), (g) => [g, zero()]));
    for (const d of this.deals) {
      const good = this.name(d.good);
      const out = sold.get(good);
      const into = bought.get(good);
      if (!out || !into) continue;
      if (d.sellerType === 'market' && d.seller === marketId) {
        out[0] += d.units;
        if (d.buyerType === 'market' || !scoped.has(d.buyer)) out[1] += d.units;
      }
      if (d.buyerType === 'market' && d.buyer === marketId) {
        into[0] += d.units;
        if (d.sellerType === 'market' || !scoped.has(d.seller)) into[1] += d.units;
      }
    }
    return new Map(sorted(sold.keys()).map((g) => {
      const [s, b] = [sold.get(g) as [number, number], bought.get(g) as [number, number]];
      return [g, [round(b[1] + Math.max(0, s[0] - b[0]), 4), round(s[1] + Math.max(0, b[0] - s[0]), 4)]];
    }));
  }

  /** Price and stock; goods without a price fall back to their value on the map. */
  public marketGood(marketId: number, good: string): [number, number] {
    const id = this.idOf.get(good) as number;
    const recorded = this.markets.get(marketId)?.goods?.[id] ?? {};
    return [Number(recorded.price || this.goods.get(id)?.value || 1), Number(recorded.stock ?? 0)];
  }

  /** Tax as a share of the worth of what towns sold to the market. */
  public taxRates(marketId: number): Record<string, number> {
    const taxed = new Map<string, [number, number]>();
    for (const d of this.deals) {
      if (d.buyerType !== 'market' || d.buyer !== marketId || d.sellerType !== 'burg') continue;
      const value = d.units * d.price;
      if (!(value > 0)) continue;
      const good = this.name(d.good);
      const row = taxed.get(good) ?? [0, 0];
      taxed.set(good, [row[0] + (d.tax ?? 0), row[1] + value]);
    }
    return Object.fromEntries(sorted(taxed.keys()).map((g) => {
      const [tax, value] = taxed.get(g) as [number, number];
      return [g, round(tax / value, 4)];
    }));
  }

  public cultureOf(sourceId: number): number | null {
    return this.burg(sourceId).culture ?? null;
  }
}
