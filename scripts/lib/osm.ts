/** The trimmed OpenStreetMap snapshot kept in data/osm/network.json. */
import type { LonLat } from '../../src/shared/geo.ts';

export type { LonLat };

export interface OsmLine {
  id: number;
  ref: string;
  name: string;
  operator: string;
  ways: number[];
}

export interface OsmSnapshot {
  fetched: string;
  attribution: string;
  lines: OsmLine[];
  /** Way id -> geometry. Shared OSM nodes have identical coordinates, which is how ways connect. */
  ways: Record<string, LonLat[]>;
}
