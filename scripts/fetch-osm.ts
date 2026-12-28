/**
 * Downloads the Hungarian rail network from OpenStreetMap and writes a trimmed snapshot.
 * Run monthly, not nightly: the network changes slowly and Overpass is a shared free service.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import type { LonLat, OsmLine, OsmSnapshot } from './lib/osm.ts';

const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const OUT = 'data/osm/network.json';
const AREA = '[out:json][timeout:170];area["ISO3166-1"="HU"][admin_level=2]->.hu;';

interface Element {
  type: string;
  id: number;
  tags?: Record<string, string>;
  geometry?: ({ lat: number; lon: number } | null)[];
  members?: { type: string; ref: number }[];
}

async function overpass(query: string): Promise<Element[]> {
  let last: unknown;
  for (let attempt = 0; attempt < 4; attempt++) {
    const url = ENDPOINTS[attempt % ENDPOINTS.length];
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'menetrendabra/0.1' },
        body: new URLSearchParams({ data: AREA + query }),
        signal: AbortSignal.timeout(180_000),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const body = (await res.json()) as { elements: Element[]; remark?: string };
      // Overpass reports timeouts as a remark on a 200 response with partial data.
      if (body.remark) throw new Error(body.remark);
      return body.elements;
    } catch (error) {
      last = error;
      console.warn(`${url}: ${error}`);
      await new Promise((resolve) => setTimeout(resolve, 10_000));
    }
  }
  throw new Error(`Overpass failed: ${last}`);
}

const coords = (geometry: Element['geometry']): LonLat[] =>
  (geometry ?? []).filter((p) => p !== null).map((p) => [p.lon, p.lat]);

// Some relations describe dismantled lines, so only member ways that still carry track are kept.
const lineData = await overpass(
  'relation(area.hu)[route=railway][ref]->.r;.r out body;' +
    'way(r.r)[railway~"^(rail|narrow_gauge|light_rail|tram)$"];out geom;',
);
const relations = lineData.filter((e) => e.type === 'relation');
// Station tracks are needed too: at places like Csorna or Mezőtúr trains reach their line over them.
const track = await overpass(
  '(way(area.hu)[railway~"^(rail|narrow_gauge|light_rail)$"][!service];' +
    'way(area.hu)[railway=rail][service~"^(crossover|siding|yard)$"];);out geom;',
);

const ways: Record<string, LonLat[]> = {};
const lines: OsmLine[] = [];
for (const way of [...lineData.filter((e) => e.type === 'way'), ...track]) {
  const line = coords(way.geometry);
  if (line.length >= 2) ways[way.id] = line;
}
for (const rel of relations) {
  const ids = (rel.members ?? []).filter((m) => m.type === 'way' && ways[m.ref]).map((m) => m.ref);
  if (ids.length === 0) continue;
  lines.push({
    id: rel.id,
    ref: rel.tags!.ref,
    name: rel.tags!.name ?? '',
    operator: rel.tags!.operator ?? '',
    ways: ids,
  });
}
if (lines.length < 200 || track.length < 10_000) {
  throw new Error(`Suspiciously small result: ${lines.length} lines, ${track.length} track ways`);
}
lines.sort((a, b) => a.id - b.id);

const snapshot: OsmSnapshot = {
  fetched: new Date().toISOString().slice(0, 10),
  attribution: '© OpenStreetMap contributors, ODbL 1.0',
  lines,
  ways,
};
// One element per line keeps the monthly diff readable.
const list = (items: string[]) => items.join(',\n');
await mkdir('data/osm', { recursive: true });
await writeFile(
  OUT,
  `{"fetched":${JSON.stringify(snapshot.fetched)},"attribution":${JSON.stringify(snapshot.attribution)},\n` +
    `"lines":[\n${list(lines.map((l) => JSON.stringify(l)))}\n],\n` +
    `"ways":{\n${list(Object.keys(ways).map((id) => `"${id}":${JSON.stringify(ways[id])}`))}\n}}\n`,
);
console.log(`${OUT}: ${lines.length} lines, ${Object.keys(ways).length} ways`);
