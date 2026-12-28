/**
 * Downloads MÁV's timetable feed. The login comes from the environment only:
 * MAV_GTFS_USER and MAV_GTFS_PASSWORD, which are repository secrets on GitHub.
 */
import { mkdir, rename, writeFile } from 'node:fs/promises';

const URL = 'https://www.mavcsoport.hu/gtfs/gtfsMavMenetrend.zip';
const OUT = 'data/gtfs/gtfsMavMenetrend.zip';
const ATTEMPTS = 4;

const { MAV_GTFS_USER: user, MAV_GTFS_PASSWORD: password } = process.env;
if (!user || !password) {
  console.error('Set MAV_GTFS_USER and MAV_GTFS_PASSWORD to download the timetable.');
  process.exit(1);
}

class Refused extends Error {}

async function download(): Promise<Uint8Array> {
  const res = await fetch(URL, {
    headers: {
      Authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`,
      'User-Agent': 'GitHub Actions',
    },
    signal: AbortSignal.timeout(180_000),
  });
  if (res.status === 401 || res.status === 403) {
    throw new Refused(`MÁV refused the login (HTTP ${res.status}). Check the two secrets.`);
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = new Uint8Array(await res.arrayBuffer());
  // An error page sent with status 200 is not a timetable.
  if (data[0] !== 0x50 || data[1] !== 0x4b) throw new Error('The answer is not a zip file');
  return data;
}

for (let attempt = 1; ; attempt++) {
  try {
    const data = await download();
    await mkdir('data/gtfs', { recursive: true });
    await writeFile(`${OUT}.part`, data);
    await rename(`${OUT}.part`, OUT);
    console.log(`Saved ${OUT} (${(data.length / 1e6).toFixed(1)} MB)`);
    break;
  } catch (error) {
    console.error(`Attempt ${attempt}: ${error instanceof Error ? error.message : error}`);
    if (error instanceof Refused || attempt === ATTEMPTS) process.exit(1);
    await new Promise((resolve) => setTimeout(resolve, attempt * 20_000));
  }
}
