/**
 * Turns the GTFS feed and the OpenStreetMap snapshot into the static files the app loads.
 * Usage: node scripts/build-data.ts [path to gtfsMavMenetrend.zip]
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dayNumber, isoDay, toMask } from '../src/shared/days.ts';
import type { Link, Meta, Network, Path, Train, TrainFile } from '../src/shared/types.ts';
import { distance, simplify } from './lib/geo.ts';
import { Graph } from './lib/graph.ts';
import { readFeed } from './lib/gtfs.ts';
import { buildLines, cleanName, completeLine, finishLine, pairKey as pair, type BuiltLine } from './lib/lines.ts';
import type { LonLat, OsmSnapshot } from './lib/osm.ts';
import { type Listed, timetablesOf } from './lib/timetables.ts';
import { aliases, buildTrains } from './lib/trains.ts';
import { addTypes, type TypeTables } from './lib/types.ts';
import { problems } from './lib/validate.ts';

const OUT = 'public/data';
/** File for trains on connecting track that belongs to no selectable line. */
const OTHER = 'other';
const zip = process.argv[2] ?? process.env.GTFS_FILE ?? 'data/gtfs/gtfsMavMenetrend.zip';

const overrides = JSON.parse(readFileSync('data/overrides.json', 'utf8')) as {
  excludeRelations: Record<string, string>;
  avoidRelations: Record<string, string>;
  /** By type, the names of its trains and how we know: for days before the printed timetable */
  trainTypes: Record<string, Record<string, string>>;
};
const osm = JSON.parse(readFileSync('data/osm/network.json', 'utf8')) as OsmSnapshot;
osm.lines = osm.lines.filter((l) => !(l.id in overrides.excludeRelations));

const feed = readFeed(zip);
const types = new Map(
  Object.entries(overrides.trainTypes).flatMap(([type, names]) => Object.keys(names).map((name) => [name, type])),
);
addTypes(feed, JSON.parse(readFileSync('data/train-types.json', 'utf8')) as TypeTables, types);
const alias = aliases(feed);
const stopName = (id: string) => feed.stops.get(id)!.name;
const graph = new Graph(
  osm,
  feed.stops.values(),
  osm.lines,
  new Set(Object.keys(overrides.avoidRelations).map(Number)),
);
const { trains, stats } = buildTrains(feed, graph, alias);

// Stations: those some train meets, in a stable order.
const used = new Set(trains.flatMap((t) => t.stations));
const stationIds = [...used].sort((a, b) => stopName(a).localeCompare(stopName(b), 'hu'));
const index = new Map(stationIds.map((id, i) => [id, i]));

// Links: every pair of stations that a train meets one after the other.
const linkKm = new Map<string, number>();
for (const t of trains) {
  if (t.c === 3) continue;
  for (let i = 1; i < t.stations.length; i++) {
    const key = pair(index.get(t.stations[i - 1])!, index.get(t.stations[i])!);
    const km = (t.k[i] - t.k[i - 1]) / 100;
    if (km > 0) linkKm.set(key, Math.min(km, linkKm.get(key) ?? Infinity));
  }
}

const neighbours = new Map<number, number[]>();
for (const key of linkKm.keys()) {
  const [a, b] = key.split('-').map(Number);
  neighbours.set(a, [...(neighbours.get(a) ?? []), b]);
  neighbours.set(b, [...(neighbours.get(b) ?? []), a]);
}
const runs = new Map<string, number>();
const count = (key: string) => runs.set(key, (runs.get(key) ?? 0) + 1);
for (const t of trains) {
  if (t.c === 3) continue;
  const s = t.stations.map((id) => index.get(id)!);
  for (let i = 1; i < s.length; i++) {
    count(`${s[i - 1]},${s[i]}`);
    if (i > 1) count(`${s[i - 2]},${s[i - 1]},${s[i]}`);
  }
}
const either = (list: number[]) =>
  (runs.get(list.join()) ?? 0) + (runs.get(list.toReversed().join()) ?? 0);
