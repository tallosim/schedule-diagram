# Menetrendábra

Time–distance diagrams (*menetrendábra*) for Hungarian railway lines. Pick a line on the map, or any two stations, and see every passenger train of the day as a line: time runs across, stations run down the side.

The site is static. A scheduled GitHub Action downloads MÁV's timetable every night, turns it into small JSON files and publishes the result on GitHub Pages. There is no server and no database.

## Set it up on GitHub

1. Create a repository and push this folder to its `main` branch.
2. **Settings → Pages → Source:** choose *GitHub Actions*.
3. **Settings → Secrets and variables → Actions:** add `MAV_GTFS_USER` and `MAV_GTFS_PASSWORD`, the login you received from MÁV.
4. **Settings → Actions → General:** tick *Allow GitHub Actions to create and approve pull requests*. Only the monthly refresh of the railway lines needs this.
5. Run **Actions → Build and deploy** once by hand.

GitHub pauses scheduled workflows in public repositories after 60 days without activity. Merging the monthly pull request normally prevents that.

## Run it locally

You need Node.js 24 or newer.

```bash
npm install
```

Build the data from a timetable file you have downloaded:

```bash
npm run data:build -- ~/Downloads/gtfsMavMenetrend.zip
```

Or set the two `MAV_GTFS_…` variables in your shell, then run `npm run data:gtfs` and `npm run data:build`. Start the site with:

```bash
npm run dev
```

| Command | What it does |
|---|---|
| `npm test` | Unit tests |
| `npm run build` | Type check and production build into `dist/` |
| `npm run data:gtfs` | Downloads the timetable into `data/gtfs/` |
| `npm run data:build` | Writes `public/data/`. `VERBOSE=1` prints every line with its stations |
| `npm run data:osm` | Downloads the railway lines again into `data/osm/` |

## Where the data comes from

| Source | Used for | Refreshed |
|---|---|---|
| [MÁV GTFS](https://www.mavcsoport.hu/gtfs/gtfsMavMenetrend.zip), login required | Trains, times, running days, stations | Every night |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) through Overpass | Line numbers, names and tracks | Monthly, as a pull request |
| [OpenFreeMap](https://openfreemap.org) | Background map | Live |
| [MÁV's timetable guide](https://www.mavcsoport.hu/sites/default/files/upload/page/utmutato_es_kozlekedesi_naptar_a_2026-2027._evi_belfoldi_menetrendhez_v1118.pdf) | Train type badges, request stop sign | Fixed |

MÁV's feed does not say which line a train runs on. The build puts every pair of consecutive stops on the OpenStreetMap track network, finds the stations in between, and works out the lines from that. `data/overrides.json` holds the few manual corrections.

The build stops without publishing if the feed does not cover today, if there are too few trains, or if under 98% of the stop pairs can be placed on the tracks. The last good site then stays online.

## Limits

- Passenger trains only. The feed has no freight trains, delays or cancellations.
- Passing times at stations where a train does not stop are estimates, spread by distance.
- Distances are measured along the track in OpenStreetMap and can differ a little from the official kilometres.
- Badges appear only where the feed gives the train type. Many trains, such as *9601 HELIKON*, come with a number only.
- S, Z and G trains have a line code but no train number.

## Licences

- `data/osm/` is derived from OpenStreetMap, © OpenStreetMap contributors, under the [ODbL](https://opendatacommons.org/licenses/odbl/). The credit on the site has to stay.
- The timetable and the badges belong to MÁV.
