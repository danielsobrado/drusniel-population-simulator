/**
 * Groups of households of the same make-up, worked out from the ages of a town. Everybody lands in exactly one,
 * and children live only with an adult, so households never make or lose people.
 */
import { ConsistencyError } from '../errors';
import { round, sumOf } from '../numeric/python';
import type { Settings } from '../world/types';
import type { Cohorts, HouseholdGroup } from './types';

const LABELS: Record<string, string> = {
  multigenerational: 'Multigenerational family',
  'couple-with-children': 'Couple with children',
  'single-parent': 'Single parent',
  couple: 'Couple',
  single: 'Single adult',
  'elder-couple': 'Elder couple',
  'elder-single': 'Elder living alone',
  communal: 'Communal household'
};

export function deriveHouseholds({ children, adults, elders }: Cohorts, config: Settings): HouseholdGroup[] {
  const multigen = Math.min(Math.floor(elders * config.multigenerationalElderShare), Math.floor(adults / 2));
  const otherElders = elders - multigen;
  const elderCouples = Math.floor((otherElders * config.elderCoupleShare) / 2);
  const elderSingles = otherElders - 2 * elderCouples;
  let free = adults - 2 * multigen;

  const rearing = children ? Math.ceil(children / config.meanChildrenPerFamily) : 0;
  let families = Math.max(0, rearing - multigen);
  let singleParents = round(families * config.singleParentShare);
  let couplesKids = families - singleParents;
  while (2 * couplesKids + singleParents > free && families > 0) {
    // Too few adults: couples become single parents first, then there are fewer families.
    if (couplesKids > 0) couplesKids -= 1, singleParents += 1;
    else singleParents -= 1;
    families = couplesKids + singleParents;
  }
  free -= 2 * couplesKids + singleParents;

  const carers = multigen + couplesKids + singleParents;
  const kidsMultigen = carers ? Math.floor((children * multigen) / carers) : 0;
  const kidsCouples = carers ? Math.floor((children * couplesKids) / carers) : 0;
  const kidsSingle = carers ? children - kidsMultigen - kidsCouples : 0;
  const orphans = carers ? 0 : children;
  const couples = Math.floor((free * config.adultCoupleShare) / 2);
  const singles = free - 2 * couples;

  const rows: [string, number, number, number, number][] = [
    ['multigenerational', multigen, 2 * multigen, kidsMultigen, multigen],
    ['couple-with-children', couplesKids, 2 * couplesKids, kidsCouples, 0],
    ['single-parent', singleParents, singleParents, kidsSingle, 0],
    ['couple', couples, 2 * couples, 0, 0],
    ['single', singles, singles, 0, 0],
    ['elder-couple', elderCouples, 0, 0, 2 * elderCouples],
    ['elder-single', elderSingles, 0, 0, elderSingles],
    ['communal', orphans ? 1 : 0, 0, orphans, 0]
  ];
  const groups = rows
    .filter(([, households]) => households > 0)
    .map(([kind, households, a, c, e]): HouseholdGroup => ({ kind, label: LABELS[kind], households, adults: a, children: c, elders: e }));
  const whole = sumOf(groups, (g) => g.children) === children && sumOf(groups, (g) => g.adults) === adults && sumOf(groups, (g) => g.elders) === elders;
  if (!whole) throw new ConsistencyError('households lost people');
  return groups;
}
