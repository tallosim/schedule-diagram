import { FAST, LONG_DISTANCE, STOPPING } from '../../src/shared/types.ts';
import type { BuiltTrain, TrainStats } from './trains.ts';

const MIN_TRAINS_PER_DAY = 1500;
const MIN_ROUTED = 0.98;

/** Reasons not to publish this build. Empty means it is fine. */
export function problems(
  trains: BuiltTrain[],
  stats: TrainStats,
  firstDay: number,
  lastDay: number,
  today: number,
  linesWithTrains: number,
): string[] {
  const found: string[] = [];
  if (today < firstDay || today > lastDay) found.push('The feed does not cover today.');
  const rail = trains.filter((t) => t.c === LONG_DISTANCE || t.c === FAST || t.c === STOPPING);
  for (const day of [today, today + 1]) {
    const n = rail.filter((t) => t.days[day - firstDay]).length;
    if (n < MIN_TRAINS_PER_DAY) found.push(`Only ${n} trains run on day ${day - today} from today.`);
  }
  const routed = 1 - stats.unrouted.size / Math.max(1, stats.hops);
  if (routed < MIN_ROUTED) found.push(`Only ${(routed * 100).toFixed(1)}% of hops could be routed.`);
  if (linesWithTrains < 80) found.push(`Only ${linesWithTrains} lines have trains.`);
  return found;
}
