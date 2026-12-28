import { readFileSync } from 'node:fs';
import { parse } from 'csv-parse/sync';
import { strFromU8, unzipSync } from 'fflate';
import { dayNumber, weekday } from '../../src/shared/days.ts';

export interface Stop {
  id: string;
  name: string;
  lat: number;
  lon: number;
}

export interface StopTime {
  stop: string;
  /** Minutes after midnight of the service day */
  arr: number;
  dep: number;
  request: boolean;
}

export interface Trip {
  id: string;
  /** Name of the agency */
  agency: string;
  /** Colours of the route: line and text, #rrggbb */
  color?: [line: string, text: string];
  shortName: string;
  longName: string;
  bus: boolean;
  headsign: string;
  service: string;
  shape: string;
  stops: StopTime[];
}

export interface Feed {
  version: string;
  /** Day numbers (days since 1970) */
  firstDay: number;
  lastDay: number;
  stops: Map<string, Stop>;
  trips: Trip[];
  /** service_id -> one byte per day from firstDay */
  services: Map<string, Uint8Array>;
  shapes: Map<string, [lon: number, lat: number][]>;
}

export const parseTime = (hms: string): number => {
  const [h, m, s] = hms.split(':').map(Number);
  return h * 60 + m + (s || 0) / 60;
};

const isoFromGtfs = (d: string) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;

/** The colours of a route. Without a line colour there are none, whatever the text colour says. */
export function routeColors(row: Record<string, string>): [string, string] | undefined {
  const hex = (value = '') => (/^[0-9a-f]{6}$/i.test(value.trim()) ? `#${value.trim().toLowerCase()}` : undefined);
  const line = hex(row.route_color);
  return line === undefined ? undefined : [line, hex(row.route_text_color) ?? '#000000'];
}

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

export function serviceDays(
  row: Record<string, string>,
  firstDay: number,
  count: number,
): Uint8Array {
  const days = new Uint8Array(count);
  const from = Math.max(dayNumber(isoFromGtfs(row.start_date)), firstDay);
  const to = Math.min(dayNumber(isoFromGtfs(row.end_date)), firstDay + count - 1);
  for (let day = from; day <= to; day++) {
    if (row[WEEKDAYS[weekday(day)]] === '1') days[day - firstDay] = 1;
  }
  return days;
}

export function readFeed(zipPath: string): Feed {
  const files = unzipSync(readFileSync(zipPath));
  const table = (name: string, required = true): Record<string, string>[] => {
    if (!files[name]) {
      if (required) throw new Error(`${name} is missing from ${zipPath}`);
      return [];
    }
    return parse(strFromU8(files[name]), { columns: true, bom: true, relax_quotes: true });
  };

  const [info] = table('feed_info.txt');
  const calendar = table('calendar.txt');
  // One extra day in front, so yesterday's overnight trains exist on the first day too.
  const firstDay = Math.min(...calendar.map((c) => dayNumber(isoFromGtfs(c.start_date))));
  const lastDay = Math.max(...calendar.map((c) => dayNumber(isoFromGtfs(c.end_date))));
  const count = lastDay - firstDay + 1;

  const services = new Map<string, Uint8Array>();
  for (const row of calendar) services.set(row.service_id, serviceDays(row, firstDay, count));
  // Not in the feed today, but it is the standard place for exceptions, so honour it if it appears.
  for (const row of table('calendar_dates.txt', false)) {
    const days = services.get(row.service_id) ?? new Uint8Array(count);
    const index = dayNumber(isoFromGtfs(row.date)) - firstDay;
    if (index >= 0 && index < count) days[index] = row.exception_type === '1' ? 1 : 0;
    services.set(row.service_id, days);
  }

  const stops = new Map<string, Stop>();
  for (const s of table('stops.txt')) {
    stops.set(s.stop_id, {
      id: s.stop_id,
      name: s.stop_name.trim(),
      lat: Number(s.stop_lat),
      lon: Number(s.stop_lon),
    });
  }

  const agencies = new Map(table('agency.txt').map((a) => [a.agency_id, a.agency_name.trim()]));
  const routes = new Map(table('routes.txt').map((r) => [r.route_id, r]));
  const trips = new Map<string, Trip & { seq: number[] }>();
  for (const t of table('trips.txt')) {
    const route = routes.get(t.route_id);
    if (!route) throw new Error(`Trip ${t.trip_id} has unknown route ${t.route_id}`);
    trips.set(t.trip_id, {
      id: t.trip_id,
      agency: agencies.get(route.agency_id) ?? '',
      color: routeColors(route),
      shortName: route.route_short_name.trim(),
      longName: route.route_long_name.trim(),
      bus: route.route_type !== '2',
      headsign: t.trip_headsign.trim(),
      service: t.service_id,
      shape: t.shape_id,
      stops: [],
      seq: [],
    });
  }
  for (const row of table('stop_times.txt')) {
    const trip = trips.get(row.trip_id);
    if (!trip) continue;
    trip.stops.push({
      stop: row.stop_id,
      arr: parseTime(row.arrival_time),
      dep: parseTime(row.departure_time),
      request: row.pickup_type === '3' || row.drop_off_type === '3',
    });
    trip.seq.push(Number(row.stop_sequence));
  }
  for (const trip of trips.values()) {
    const order = trip.seq.map((_, i) => i).sort((a, b) => trip.seq[a] - trip.seq[b]);
    trip.stops = order.map((i) => trip.stops[i]);
  }

  const points = new Map<string, [number, number, number][]>();
  for (const row of table('shapes.txt', false)) {
    let list = points.get(row.shape_id);
    if (!list) points.set(row.shape_id, (list = []));
    list.push([Number(row.shape_pt_sequence), Number(row.shape_pt_lon), Number(row.shape_pt_lat)]);
  }
  const shapes = new Map<string, [number, number][]>();
  for (const [id, list] of points) {
    list.sort((a, b) => a[0] - b[0]);
    shapes.set(id, list.map(([, lon, lat]) => [lon, lat]));
  }

  return {
    version: info?.feed_version ?? '',
    firstDay,
    lastDay,
    stops,
    trips: [...trips.values()].filter((t) => t.stops.length >= 2),
    services,
    shapes,
  };
}