const through = (inner: number, tip: number, next: number) =>
  either([inner, tip, next]) / Math.max(1, either([inner, tip]));
const stationName = (i: number) => stopName(stationIds[i]);

const drafts: BuiltLine[] = [];
for (const line of buildLines(osm.lines, graph, index)) {
  // Drop stations beside the line that no train links to another station of it.
  const on = new Set(line.stations);
  const keep = line.stations.map((s) => (neighbours.get(s) ?? []).some((n) => on.has(n)));
  line.stations = line.stations.filter((_, i) => keep[i]);
  line.km = line.km.filter((_, i) => keep[i]);
  if (line.stations.length >= 2) drafts.push(line);
}
const linksOf = (line: BuiltLine) => line.stations.slice(1).map((s, i) => pair(line.stations[i], s));
const byName = drafts.filter((l) => completeLine(l, linkKm, neighbours, stationName, through, null));
const claimed = new Set(drafts.flatMap(linksOf));
const byLink = drafts.filter((l) =>
  completeLine(l, linkKm, neighbours, stationName, through, (key) => !claimed.has(key)),
);
for (const line of drafts) {
  if (byName.includes(line) || byLink.includes(line)) {
    line.geometry = line.stations.slice(1).flatMap((s, i) => {
      const route = graph.route(stationIds[line.stations[i]], stationIds[s]);
      return (route?.nodes ?? []).map((n) => graph.coords[n]);
    });
  }
  finishLine(line, stationName);
}
// Short connecting lines that repeat a piece of a longer line add nothing to choose from.
const sequence = (line: BuiltLine) => `,${line.stations.join()},`;
const backwards = (line: BuiltLine) => `,${line.stations.toReversed().join()},`;
const redundant = new Set(
  drafts.filter((a) =>
    drafts.some(
      (b) =>
        b.stations.length > a.stations.length &&
        (sequence(b).includes(sequence(a)) || sequence(b).includes(backwards(a))),
    ),
  ),
);
const candidates = drafts.filter((l) => !redundant.has(l));

const lineLinks = new Map<string, BuiltLine[]>();
for (const line of candidates) {
  for (const key of linksOf(line)) lineLinks.set(key, [...(lineLinks.get(key) ?? []), line]);
}
const trainsOf = new Map<BuiltLine | typeof OTHER, number[]>();
trains.sort((a, b) => (a.t[0] as [number, number])[1] - (b.t[0] as [number, number])[1]);
trains.forEach((t, i) => {
  const on = new Set<BuiltLine | typeof OTHER>();
  for (let j = 1; j < t.stations.length; j++) {
    const key = pair(index.get(t.stations[j - 1])!, index.get(t.stations[j])!);
    for (const line of lineLinks.get(key) ?? [OTHER as typeof OTHER]) on.add(line);
  }
  for (const line of on) trainsOf.set(line, [...(trainsOf.get(line) ?? []), i]);
});

const lines = candidates.filter((l) =>
  (trainsOf.get(l) ?? []).some((i) => trains[i].c !== 3),
);
lines.sort((a, b) => a.ref.localeCompare(b.ref, 'hu', { numeric: true }) || a.relation - b.relation);
const ids = new Set<string>();
for (const line of lines) {
  const base = line.ref.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  let id = base;
  for (let n = 2; ids.has(id); n++) id = `${base}-${n}`;
  ids.add(id);
  line.id = id;
  line.trains = trainsOf.get(line)!.length;
}

