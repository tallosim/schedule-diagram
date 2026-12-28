import type { Line } from '../../src/shared/types.ts';
import type { Graph } from './graph.ts';
import type { LonLat, OsmLine } from './osm.ts';

export interface BuiltLine extends Line {
  relation: number;
  geometry: LonLat[];
}

const town = (station: string) => station.split(/[-\s]/)[0];

/** Whether a line's name mentions a station, or at least its town. Returns the position or -1. */
export function mention(lineName: string, station: string): number {
  const exact = lineName.indexOf(station);
  return exact >= 0 ? exact : lineName.indexOf(town(station));
}

/** Lines are listed in the direction their name gives. */
function shouldReverse(lineName: string, first: string, last: string): boolean {
  const [a, b] = [mention(lineName, first), mention(lineName, last)];
  if (a >= 0 && b >= 0 && a !== b) return a > b;
  // Only one end is named: it is the start if it opens the name.
  if (a < 0 && b >= 0) return b === 0;
  return a > 0;
}

export const pairKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

/**
 * OSM often ends a line at the junction, so the station it is named after is missing. Complete the
 * line from the station pairs trains really run between. Names decide first; `unclaimed` then allows
 * a pair that no line covers.
 */
export function completeLine(
  line: { name: string; stations: number[]; km: number[] },
  linkKm: Map<string, number>,
  neighbours: Map<number, number[]>,
  stationName: (i: number) => string,
  /** Trains that run inner–tip–next, as a share of those running inner–tip */
  through: (inner: number, tip: number, next: number) => number,
  unclaimed: ((key: string) => boolean) | null,
): boolean {
  const km = (a: number, b: number) => linkKm.get(pairKey(a, b));
  let { stations } = line;
  const has = new Set(stations);
  let changed = false;

  // A station the mapped line cuts past, such as Eger or Ercsi: trains run A–X–B, not A–B.
  for (let i = 1; i < stations.length; i++) {
    const [a, b] = [stations[i - 1], stations[i]];
    const direct = km(a, b);
    const x = (neighbours.get(a) ?? []).find((n) => {
      if (has.has(n) || km(n, b) === undefined) return false;
      if (direct === undefined) return true;
      return through(a, n, b) > 0.5 && km(a, n)! + km(n, b)! < direct * 1.2;
    });
    if (x === undefined) continue;
    stations = [...stations.slice(0, i), x, ...stations.slice(i)];
    has.add(x);
    changed = true;
  }
  for (const end of ['start', 'end'] as const) {
    const tip = end === 'start' ? stations[0] : stations.at(-1)!;
    const inner = end === 'start' ? stations[1] : stations.at(-2)!;
    const options = (neighbours.get(tip) ?? [])
      .filter((n) => !has.has(n))
      .sort((a, b) => through(inner, tip, b) - through(inner, tip, a));
    // The line already ends at a station it is named after.
    if (line.name.split('–').includes(stationName(tip))) continue;
    let next = options.find((n) => line.name.split('–').includes(stationName(n)));
    if (next === undefined) {
      next = options.find((n) => mention(line.name, stationName(n)) >= 0);
    }
    if (next === undefined && unclaimed && mention(line.name, stationName(tip)) < 0) {
      next = options.find((n) => unclaimed(pairKey(tip, n)) && through(inner, tip, n) > 0.5);
    }
    if (next === undefined) continue;
    stations = end === 'start' ? [next, ...stations] : [...stations, next];
    has.add(next);
    changed = true;
  }
  if (!changed) return false;

  const old = new Map(line.stations.map((s, i) => [s, line.km[i]]));
  const distances = [0];
  for (let i = 1; i < stations.length; i++) {
    const [a, b] = [stations[i - 1], stations[i]];
    const known = old.has(a) && old.has(b) ? Math.abs(old.get(b)! - old.get(a)!) : undefined;
    distances.push(distances[i - 1] + (known ?? km(a, b)!));
  }
  line.stations = stations;
  line.km = distances;
  return true;
}

export function buildLines(
  osmLines: OsmLine[],
  graph: Graph,
  stationIndex: Map<string, number>,
): BuiltLine[] {
  const lines: BuiltLine[] = [];
  for (const osm of osmLines) {
    const route = graph.along(osm.id);
    if (!route) continue;
    // Merged platforms and stops without trains have no index.
    const stations = route.stations.filter((s) => stationIndex.has(s.stop));
    if (stations.length < 2) continue;
    lines.push({
      id: '',
      relation: osm.id,
      ref: osm.ref.replace(/\s*\(\d+\)$/, ''),
      name: cleanName(osm.name),
      operator: osm.operator.replaceAll('\u2423', ' ').replaceAll(';', ', '),
      stations: stations.map((s) => stationIndex.get(s.stop)!),
      km: stations.map((s) => s.km - stations[0].km),
      trains: 0,
      geometry: route.nodes.map((n) => graph.coords[n]),
    });
  }
  return lines;
}

/** "30: Budapest-Déli–Murakeresztúr oh." -> "Budapest-Déli–Murakeresztúr" */
export const cleanName = (name: string): string =>
  name
    .replace(/^[\w/() ]+:\s*/, '')
    .replace(/\s*–>?\s*|\s+-\s+|\s*=>\s*/g, '–')
    .replace(/ (oh|eg)\.?$/, '');

/** Final direction and rounding, once the station list is settled. */
export function finishLine(line: BuiltLine, stationName: (i: number) => string) {
  const ends = [line.stations[0], line.stations.at(-1)!].map(stationName);
  line.name ||= ends.join('–');
  if (shouldReverse(line.name, ends[0], ends[1])) {
    const total = line.km.at(-1)!;
    line.stations = line.stations.toReversed();
    line.km = line.km.map((k) => total - k).reverse();
    line.geometry = line.geometry.toReversed();
  }
  line.km = line.km.map((k) => Math.round((k - line.km[0]) * 100) / 100);
}
