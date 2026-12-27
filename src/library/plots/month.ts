/**
 * A month of plotting: old plots go on, are found out or come to their deed, and new ones begin. It changes the state
 * before the people's own month, so that whoever is lost is made good as after any other loss.
 */
import { groupBy, sortBy, unique } from '../numeric/collections';
import { round } from '../numeric/python';
import { Random } from '../numeric/random';
import { Month } from '../people/month';
import { Ties } from '../people/relationships';
import { watchfulness } from '../simulation/reckoning';
import type { HistoryEvent, Incident, Participant, Person, ScenarioState, SettlementState } from '../simulation/types';
import type { Rules, Settings } from '../world/types';
import { DEEDS } from './deeds';
import { canPlot, readiness, REASONS, type Scene } from './motives';
import { leaderOf, plotting, type Plot, type PlotStage } from './types';

const full = (p: Person): string => `${p.name} ${p.family}`;
const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

class PlotMonth {
  public readonly incidents: Incident[] = [];
  private people = new Map<string, Person>();
  private ties = new Ties([], 0);
  private readonly config: Settings;
  private readonly day: number;

  public constructor(private state: ScenarioState, private readonly rules: Rules) {
    this.config = rules.simulation.plots;
    this.day = state.date.day;
    this.refresh();
  }

  private refresh(): void {
    const { cast } = this.state;
    this.people = new Map(cast.people.map((p) => [p.id, p]));
    this.ties = new Ties(cast.relationships, cast.relSeq);
  }

  private person(id: string): Person {
    return this.people.get(id) as Person;
  }

  private town(id: string): SettlementState {
    return this.state.settlements.find((s) => s.settlementId === id) as SettlementState;
  }

  private random(plot: Plot, what: string): Random {
    return new Random(`${this.state.seed}:${this.day}:${plot.id}:${what}`);
  }

  private tell(plot: Plot, kind: string, message: string, more: Partial<Incident> = {}): Incident {
    const participants: Participant[] = plot.members.filter((m) => this.people.get(m.personId)?.alive).map((m) => ({ personId: m.personId, role: m.role === 'leader' ? 'ringleader' : 'plotter' }));
    const incident: Incident = {
      kind,
      message,
      settlementId: plot.settlementId,
      participants,
      relatedEntities: [plot.id, plot.target.id],
      facts: { plot: plot.id, plotKind: plot.kind },
      causedBy: plot.origin ? [plot.origin] : [],
      ...more
    };
    this.incidents.push(incident);
    return incident;
  }

  private end(plot: Plot, stage: PlotStage, change: Partial<Plot> = {}): Plot {
    return { ...plot, stage, ended: this.day, ...change };
  }

  public run(): ScenarioState {
    const plots = (this.state.plots ?? []).map((plot) => (plotting(plot) ? this.go(plot) : this.haunt(plot)));
    let seq = this.state.plotSeq ?? 0;
    const busy = new Set(plots.filter(plotting).flatMap((p) => p.members.map((m) => m.personId)));
    const rest = this.config.restMonths * this.rules.simulation.calendar.daysPerMonth;
    for (const plot of plots) if (plot.ended !== null && this.day - plot.ended < rest) for (const m of plot.members) busy.add(m.personId);
    const residents = groupBy(this.people.values(), (p) => p.settlementId);
    for (const town of this.state.settlements) {
      const under = plots.filter((p) => plotting(p) && p.settlementId === town.settlementId);
      if (under.length >= this.config.maxPerTown) continue;
      const begun = this.hatch(town, residents.get(town.settlementId) ?? [], busy, new Set(under.map((p) => `${p.kind}|${p.target.id}`)), seq + 1);
      if (!begun) continue;
      seq += 1;
      plots.push(begun);
    }
    const ended = plots.filter((p) => !plotting(p));
    const forgotten = new Set(sortBy(ended, (p) => p.ended ?? 0).slice(0, Math.max(0, ended.length - this.config.keepEnded)));
    return { ...this.state, plots: plots.filter((p) => !forgotten.has(p)), plotSeq: seq };
  }