const issues = problems(
  trains,
  stats,
  feed.firstDay,
  feed.lastDay,
  dayNumber(new Date().toISOString().slice(0, 10)),
  lines.length,
);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/trains`, { recursive: true });
const write = (name: string, data: unknown) => {
  const text = JSON.stringify(data);
  writeFileSync(`${OUT}/${name}`, text);
  return text.length;
};

function trainFile(list: number[]): TrainFile {
  const paths: Path[] = [];
  const pathIds = new Map<string, number>();
  const days: string[] = [];
  const dayIds = new Map<string, number>();
  const intern = <T,>(value: T, key: string, seen: Map<string, number>, store: T[]) => {
    let at = seen.get(key);
    if (at === undefined) {
      seen.set(key, (at = store.length));
      store.push(value);
    }
    return at;
  };
  const out = list.map((i): Train => {
    const t = trains[i];
    const path: Path = { s: t.stations.map((s) => index.get(s)!), k: t.k };
    const mask = toMask(t.days);
    return {
      id: i,
      label: t.label,
      to: t.to,
      c: t.c,
      agency: t.agency,
      ...(t.color ? { color: t.color } : {}),
      p: intern(path, `${path.s}|${path.k}`, pathIds, paths),
      t: t.t,
      ...(t.r.length ? { r: t.r } : {}),
      d: intern(mask, mask, dayIds, days),
    };
  });
  return { paths, days, trains: out };
}

const sizes: [string, number][] = [];
for (const line of lines) {
  sizes.push([line.id, write(`trains/${line.id}.json`, trainFile(trainsOf.get(line)!))]);
}
sizes.push([OTHER, write(`trains/${OTHER}.json`, trainFile(trainsOf.get(OTHER) ?? []))]);

// How fast each link can be travelled, so that A to B routes follow the main lines.
const paces = new Map<string, number[]>();
for (const t of trains) {
  if (t.c === 3) continue;
  let last = 0;
  for (let i = 1; i < t.stations.length; i++) {
    const [from, to] = [t.t[last], t.t[i]];
    if (from === 0 || to === 0) continue;
    // Times are whole minutes, so short hops need the rounding evened out.
    const pace = (Math.max(0, to[0] - from[1]) + 0.5) / Math.max(0.1, (t.k[i] - t.k[last]) / 100);
    for (let j = last + 1; j <= i; j++) {
      const key = pair(index.get(t.stations[j - 1])!, index.get(t.stations[j])!);
      if (!paces.has(key)) paces.set(key, []);
      paces.get(key)!.push(pace);
    }
    last = i;
  }
}
const minutes = (key: string, km: number) => {
  const all = (paces.get(key) ?? [2]).sort((a, b) => a - b);
  return Math.round(km * all[Math.floor(all.length * 0.2)] * 10) / 10;
};

const kept = new Set(lines);
const links: Link[] = [...linkKm].map(([key, km]) => {
  const [a, b] = key.split('-').map(Number);
  // Files of dropped lines are not written; their trains are on "other" or a kept line.
  const files = (lineLinks.get(key) ?? []).filter((l) => kept.has(l)).map((l) => l.id);
  return [a, b, km, files.length ? files.slice(0, 1) : [OTHER], minutes(key, km)];
});

// Each way once, whichever direction, without those that are only a part of a busier one.
const wayRuns = new Map<string, number>();
for (const t of trains) {
  if (t.c === 3 || new Set(t.stations).size < t.stations.length) continue;
  const way = t.stations.map((s) => index.get(s)!);
  const key = (way[0] < way.at(-1)! ? way : way.toReversed()).join();
  wayRuns.set(key, (wayRuns.get(key) ?? 0) + t.days.reduce((n, d) => n + d, 0));
}
const ways: Network['ways'] = [];
const busier: string[] = [];
for (const [key, runs] of [...wayRuns].sort((a, b) => b[1] - a[1])) {
  const way = key.split(',').map(Number);
  if (busier.some((b) => b.includes(`,${key},`) || b.includes(`,${way.toReversed().join()},`))) continue;
  busier.push(`,${key},`);
  ways.push([runs, way]);
}

// Links to the printed timetables are an extra: without the list the site only lacks them.
const LIST = 'data/gtfs/timetables.json';
const listed: Listed[] = existsSync(LIST) ? JSON.parse(readFileSync(LIST, 'utf8')) : [];
if (!listed.length) console.warn(`No ${LIST}: no links to the printed timetables`);
const known = new Set(lines.map((l) => l.ref.toLowerCase()));
for (const line of lines) {
  const timetables = timetablesOf(line.ref, listed, known);
  if (timetables.length) line.timetables = timetables;
}

const network: Network = {
  stations: stationIds.map((id) => {
    const s = feed.stops.get(id)!;
    return { id, name: s.name, lon: s.lon, lat: s.lat };
  }),
  lines: lines.map(({ relation: _r, geometry: _g, ...line }) => line),
  links,
  ways,
  book: listed.filter((l) => !l.refs.length).map(({ refs: _, ...book }) => book),
};
write('network.json', network);

const round = (line: LonLat[]) =>
  line.map(([x, y]) => [Math.round(x * 1e5) / 1e5, Math.round(y * 1e5) / 1e5]);
const active = new Set([...lines, ...redundant].map((l) => l.relation));
write('lines.geojson', {
  type: 'FeatureCollection',
  features: [
    ...osm.lines
      .filter((l) => !active.has(l.id))
      .map((l) => ({
        type: 'Feature',
        properties: { ref: l.ref, name: cleanName(l.name) },
        geometry: {
          type: 'MultiLineString',
          coordinates: l.ways.map((w) => round(simplify(osm.ways[w], 0.02))),
        },
      })),
    ...lines.map((l) => ({
      type: 'Feature',
      properties: { id: l.id, ref: l.ref, name: l.name },
      geometry: { type: 'LineString', coordinates: round(simplify(l.geometry, 0.02)) },
    })),
  ],
});
const meta: Meta = {
  built: new Date().toISOString(),
  feedVersion: feed.version,
  firstDay: isoDay(feed.firstDay),
  lastDay: isoDay(feed.lastDay),
  osmDate: osm.fetched,
};
write('meta.json', meta);

// Report
console.log(`Feed ${feed.version}: ${feed.trips.length} trips -> ${trains.length} distinct trains`);
console.log(`${lines.length} lines with trains, ${network.stations.length} stations, ${links.length} links, ${ways.length} ways`);
console.log(`Hops: ${stats.hops}, unrouted: ${stats.unrouted.size}`);
for (const [hop, n] of stats.unrouted) console.log(`  unrouted ${hop} (${n} trips)`);
for (const hop of stats.tooFast) console.log(`  too fast ${hop}`);
if (process.env.VERBOSE) {
  for (const [hop, n] of stats.rerouted) console.log(`  by shape ${hop} (${n} trips)`);
  for (const [s, hops] of stats.ignoredVia) {
    console.log(`  beside, not passed: ${stopName(s)} (${[...hops].slice(0, 4).join(', ')})`);
  }
  for (const l of lines) {
    console.log(
      `${l.id} ${l.name} [${l.operator}] ${l.trains} trains: ` +
        l.stations.map((s, i) => `${network.stations[s].name} ${l.km[i]}`).join(', '),
    );
  }
  const straight = links.filter(([a, b, km]) => {
    const [p, q] = [network.stations[a], network.stations[b]];
    return km > 1.6 * distance([p.lon, p.lat], [q.lon, q.lat]) + 2;
  });
  for (const [a, b, km] of straight) {
    console.log(`  winding link ${network.stations[a].name}–${network.stations[b].name} ${km} km`);
  }
  for (const [a, b, km, f] of links.filter((l) => l[3][0] === OTHER)) {
    console.log(`  off-line link ${network.stations[a].name}–${network.stations[b].name} ${km} km ${f}`);
  }
}
sizes.sort((a, b) => b[1] - a[1]);
const total = sizes.reduce((n, s) => n + s[1], 0);
console.log(
  `Train files: ${(total / 1e6).toFixed(1)} MB, largest ${sizes.slice(0, 4).map(([n, s]) => `${n} ${(s / 1e6).toFixed(2)} MB`).join(', ')}`,
);

if (issues.length) {
  rmSync(OUT, { recursive: true, force: true });
  console.error(`Not publishing:\n- ${issues.join('\n- ')}`);
  process.exit(1);
}
