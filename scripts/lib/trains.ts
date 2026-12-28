import { BUS, FAST, LONG_DISTANCE, STOPPING, type Category } from '../../src/shared/types.ts';
import type { Feed, Trip } from './gtfs.ts';
import { distance, Grid } from './geo.ts';
import type { Graph, Passing } from './graph.ts';
import type { LonLat } from './osm.ts';

/** One hop between two stops of a train, with every station it runs through on the way. */
export interface Hop {
  km: number;
  via: Passing[];
  routed: boolean;
}

export interface BuiltTrain {
  label: string;
  to: string;
  c: Category;
  agency: string;
  color?: [line: string, text: string];
  stations: string[];
  /** Units of 10 m from the start */
  k: number[];
  t: ([number, number] | 0)[];
  r: number[];
  days: Uint8Array;
}

export interface TrainStats {
  hops: number;
  unrouted: Map<string, number>;
  tooFast: string[];
  ignoredVia: Map<string, Set<string>>;
  /** Hops where the GTFS shape showed another way than the shortest */
  rerouted: Map<string, number>;
}

/** A shape point this close to a station shows that the train goes past it. */
const EVIDENCE_KM = 0.3;
/** Stations this close together, such as Érd alsó and Érd felső, cannot be told apart by a shape. */
const AMBIGUOUS_KM = 0.8;

/** The stations each GTFS shape goes past, in order. */
function shapeStations(feed: Feed): Map<string, string[]> {
  const grid = new Grid<string>();
  for (const s of feed.stops.values()) grid.add([s.lon, s.lat], [s.lon, s.lat], s.id);
  const nearest = new Map<string, string | null>();
  const at = (p: LonLat): string | null => {
    const key = p.join();
    let found = nearest.get(key);
    if (found === undefined) {
      found = null;
      let best = EVIDENCE_KM;
      for (const id of grid.near(p)) {
        const s = feed.stops.get(id)!;
        const d = distance(p, [s.lon, s.lat]);
        if (d < best) [found, best] = [id, d];
      }
      nearest.set(key, found);
    }
    return found;
  };
  const out = new Map<string, string[]>();
  for (const [id, points] of feed.shapes) {
    out.set(id, points.map(at).filter((s, i, all) => s !== null && s !== all[i - 1]) as string[]);
  }
  return out;
}

/** Stops nearer than this under similar names are one station (rail and tram-train platforms). */
export function aliases(feed: Feed): Map<string, string> {
  const uses = new Map<string, number>();
  for (const t of feed.trips) for (const s of t.stops) uses.set(s.stop, (uses.get(s.stop) ?? 0) + 1);
  const plain = (n: string) => n.replace(/ vasútállomás$/, '').replace(', ', '-');
  const byName = new Map<string, string>();
  for (const s of feed.stops.values()) if (plain(s.name) === s.name) byName.set(s.name, s.id);
  const out = new Map<string, string>();
  for (const s of feed.stops.values()) {
    if (!s.name.endsWith(' vasútállomás')) continue;
    const main = byName.get(plain(s.name));
    if (main && main !== s.id) out.set(s.id, main);
  }
  return out;
}

export function trainLabel(trip: Pick<Trip, 'shortName' | 'longName'>): string {
  return [trip.shortName, trip.longName.replace(/\s+/g, ' ')].filter(Boolean).join(' ');
}

/**
 * `skips` is the share of intermediate stations the train runs through. It decides for trains whose
 * name says nothing about their type, such as GYSEV's plain numbers.
 */
export function categorize(
  trip: Pick<Trip, 'shortName' | 'longName' | 'bus'>,
  skips: number,
): Category {
  if (trip.bus) return BUS;
  if (/^(IC|EC|EN|IR|Ex|Gy|RJ|RJX|NJ)\b/i.test(trip.longName) || /^IR/.test(trip.shortName)) return LONG_DISTANCE;
  if (/^[ZG]\d/.test(trip.shortName) || /^S \d/.test(trip.longName)) return FAST;
  if (trip.shortName || /^(VE)?Sz /.test(trip.longName)) return STOPPING;
  // A number followed by a name, such as "9600 HELIKON", is an express.
  if (/^\d+ \S/.test(trip.longName) && !/BAGOLYVONAT/.test(trip.longName)) return LONG_DISTANCE;
  return skips > 0.25 ? FAST : STOPPING;
}

