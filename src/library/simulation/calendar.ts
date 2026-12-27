import type { Settings } from '../world/types';
import type { CalendarDate } from './types';

const two = (value: number): string => String(value).padStart(2, '0');

/** Day 0 is the first day of the start year. */
export function dateFor(day: number, startYear: number, calendar: Settings): CalendarDate {
  const perMonth = calendar.daysPerMonth;
  const perYear = perMonth * calendar.monthsPerYear;
  const year = startYear + Math.floor(day / perYear);
  const ofYear = ((day % perYear) + perYear) % perYear;
  const month = Math.floor(ofYear / perMonth) + 1;
  const dayOfMonth = (ofYear % perMonth) + 1;
  return { day, year, month, dayOfMonth, label: `${year}-${two(month)}-${two(dayOfMonth)}` };
}

/** How long ago, as people say it. */
export function ago(days: number, calendar: Settings): string {
  if (days < 2) return days === 1 ? 'yesterday' : 'today';
  const month = calendar.daysPerMonth;
  const [length, unit] = ([[month * calendar.monthsPerYear, 'year'], [month, 'month'], [1, 'day']] as const).find(([l]) => days >= l) ?? [1, 'day'];
  const count = Math.floor(days / length);
  return `${count} ${unit}${count > 1 ? 's' : ''} ago`;
}
