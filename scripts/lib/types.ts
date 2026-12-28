import { dayNumber } from '../../src/shared/days.ts';
import type { Feed, Trip } from './gtfs.ts';

/** Train types by number, from MÁV's printed timetable. A later table overrides an earlier one. */
export interface TypeTables {
  source: string;
  tables: { days: [from: string, to: string][]; types: Record<string, number[]> }[];
}

/**
 * The feed leaves the type off many trains: "182 HERNÁD". This completes their names: "IC 182 HERNÁD".
 * Some change type with the season, such as TÓPART, an IC that is an express in summer. Those become
 * one trip for each type. `names` has those that were different, or had another number, before the printed timetable.
 */
export function addTypes(feed: Feed, { tables }: TypeTables, names: Map<string, string>) {
  const lookup = tables.map(({ days, types }) => ({
    days: days.map(([from, to]) => [dayNumber(from), dayNumber(to)]),
    byNumber: new Map(Object.entries(types).flatMap(([type, list]) => list.map((n) => [n, type]))),
  }));
  const [first] = lookup;
  const typeOn = (day: number, number: number, name: string): string => {
    const valid = lookup.filter((t) => t.days.some(([from, to]) => day >= from && day <= to));
    if (valid.length) return valid.findLast((t) => t.byNumber.has(number))?.byNumber.get(number) ?? '';
    // Nearly all numbers kept their type from the timetable before.
    return names.get(name) ?? first?.byNumber.get(number) ?? '';
  };
  feed.trips = feed.trips.flatMap((trip): Trip[] => {
    const longName = trip.longName.replace(/\s+/g, ' ').trim();
    const [, number, name = ''] = /^(\d+)(?: (.+))?$/.exec(longName) ?? [];
    const days = feed.services.get(trip.service);
    if (trip.bus || trip.shortName || !number || !days) return [trip];
    const byType = new Map<string, Uint8Array>();
    days.forEach((on, i) => {
      if (!on) return;
      const type = typeOn(feed.firstDay + i, Number(number), name);
      if (!byType.has(type)) byType.set(type, new Uint8Array(days.length));
      byType.get(type)![i] = 1;
    });
    return [...byType].map(([type, some]) => {
      const service = byType.size > 1 ? `${trip.service}|${type}` : trip.service;
      if (byType.size > 1) feed.services.set(`${trip.service}|${type}`, some);
      return { ...trip, service, longName: type ? `${type} ${longName}` : trip.longName };
    });
  });
}