export function buildTrains(
  feed: Feed,
  graph: Graph,
  alias: Map<string, string>,
): { trains: BuiltTrain[]; stats: TrainStats } {
  const id = (stop: string) => alias.get(stop) ?? stop;
  const name = (stop: string) => feed.stops.get(stop)!.name;
  const stats: TrainStats = {
    hops: 0,
    unrouted: new Map(),
    tooFast: [],
    ignoredVia: new Map(),
    rerouted: new Map(),
  };
  const shapes = shapeStations(feed);
  const apart = (a: string, b: string) => {
    const [p, q] = [feed.stops.get(a)!, feed.stops.get(b)!];
    return distance([p.lon, p.lat], [q.lon, q.lat]);
  };

  // Work on station level: merge platforms of one station, drop consecutive repeats.
  const trips = feed.trips.map((trip) => {
    const stops: Trip['stops'] = [];
    for (const s of trip.stops) {
      const stop = id(s.stop);
      const last = stops.at(-1);
      if (last?.stop === stop) last.dep = s.dep;
      else stops.push({ ...s, stop });
    }
    return { ...trip, stops };
  });

  const hops = new Map<string, Hop>();
  const findHop = (from: string, to: string, via: string[] = []): Hop => {
    const key = [from, ...via, to].join('>');
    let hop = hops.get(key);
    if (hop) return hop;
    hop = { km: 0, routed: true, via: [] };
    const points = [from, ...via, to];
    for (let i = 1; i < points.length; i++) {
      const route = graph.route(points[i - 1], points[i]);
      if (!route) {
        hop.routed = false;
        break;
      }
      for (const v of route.stations.slice(1)) {
        if (v.stop !== to && !alias.has(v.stop)) hop.via.push({ stop: v.stop, km: hop.km + v.km });
      }
      hop.km += route.km;
    }
    hops.set(key, hop);
    return hop;
  };
  /** The shortest way, unless the trip's shape goes past stations that are not on it. */
  const chooseVia = (from: string, to: string, shape: string[] | undefined): string[] => {
    if (!shape) return [];
    const start = shape.indexOf(from);
    const end = shape.indexOf(to, start + 1);
    if (start < 0 || end < 0) return [];
    const shortest = findHop(from, to);
    const via: string[] = [];
    let hop = shortest;
    for (let tries = 0; tries < 3; tries++) {
      const missing = shape.slice(start + 1, end).find(
        (s) =>
          !via.includes(s) &&
          [from, to, ...hop.via.map((v) => v.stop)].every((o) => o !== s && apart(o, s) > AMBIGUOUS_KM),
      );
      if (missing === undefined) break;
      const next = [...via, missing].sort((a, b) => shape.indexOf(a) - shape.indexOf(b));
      const longer = findHop(from, to, next);
      // A big detour means the point is noise, or the train would have to reverse there.
      if (!longer.routed || longer.km > shortest.km * 1.25 + 2) break;
      via.splice(0, via.length, ...next);
      hop = longer;
    }
    return via;
  };

  const minutes = new Map<string, number>();
  const uses = new Map<string, number>();
  const hopKeys = trips.map((trip) => {
    const shape = trip.bus ? undefined : shapes.get(trip.shape);
    return trip.stops.slice(1).map((b, i) => {
      const a = trip.stops[i];
      const via = chooseVia(a.stop, b.stop, shape);
      findHop(a.stop, b.stop, via);
      const key = [a.stop, ...via, b.stop].join('>');
      if (!trip.bus) {
        uses.set(key, (uses.get(key) ?? 0) + 1);
        minutes.set(key, Math.min(minutes.get(key) ?? Infinity, b.arr - a.dep));
        if (via.length) {
          const text = [a.stop, ...via, b.stop].map(name).join(' > ');
          stats.rerouted.set(text, (stats.rerouted.get(text) ?? 0) + 1);
        }
      }
      return key;
    });
  });
  stats.hops = uses.size;

  // A station beside the track is only "passed" if its own trains use that track too.
  const neighbours = new Map<string, Set<string>>();
  const link = (a: string, b: string) => {
    if (!neighbours.has(a)) neighbours.set(a, new Set());
    neighbours.get(a)!.add(b);
  };
  for (const [key, hop] of hops) {
    if (!uses.has(key)) continue;
    const a = key.slice(0, key.indexOf('>'));
    const b = key.slice(key.lastIndexOf('>') + 1);
    link(a, hop.via[0]?.stop ?? b);
    link(b, hop.via.at(-1)?.stop ?? a);
  }
  for (const [key, hop] of hops) {
    const a = key.slice(0, key.indexOf('>'));
    const b = key.slice(key.lastIndexOf('>') + 1);
    const chain = [a, ...hop.via.map((v) => v.stop), b];
    hop.via = hop.via.filter((v, i) => {
      const own = neighbours.get(v.stop);
      const ok = own !== undefined && (own.has(chain[i]) || own.has(chain[i + 2]));
      if (!ok) {
        const list = stats.ignoredVia.get(v.stop) ?? new Set<string>();
        list.add(`${name(a)}>${name(b)}`);
        stats.ignoredVia.set(v.stop, list);
      }
      return ok;
    });
    if (!hop.routed) {
      if (uses.has(key)) stats.unrouted.set(`${name(a)}>${name(b)}`, uses.get(key)!);
    } else if (uses.has(key) && hop.km / Math.max(minutes.get(key)!, 1) > 170 / 60) {
      stats.tooFast.push(`${name(a)}>${name(b)} ${hop.km.toFixed(1)} km in ${minutes.get(key)} min`);
    }
  }

  const merged = new Map<string, BuiltTrain>();
  for (const [n, trip] of trips.entries()) {
    if (trip.stops.length < 2) continue;
    const days = feed.services.get(trip.service);
    if (!days || !days.includes(1)) continue;
    const stations: string[] = [];
    const k: number[] = [];
    const t: BuiltTrain['t'] = [];
    const r: number[] = [];
    let km = 0;
    let passed = 0;
    trip.stops.forEach((s, i) => {
      if (i > 0) {
        const hop = hops.get(hopKeys[n][i - 1])!;
        for (const v of hop.via) {
          stations.push(v.stop);
          k.push(Math.round((km + v.km) * 100));
          t.push(0);
          passed++;
        }
        km += hop.km;
      }
      if (s.request) r.push(stations.length);
      stations.push(s.stop);
      k.push(Math.round(km * 100));
      t.push([Math.round(s.arr * 10) / 10, Math.round(s.dep * 10) / 10]);
    });
    const label = trainLabel(trip);
    const c = categorize(trip, passed / Math.max(1, stations.length - 2));
    const to = trip.headsign || name(stations.at(-1)!);
    const key = JSON.stringify([label, to, c, trip.agency, trip.color, stations, t, r]);
    const same = merged.get(key);
    if (same) days.forEach((d, i) => (same.days[i] |= d));
    else merged.set(key, { label, to, c, agency: trip.agency, color: trip.color, stations, k, t, r, days: days.slice() });
  }
  return { trains: [...merged.values()], stats };
}
