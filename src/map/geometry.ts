import { type LonLat, project } from '../shared/geo.ts';
import type { Network } from '../shared/types.ts';
import type { LineShapes } from '../data.ts';
import type { Section } from '../route/section.ts';

/** The part of a line's geometry between the points nearest to a and b. */
export function between(line: LonLat[], a: LonLat, b: LonLat): LonLat[] {
  const locate = (p: LonLat) => {
    let best = { d: Infinity, i: 0, t: 0 };
    for (let i = 0; i + 1 < line.length; i++) {
      const { d, t } = project(p, line[i], line[i + 1]);
      if (d < best.d) best = { d, i, t };
    }
    const [q, r] = [line[best.i], line[best.i + 1]];
    const point: LonLat = [q[0] + (r[0] - q[0]) * best.t, q[1] + (r[1] - q[1]) * best.t];
    return { ...best, point };
  };
  let [from, to] = [locate(a), locate(b)];
  const flip = from.i + from.t > to.i + to.t;
  if (flip) [from, to] = [to, from];
  const part = [from.point, ...line.slice(from.i + 1, to.i + 1), to.point];
  return flip ? part.reverse() : part;
}

/** Map geometry of a section, station pair by station pair. */
export function sectionGeometry(section: Pick<Section, 'stations' | 'files'>, network: Network, shapes: LineShapes): LonLat[] {
  const tracks = new Map<string, LonLat[]>();
  for (const f of shapes.features) {
    if (f.properties.id && f.geometry.type === 'LineString') {
      tracks.set(f.properties.id, f.geometry.coordinates as LonLat[]);
    }
  }
  const point = (s: number): LonLat => [network.stations[s].lon, network.stations[s].lat];
  const lineOfPair = new Map<string, string>();
  for (const line of network.lines) {
    if (!section.files.includes(line.id)) continue;
    for (let i = 1; i < line.stations.length; i++) {
      const [a, b] = [line.stations[i - 1], line.stations[i]];
      lineOfPair.set(`${a}-${b}`, line.id);
      lineOfPair.set(`${b}-${a}`, line.id);
    }
  }
  const out: LonLat[] = [];
  for (let i = 1; i < section.stations.length; i++) {
    const [a, b] = [section.stations[i - 1], section.stations[i]];
    const track = tracks.get(lineOfPair.get(`${a}-${b}`) ?? '');
    out.push(...(track ? between(track, point(a), point(b)) : [point(a), point(b)]));
  }
  return out;
}
