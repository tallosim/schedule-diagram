# Menetrendábra

Time–distance diagrams (*menetrendábra*) for Hungarian railway lines. Pick a line on the map, or any two stations, and see every passenger train of the day as a line: time runs across, stations run down the side.

The site is static. One GitHub Action downloads MÁV's timetable every night. Another turns it into small JSON files, builds the site and publishes it on GitHub Pages. There is no server and no database.

## Set it up on GitHub

1. Create a repository and push this folder to its `main` branch.
2. **Settings → Pages → Source:** choose *GitHub Actions*.
3. **Settings → Secrets and variables → Actions:** add `MAV_GTFS_USER` and `MAV_GTFS_PASSWORD`, the login you received from MÁV.
4. **Settings → Actions → General:** tick *Allow GitHub Actions to create and approve pull requests*. Only the monthly refresh of the railway lines needs this.
5. Run **Actions → Fetch the timetable** once by hand. *Build and deploy* starts by itself when it is done. Until then, *Build and deploy* fails because there is no saved timetable.

## The workflows

| Workflow | Runs | What it does |
|---|---|---|
| Fetch the timetable | Every night | Downloads the timetable and the links to the printed ones, checks that the data builds from them, and saves them in the Actions cache |
| Build and deploy | On every push to `main`, and after each successful fetch | Builds the data and the site from the saved timetable, and publishes them |
| Refresh the railway lines | Monthly | Downloads the OpenStreetMap data, tests it with the saved timetable, and opens a pull request |

Only the first one contacts MÁV. It also lists the links to the printed timetables; if that fails, the last list stays in use. GitHub deletes a cache that nothing has used for 7 days, so after a longer pause run *Fetch the timetable* again by hand.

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
| `npm run data:timetables` | Lists the links to MÁV's printed timetables in `data/gtfs/timetables.json` |
| `npm run data:osm` | Downloads the railway lines again into `data/osm/` |

## Where the data comes from

| Source | Used for | Refreshed |
|---|---|---|
| [MÁV GTFS](https://www.mavcsoport.hu/gtfs/gtfsMavMenetrend.zip), login required | Trains, times, running days, stations | Every night |
| [OpenStreetMap](https://www.openstreetmap.org/copyright) through Overpass | Line numbers, names and tracks | Monthly, as a pull request |
| [OpenFreeMap](https://openfreemap.org) | Background map | Live |
| [MÁV's printed timetables](https://www.mavcsoport.hu/mav-szemelyszallitas/belfoldi-utazas/2026-2027-evi-belfoldi-kozszolgaltatasi-menetrend) | Links to the official timetable of a line | Every night |
| [MÁV's timetable guide](https://www.mavcsoport.hu/sites/default/files/upload/page/utmutato_es_kozlekedesi_naptar_a_2026-2027._evi_belfoldi_menetrendhez_v1118.pdf) | Train type badges, request stop sign | Fixed |

MÁV's feed does not say which line a train runs on. The build puts every pair of consecutive stops on the OpenStreetMap track network, finds the stations in between, and works out the lines from that. `data/overrides.json` holds the few manual corrections

Many trains come without their type: *182 HERNÁD* instead of *IC 182*. `data/train-types.json` adds it by train number, copied from [MÁV's printed timetable](https://www.mavcsoport.hu/sites/default/files/upload/page/2026-2027._evi_belfoldi_vasuti_kozszolgaltatasi_menetrend_v1222.pdf). It is valid until 11 December 2027 and has to be replaced with the next timetable.

The links to the printed timetables follow the chosen date, because some lines have a separate one for each season. If a line has none for the day, the link opens the book of the whole network. The page has a new address every year: change it in `scripts/fetch-timetables.ts`.

The data build stops if the feed does not cover today, if there are too few trains, or if under 98% of the stop pairs can be placed on the tracks. A bad download is then not saved, and the last good site stays online.

## Limits

- Passenger trains only. The feed has no freight trains, delays or cancellations.
- Passing times at stations where a train does not stop are estimates, spread by distance.
- Distances are measured along the track in OpenStreetMap and can differ a little from the official kilometres.
- Badges appear only where the feed or the printed timetable gives the train type.
- S, Z, G, IR85, IR87 and TramTrain routes and replacement buses have the feed's own colours. It gives none for the other trains, all of GYSEV's included, so those are coloured by category.
- S, Z and G trains have a line code but no train number.

## Licences

- `data/osm/` is derived from OpenStreetMap, © OpenStreetMap contributors, under the [ODbL](https://opendatacommons.org/licenses/odbl/). The credit on the site has to stay.
- The timetable and the badges belong to MÁV.
- The typeface is [Public Sans](https://public-sans.digital.gov/), under the SIL Open Font License 1.1.