  private hatch(town: SettlementState, residents: readonly Person[], busy: ReadonlySet<string>, taken: ReadonlySet<string>, seq: number): Plot | null {
    const { config } = this;
    const { calendar } = this.rules.simulation;
    const scene: Scene = { town, people: this.people, ties: this.ties, trade: this.state.trade, day: this.day, year: calendar.daysPerMonth * calendar.monthsPerYear };
    for (const p of sortBy(residents, (x) => x.id)) {
      const ready = readiness(p);
      if (!canPlot(p) || busy.has(p.id) || ready < config.readiness) continue;
      const options = Object.entries<Settings>(config.kinds).filter(([, row]) => !row.needsRoad || this.state.trade.routes.some((r) => r.settlementId === town.settlementId)).flatMap(([kind, row]) => (row.reasons as string[]).flatMap((reason) => {
        const motive = REASONS[reason]?.(p, scene);
        return motive && !taken.has(`${kind}|${motive.target.id}`) ? [{ kind, row, reason, motive }] : [];
      }));
      if (options.length === 0) continue;
      const random = new Random(`${this.state.seed}:${this.day}:${p.id}:hatch`);
      const chosen = random.weighted(options, options.map((o) => o.motive.strength));
      if (random.random() >= config.hatchPerMonth * chosen.motive.strength * (ready / config.readiness)) continue;
      const plot: Plot = {
        id: `plot:${seq}`,
        kind: chosen.kind,
        settlementId: town.settlementId,
        reason: chosen.reason,
        aim: String(chosen.row.aim).replace('{target}', chosen.motive.target.name),
        target: chosen.motive.target,
        members: [{ personId: p.id, role: 'leader', joined: this.day }],
        witnesses: [],
        stage: chosen.row.people > 1 ? 'gathering' : 'preparing',
        progress: 0,
        suspicion: 0,
        whispers: 0,
        began: this.day,
        origin: null,
        ended: null,
        known: false
      };
      this.tell(plot, 'plot-hatched', `${full(p)} began to plan how to ${plot.aim}`);
      return plot;
    }
    return null;
  }

  /** A month of a plot under way. */
  private go(start: Plot): Plot {
    const row: Settings | undefined = this.config.kinds[start.kind];
    if (!row) return this.end(start, 'abandoned');
    let plot: Plot = { ...start, members: start.members.filter((m) => canPlot(this.person(m.personId)) && this.person(m.personId).settlementId === start.settlementId) };
    if (plot.members.length === 0) return this.end(start, 'abandoned');
    if (!plot.members.some((m) => m.role === 'leader')) {
      plot = { ...plot, members: plot.members.map((m, i) => (i === 0 ? { ...m, role: 'leader' } : m)) };
      this.tell(plot, 'plot-led', `${full(this.person(leaderOf(plot)))} took over the plan to ${plot.aim}`);
    }
    const leader = this.person(leaderOf(plot));
    if (this.pointless(plot)) {
      this.tell(plot, 'plot-abandoned', `${full(leader)} gave up the plan to ${plot.aim}: there was nothing left to be done`);
      return this.end(plot, 'abandoned');
    }
    plot = this.recruit(plot, row);
    const pace = Math.min(1.5, plot.members.length / row.people) / row.months;
    plot = {
      ...plot,
      stage: plot.members.length >= row.people ? 'preparing' : 'gathering',
      progress: round(clamp01(plot.progress + pace * this.random(plot, 'pace').uniform(0.6, 1.4)), 3)
    };
    plot = this.leak(plot);
    if (this.foundOut(plot)) return this.expose(plot, 'exposed');
    const waited = this.day - plot.began > 3 * row.months * this.rules.simulation.calendar.daysPerMonth;
    if (plot.stage === 'preparing' && plot.progress >= 1) return this.strike(plot, row);
    if (waited && this.random(plot, 'heart').random() < 0.25) {
      this.tell(plot, 'plot-abandoned', `${full(leader)} lost heart and gave up the plan to ${plot.aim}`);
      return this.end(plot, 'abandoned');
    }
    return plot;
  }

  private pointless({ target, settlementId }: Plot): boolean {
    if (target.kind === 'person') return !this.people.get(target.id)?.alive || this.person(target.id).settlementId !== settlementId;
    return target.kind === 'business' && !this.town(settlementId).society.businesses.some((b) => b.id === target.id);
  }

