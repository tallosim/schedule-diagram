import type { FeatureCollection, LineString, MultiLineString } from 'geojson';
import type { Meta, Network, TrainFile } from './shared/types.ts';

export type LineShapes = FeatureCollection<
  LineString | MultiLineString,
  { id?: string; ref: string; name: string }
>;

export interface Base {
  meta: Meta;
  network: Network;
  shapes: LineShapes;
}

async function load<T>(name: string): Promise<T> {
  // The build time in the query makes sure a new deployment is never mixed with cached old files.
  const url = `${import.meta.env.BASE_URL}data/${name}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

let version = '';

export async function loadBase(): Promise<Base> {
  const meta = await load<Meta>(`meta.json?t=${Date.now()}`);
  version = encodeURIComponent(meta.built);
  const [network, shapes] = await Promise.all([
    load<Network>(`network.json?v=${version}`),
    load<LineShapes>(`lines.geojson?v=${version}`),
  ]);
  return { meta, network, shapes };
}

const files = new Map<string, Promise<TrainFile>>();

export function loadTrains(file: string): Promise<TrainFile> {
  let promise = files.get(file);
  if (!promise) {
    promise = load<TrainFile>(`trains/${file}.json?v=${version}`);
    // Let a failed download be tried again.
    promise.catch(() => files.delete(file));
    files.set(file, promise);
  }
  return promise;
}
