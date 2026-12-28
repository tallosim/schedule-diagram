/**
 * Lists MÁV's printed timetables (PDF) with their lines and validity. The file names change with
 * every correction, so the links are read from the page every night. No login is needed.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { readPage } from './lib/timetables.ts';

/** Has a new address every December */
const PAGE =
  'https://www.mavcsoport.hu/mav-szemelyszallitas/belfoldi-utazas/2026-2027-evi-belfoldi-kozszolgaltatasi-menetrend';
const OUT = 'data/gtfs/timetables.json';

const res = await fetch(PAGE, {
  headers: { 'User-Agent': 'menetrendabra/0.1' },
  signal: AbortSignal.timeout(60_000),
});
if (!res.ok) throw new Error(`HTTP ${res.status}`);
const listed = readPage(await res.text());
if (listed.length < 60) throw new Error(`Only ${listed.length} timetables found, the page may have changed`);
await mkdir('data/gtfs', { recursive: true });
await writeFile(OUT, `${JSON.stringify(listed, null, 1)}\n`);
console.log(`${OUT}: ${listed.length} timetables`);