  /** Somebody close to a member is sounded out. Whoever declines knows of it from then on. */
  private recruit(plot: Plot, row: Settings): Plot {
    const { recruiting } = this.config;
    const random = this.random(plot, 'recruit');
    if (plot.members.length >= Math.min(row.people, recruiting.most) || random.random() >= recruiting.perMonth) return plot;
    const known = new Set([...plot.members.map((m) => m.personId), ...plot.witnesses, plot.target.id]);
    const busy = new Set((this.state.plots ?? []).filter(plotting).flatMap((p) => p.members.map((m) => m.personId)));
    const trust = new Map<string, number>();
    const consider = (id: string, value: number): void => {
      const p = this.people.get(id);
      if (p && canPlot(p) && p.settlementId === plot.settlementId && !known.has(id) && !busy.has(id)) trust.set(id, Math.max(value, trust.get(id) ?? -1));
    };
    for (const m of plot.members) {
      for (const tie of this.ties.of(m.personId)) if (tie.kind !== 'employer' && tie.kind !== 'rival') consider(tie.a === m.personId ? tie.b : tie.a, tie.trust);
      const own = this.person(m.personId);
      for (const p of this.people.values()) {
        if (p.settlementId === plot.settlementId && p.id !== own.id && ((own.businessId && p.businessId === own.businessId) || (own.role === 'unemployed' && p.role === 'unemployed'))) consider(p.id, 0.15);
      }
    }
    if (trust.size === 0) return plot;
    const names = sortBy(trust.keys(), (id) => id);
    // They ask those they trust, and whom they think likely to agree.
    const asked = this.person(random.weighted(names, names.map((id) => Math.max(0.05, (trust.get(id) ?? 0) + readiness(this.person(id)) - 0.3))));
    const scene: Scene = { town: this.town(plot.settlementId), people: this.people, ties: this.ties, trade: this.state.trade, day: this.day, year: 360 };
    const shares = (row.reasons as string[]).some((reason) => REASONS[reason]?.(asked, scene));
    const { accept } = recruiting;
    const { caution, honesty } = asked.personality;
    const chance = accept.base + accept.trust * (trust.get(asked.id) ?? 0) + accept.dishonesty * (1 - honesty) + accept.reason * Number(shares) + accept.caution * caution;
    const by = this.person(leaderOf(plot));
    if (random.random() < chance) {
      const joined: Plot = { ...plot, members: [...plot.members, { personId: asked.id, role: 'member', joined: this.day }] };
      this.tell(joined, 'plot-joined', `${full(asked)} joined ${full(by)} in the plan to ${plot.aim}`);
      return joined;
    }
    this.tell(plot, 'plot-refused', `${full(asked)} would have no part in the plan of ${full(by)} to ${plot.aim}`, {
      participants: [{ personId: asked.id, role: 'refused' }, { personId: by.id, role: 'ringleader' }]
    });
    return { ...plot, witnesses: [...plot.witnesses, asked.id] };
  }

  /** Something always slips out. */
  private leak(plot: Plot): Plot {
    const { secrecy } = this.config;
    let { suspicion } = plot;
    for (const m of plot.members) suspicion += secrecy.perMember * (0.5 + this.person(m.personId).personality.honesty);
    suspicion += secrecy.perWitness * plot.witnesses.filter((id) => this.people.get(id)?.alive).length;
    const next = { ...plot, suspicion: round(clamp01(suspicion), 3) };
    const [vague, plain] = secrecy.whispers;
    const level = suspicion >= plain ? 2 : suspicion >= vague ? 1 : 0;
    if (level <= plot.whispers) return next;
    const { name } = this.town(plot.settlementId);
    const { label } = this.config.kinds[plot.kind];
    this.tell(next, 'plot-whispered', level === 1 ? `There is talk in ${name} that some are up to no good` : `It is whispered in ${name} that somebody means to ${plot.aim}`, {
      participants: [], // nobody can say who
      relatedEntities: [plot.id],
      facts: { plot: plot.id, plotKind: plot.kind, says: level === 1 ? 'something is afoot' : label },
      importance: 3 + level
    });
    return { ...next, whispers: level };
  }

  private foundOut(plot: Plot): string | null {
    const { secrecy } = this.config;
    const random = this.random(plot, 'watch');
    for (const id of plot.witnesses) {
      const p = this.people.get(id);
      if (p && canPlot(p) && random.random() < secrecy.betray * p.personality.honesty) return id;
    }
    return random.random() < secrecy.exposure * plot.suspicion * watchfulness(this.town(plot.settlementId), this.rules) ? plot.settlementId : null;
  }

  private strike(plot: Plot, row: Settings): Plot {
    const random = this.random(plot, 'deed');
    const town = this.town(plot.settlementId);
    const odds = row.odds + 0.05 * (plot.members.length - row.people) - 0.25 * plot.suspicion * watchfulness(town, this.rules);
    if (random.random() >= odds) return this.expose(plot, 'failed');
    const done = DEEDS[row.deed.kind]?.(this.state, plot, row.deed, this.rules);
    if (!done) {
      this.tell(plot, 'plot-abandoned', `The plan to ${plot.aim} came to nothing`);
      return this.end(plot, 'abandoned');
    }
    const deed = this.tell(plot, 'plot-carried-out', `${full(this.person(leaderOf(plot)))} and those who were in it managed to ${plot.aim}`, { importance: row.importance });
    this.incidents.push(...done.incidents.map((i, n) => (n === 0 ? Object.assign(i, { because: deed, relatedEntities: [...(i.relatedEntities ?? []), plot.id] }) : i)));
    this.state = done.state;
    this.refresh();
    return this.end(plot, 'done');
  }

