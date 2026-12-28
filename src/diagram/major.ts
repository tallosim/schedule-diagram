import type { Section } from '../route/section.ts';
import { BUS, type Network } from '../shared/types.ts';
import type { Run } from './runs.ts';

const junctions = new WeakMap<Network, Set<number>>();

/** Stations from where trains go in more than two directions. */
function junctionsOf(network: Network): Set<number> {
  let found = junctions.get(network);
  if (!found) {
    const next = network.stations.map(() => new Set<number>());
    for (const [a, b] of network.links) {
      next[a].add(b);
      next[b].add(a);
    }
    found = new Set(next.flatMap((n, station) => (n.size > 2 ? [station] : [])));
    junctions.set(network, found);
  }
  return found;
}

/** The stations of the section where lines branch off, or where one of the trains starts or ends. */
export function majorStations(network: Network, section: Section, runs: Run[]): Set<number> {
  const branching = junctionsOf(network);
  const ends = new Set<number>();
  for (const { train, path } of runs) {
    if (train.c === BUS) continue;
    ends.add(path.s[0]);
    ends.add(path.s.at(-1)!);
  }
  return new Set(section.stations.filter((s) => branching.has(s) || ends.has(s)));
}
