import type { Line, Network, Timetable } from './shared/types.ts';

/** MÁV's printed timetables of a line on a day; the book of the whole network if it has none then. */
export function timetablesOn(line: Line, book: Network['book'], date: string): Timetable[] {
  if (!line.timetables) return [];
  const valid = (t: Timetable) => t.days.some(([from, to]) => from <= date && date <= to);
  const own = line.timetables.filter(valid);
  return own.length ? own : (book ?? []).filter(valid);
}