  /** After the deed, the guards may still find out who did it. */
  private haunt(plot: Plot): Plot {
    const { secrecy } = this.config;
    if (plot.stage !== 'done' || plot.known || plot.ended === null) return plot;
    if (this.day - plot.ended > secrecy.coldMonths * this.rules.simulation.calendar.daysPerMonth) return plot;
    if (!this.foundOut({ ...plot, suspicion: Math.max(0.3, plot.suspicion) })) return plot;
    return { ...this.expose(plot, 'done'), ended: plot.ended };
  }

  /** The members are taken, and hold it against whoever gave them away. The family of whom they killed will not forget. */
  private expose(plot: Plot, stage: PlotStage): Plot {
    const { prison, finedReputation } = this.config;
    const leader = this.person(leaderOf(plot));
    const caught = plot.members.filter((m) => canPlot(this.person(m.personId)));
    const text = stage === 'done' ? `It came out that ${full(leader)} was behind it: the plan had been to ${plot.aim}`
      : stage === 'failed' ? `${full(leader)} tried to ${plot.aim} and was caught in the act`
        : `The guards uncovered a plan of ${full(leader)} to ${plot.aim}`;
    const exposed = this.tell(plot, 'plot-exposed', text, { importance: this.config.kinds[plot.kind]?.importance ?? 4 });
    const m = Month.of(this.state, this.rules);
    const fined = new Set<string>();
    for (const { personId, role } of caught) {
      const p = m.person(personId);
      if (p.role === 'trader') {
        fined.add(p.traderId as string);
        continue;
      }
      m.ties.end(p.id, this.day, ['employer']);
      m.note(p, 'caught', role === 'leader' ? `Imprisoned for planning to ${plot.aim}` : `Imprisoned for a part in the plan to ${plot.aim}`, { related: { because: exposed, relatedEntities: [plot.id] } },
        { role: 'imprisoned', businessId: null, profession: null, idleMonths: 0, releaseDay: this.day + (role === 'leader' ? prison.leader : prison.member) });
    }
    const wronged = plot.target.kind === 'person'
      ? unique([plot.target.id, ...m.ties.parents(plot.target.id), ...m.ties.children(plot.target.id), ...m.ties.siblings(plot.target.id)])
      : plot.witnesses;
    for (const id of wronged) {
      if (!m.alive(id) || id === leader.id || !m.alive(leader.id) || m.ties.linked(id, leader.id, 'rival')) continue;
      const tie = m.ties.add('rival', id, leader.id, this.day, null, { plot: plot.id });
      m.incidents.push({
        kind: 'rivalry',
        message: `${full(this.person(id))} and ${full(leader)} became enemies`,
        settlementId: plot.settlementId,
        participants: [{ personId: id, role: 'rival' }, { personId: leader.id, role: 'rival' }],
        relatedEntities: [plot.id],
        because: exposed,
        ties: [tie.id]
      });
    }
    this.incidents.push(...m.incidents);
    const { trade } = this.state;
    this.state = {
      ...this.state,
      cast: m.result(),
      trade: fined.size === 0 ? trade : {
        ...trade,
        traders: trade.traders.map((t) => (fined.has(t.id) ? { ...t, scorecard: { ...t.scorecard, reputation: Math.max(0, t.scorecard.reputation - finedReputation) } } : t))
      }
    };
    this.refresh();
    return this.end(plot, stage, { known: true });
  }
}

/** Gives new plots the event with which they began. */
export function withPlotOrigins(plots: readonly Plot[] | undefined, events: readonly HistoryEvent[]): readonly Plot[] | undefined {
  if (!plots?.some((p) => p.origin === null)) return plots;
  const began = new Map(events.filter((e) => e.kind === 'plot-hatched').map((e) => [e.facts.plot, e.id]));
  return plots.map((p) => (p.origin === null ? { ...p, origin: began.get(p.id) ?? null } : p));
}

/** The same state comes back where the rules know no plots. */
export function plotsMonth(state: ScenarioState, rules: Rules): { state: ScenarioState; incidents: Incident[] } {
  if (!rules.simulation.plots?.kinds) return { state, incidents: [] };
  const month = new PlotMonth(state, rules);
  return { state: month.run(), incidents: month.incidents };
}
