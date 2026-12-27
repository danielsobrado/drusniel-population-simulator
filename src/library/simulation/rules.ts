/**
 * The rules a scenario runs under, kept with it from its start. Changing the configuration later changes only new
 * scenarios: a saved one always goes on under its own rules, and so to the same future.
 */
import { digest } from '../numeric/canonical';
import type { Rules, Settings } from '../world/types';

const OUTCOME_KEYS = ['calendar', 'limits', 'demography', 'migration', 'travel', 'climate', 'people', 'history', 'interventions', 'realism', 'plots'];

/** Only what changes the outcome. */
export function freezeRules(rules: Rules): Rules {
  const own = OUTCOME_KEYS.filter((key) => key in rules.simulation).map((key) => [key, rules.simulation[key]]);
  return { simulation: Object.fromEntries(own), society: rules.society, economy: rules.economy, peoples: rules.peoples };
}

const known = new WeakMap<Rules, Rules>();

/** Rules as the engine reads them: with the length of a year, and what the races add, where people are concerned. */
export function readyRules(rules: Rules): Rules {
  const cached = known.get(rules);
  if (cached) return cached;
  const { calendar, people } = rules.simulation;
  const ready: Rules = {
    ...rules,
    simulation: {
      ...rules.simulation,
      people: {
        ...people,
        ancestries: rules.peoples.ancestries ?? {},
        cultureProfiles: rules.peoples.profiles ?? {},
        daysPerMonth: calendar.daysPerMonth,
        daysPerYear: calendar.daysPerMonth * calendar.monthsPerYear
      }
    }
  };
  known.set(rules, ready);
  known.set(ready, ready);
  return ready;
}

export const rulesFingerprint = (rules: Rules): string => digest(freezeRules(rules));

/** Copy of the settings with some values changed; the paths are like `simulation.demography.birthsPerAdultPerYear`. */
export function withSettings<T extends Settings>(settings: T, changes: Readonly<Record<string, unknown>>): T {
  const copy = { ...settings } as Settings;
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split('.');
    let at: Settings = copy;
    keys.forEach((key, i) => {
      if (i === keys.length - 1) at[key] = value;
      else at = at[key] = Array.isArray(at[key]) ? [...at[key]] : { ...at[key] };
    });
  }
  return copy as T;
}
