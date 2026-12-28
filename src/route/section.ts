import type { Line, Network } from '../shared/types.ts';

/** What the diagram's vertical axis shows: stations in order, and where to find their trains. */
export interface Section {
  stations: number[];
  /** Distance from the first station */
  km: number[];
  files: string[];
}

/** A line, trimmed to the part between two of its stations. */
export function lineSection(line: Line, from?: number, to?: number): Section {
  const at = (station: number | undefined, fallback: number) => {
    const i = station === undefined ? -1 : line.stations.indexOf(station);
    return i < 0 ? fallback : i;
  };
  let a = at(from, 0);
  let b = at(to, line.stations.length - 1);
  if (a === b) [a, b] = [0, line.stations.length - 1];
  const flip = a > b;
  if (flip) [a, b] = [b, a];
  const stations = line.stations.slice(a, b + 1);
  const km = line.km.slice(a, b + 1).map((k) => k - line.km[a]);
  if (flip) {
    const total = km.at(-1)!;
    return { stations: stations.reverse(), km: km.map((k) => total - k).reverse(), files: [line.id] };
  }
  return { stations, km, files: [line.id] };
}

type Edges = Map<number, Leg[]>;
const edgeCache = new WeakMap<Network, Edges>();

function edges(network: Network): Edges {
  let map = edgeCache.get(network);
  if (!map) {
    map = new Map();
    for (const [a, b, km, files, minutes] of network.links) {
      if (!map.has(a)) map.set(a, []);
      if (!map.has(b)) map.set(b, []);
      map.get(a)!.push({ to: b, km, minutes, files });
      map.get(b)!.push({ to: a, km, minutes, files });
    }
    edgeCache.set(network, map);
  }
  return map;
}

/** The fastest way at the pace of fast trains, which follows the main lines. */
function fastest(network: Network, from: number, to: number, avoid: Set<number>): Leg[] | null {
  const map = edges(network);
  const time = new Map([[from, 0]]);
  const prev = new Map<number, Omit<Leg, 'to'> & { from: number }>();
  const open = new Set([from]);
  const done = new Set<number>();
  while (open.size) {
    let at = -1;
    for (const n of open) if (at < 0 || time.get(n)! < time.get(at)!) at = n;
    open.delete(at);
    if (at === to) break;
    done.add(at);
    for (const e of map.get(at) ?? []) {
      if (done.has(e.to) || avoid.has(e.to)) continue;
      const total = time.get(at)! + e.minutes;
      if (total < (time.get(e.to) ?? Infinity)) {
        time.set(e.to, total);
        prev.set(e.to, { from: at, km: e.km, minutes: e.minutes, files: e.files });
        open.add(e.to);
      }
    }
  }
  if (!prev.has(to)) return null;
  const legs: Leg[] = [];
  for (let n = to; n !== from; n = prev.get(n)!.from) legs.push({ ...prev.get(n)!, to: n });
  return legs.reverse();
}

interface Leg {
  to: number;
  km: number;
  minutes: number;
  files: string[];
}

/** The way direct trains take. Where they take several, the fastest that a fair share of them use. */
function direct(network: Network, from: number, to: number, avoid: Set<number>): Leg[] | null {
  const found = new Map<string, { runs: number; legs: Leg[] }>();
  for (const [runs, stations] of network.ways) {
    const [a, b] = [stations.indexOf(from), stations.indexOf(to)];
    if (a < 0 || b < 0) continue;
    const part = a < b ? stations.slice(a, b + 1) : stations.slice(b, a + 1).reverse();
    if (part.some((s) => avoid.has(s))) continue;
    const key = part.join();
    const known = found.get(key);
    if (known) {
      known.runs += runs;
      continue;
    }
    const legs = part.slice(1).map((s, i) => edges(network).get(part[i])!.find((e) => e.to === s)!);
    found.set(key, { runs, legs });
  }
  const all = [...found.values()];
  const most = Math.max(...all.map((w) => w.runs));
  const time = (legs: Leg[]) => legs.reduce((sum, l) => sum + l.minutes, 0);
  const usual = all.filter((w) => w.runs >= most * 0.2).sort((a, b) => time(a.legs) - time(b.legs));
  return usual[0]?.legs ?? null;
}

/** The way through all the given stations, in order. Null if there is none. */
export function routeSection(network: Network, points: number[]): Section | null {
  if (points.length < 2) return null;
  const stations = [points[0]];
  const km = [0];
  const files = new Set<string>();
  for (let i = 1; i < points.length; i++) {
    if (points[i] === points[i - 1]) return null;
    // A station can have one place on the axis only, so later legs may not revisit earlier ones.
    const avoid = new Set([...stations.slice(0, -1), ...points.slice(i + 1)]);
    const [from, to] = [points[i - 1], points[i]];
    const legs = direct(network, from, to, avoid) ?? fastest(network, from, to, avoid);
    if (!legs) return null;
    for (const leg of legs) {
      stations.push(leg.to);
      km.push(km.at(-1)! + leg.km);
      leg.files.forEach((f) => files.add(f));
    }
  }
  return { stations, km, files: [...files] };
}
