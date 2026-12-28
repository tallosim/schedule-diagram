import type { LineShapes } from '../data.ts';
import type { Run } from '../diagram/runs.ts';
import type { LonLat } from '../shared/geo.ts';
import type { Network, Train } from '../shared/types.ts';
import { sectionGeometry } from './geometry.ts';

/** A train's whole journey, also outside the shown section. */
export interface TrainRoute {
  line: LonLat[];
  stops: { station: number; end: boolean }[];
  train: Train;
}

export function trainRoute({ train, path }: Run, network: Network, shapes: LineShapes): TrainRoute {
  const files = new Map<string, string[]>();
  for (const [a, b, , names] of network.links) {
    files.set(`${a}-${b}`, names);
    files.set(`${b}-${a}`, names);
  }
  const used = new Set(path.s.slice(1).flatMap((s, i) => files.get(`${path.s[i]}-${s}`) ?? []));
  const stops = path.s.filter((_, i) => train.t[i] !== 0);
  return {
    line: sectionGeometry({ stations: path.s, files: [...used] }, network, shapes),
    stops: stops.map((station, i) => ({ station, end: i === 0 || i === stops.length - 1 })),
    train,
  };
}
