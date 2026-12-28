import { describe, expect, it } from 'vitest';
import { completeLine, mention } from '../scripts/lib/lines.ts';
import { Graph } from '../scripts/lib/graph.ts';
import { parseTime, routeColors, serviceDays, type Feed, type Trip } from '../scripts/lib/gtfs.ts';
import { readPage, timetablesOf } from '../scripts/lib/timetables.ts';
import { buildTrains, categorize, trainLabel } from '../scripts/lib/trains.ts';
import { addTypes, type TypeTables } from '../scripts/lib/types.ts';
import { dayNumber, isoDay, runsOn, toMask, weekday } from '../src/shared/days.ts';

describe('days', () => {
  it('knows weekdays', () => {
    expect(weekday(dayNumber('2026-12-28'))).toBe(0);
    expect(weekday(dayNumber('2027-01-03'))).toBe(6);
    expect(isoDay(dayNumber('2027-02-28') + 1)).toBe('2027-03-01');
  });
  it('round-trips a mask that does not end on a digit', () => {
    const days = Uint8Array.from([1, 0, 0, 1, 1, 0]);
    const mask = toMask(days);
    expect([...days].map((_, i) => runsOn(mask, i))).toEqual([true, false, false, true, true, false]);
    expect(runsOn(mask, -1)).toBe(false);
    expect(runsOn(mask, 99)).toBe(false);
  });
  it('applies weekdays only between the start and end date', () => {
    const row = {
      monday: '1', tuesday: '0', wednesday: '0', thursday: '0', friday: '0', saturday: '0', sunday: '1',
      start_date: '20261228', end_date: '20270103',
    };
    const days = serviceDays(row, dayNumber('2026-12-27'), 12);
    expect([...days]).toEqual([0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0]);
  });
});

describe('GTFS', () => {
  it('reads route colours', () => {
    expect(routeColors({ route_color: 'FECC00', route_text_color: '000000' })).toEqual(['#fecc00', '#000000']);
    expect(routeColors({ route_color: '', route_text_color: '' })).toBeUndefined();
  });
  it('reads times past midnight', () => {
    expect(parseTime('25:10:30')).toBe(1510.5);
  });
  it('names and sorts trains', () => {
    expect(trainLabel({ shortName: 'IR87', longName: 'AGRIA' })).toBe('IR87 AGRIA');
    const type = (shortName: string, longName: string, skips = 0, bus = false) =>
      categorize({ shortName, longName, bus }, skips);
    expect(type('', 'IC 829 SOMOGY')).toBe(0);
    expect(type('', '9600 HELIKON')).toBe(0);
    expect(type('', 'IR 9600 HELIKON')).toBe(0);
    expect(type('Z50', '')).toBe(1);
    expect(type('S50', '')).toBe(2);
    expect(type('', 'S 19711 VÍZIPÓK')).toBe(1);
    expect(type('', 'Ex 846 TÓPART')).toBe(0);
    expect(type('', 'VESz 7810', 0.6)).toBe(2);
    expect(type('', '9166', 0.6)).toBe(1);
    expect(type('', '9166', 0.1)).toBe(2);
    expect(type('', 'Pótló 37527', 0, true)).toBe(3);
  });
});

/** Four stations about 7.6 km apart on a straight line, with a siding that doubles back at C. */
function world() {
  const stop = (id: string, lon: number, lat = 47) => ({ id, name: id, lat, lon });
  const stops = new Map(
    [stop('A', 19), stop('B', 19.1), stop('C', 19.2), stop('D', 19.3), stop('Beside', 19.15, 47.0005)].map(
      (s) => [s.id, s],
    ),
  );
  const osm = {
    fetched: '',
    attribution: '',
    lines: [{ id: 1, ref: '1', name: '1: A–D', operator: '', ways: [10, 11] }],
    ways: {
      10: [[18.99, 47], [19.05, 47], [19.2, 47]],
      11: [[19.2, 47], [19.31, 47]],
    } as Record<string, [number, number][]>,
  };
  return { stops, graph: new Graph(osm, stops.values(), osm.lines) };
}

const trip = (id: string, service: string, stops: [string, number][]): Trip => ({
  id, service, agency: '', shortName: 'S1', longName: '', bus: false, headsign: '', shape: '',
  stops: stops.map(([stop, m]) => ({ stop, arr: m, dep: m, request: false })),
});

describe('routing', () => {
  it('finds the stations on the way, in order', () => {
    const route = world().graph.route('D', 'A')!;
    expect(route.stations.map((s) => s.stop).filter((s) => s !== 'Beside')).toEqual(['D', 'C', 'B', 'A']);
    expect(route.km).toBeCloseTo(22.75, 1);
  });
  it('measures a line from end to end', () => {
    const stations = world().graph.along(1)!.stations.map((s) => s.stop).filter((s) => s !== 'Beside');
    expect([stations, stations.toReversed()]).toContainEqual(['A', 'B', 'C', 'D']);
  });
});

describe('trains', () => {
  const { stops, graph } = world();
  const feed = (trips: Trip[]): Feed => ({
    version: '', firstDay: 0, lastDay: 3, stops, trips, shapes: new Map(),
    services: new Map([['x', Uint8Array.from([1, 0, 0, 0])], ['y', Uint8Array.from([0, 0, 1, 0])]]),
  });
  const all: [string, number][] = [['A', 600], ['B', 610], ['C', 620], ['D', 630]];

  it('merges trips that differ only in their running days', () => {
    const { trains } = buildTrains(feed([trip('1', 'x', all), trip('2', 'y', all)]), graph, new Map());
    expect(trains).toHaveLength(1);
    expect([...trains[0].days]).toEqual([1, 0, 1, 0]);
  });
  it('adds stations a train runs through, but not ones its own trains never use', () => {
    const { trains, stats } = buildTrains(
      feed([trip('1', 'x', all), trip('2', 'x', [['A', 700], ['D', 720]])]), graph, new Map(),
    );
    const fast = trains.find((t) => t.t.includes(0))!;
    expect(fast.stations).toEqual(['A', 'B', 'C', 'D']);
    expect(fast.t).toEqual([[700, 700], 0, 0, [720, 720]]);
    expect(stats.unrouted.size).toBe(0);
  });
});

describe('completeLine', () => {
  const names = ['Hatvan', 'Jászfényszaru', 'Jászberény', 'Újszász'];
  it('adds the station a line is named after', () => {
    const line = { name: 'Hatvan–Újszász', stations: [1, 2, 3], km: [0, 11, 40] };
    const links = new Map([['0-1', 10], ['1-2', 11], ['2-3', 29]]);
    const neighbours = new Map([[0, [1]], [1, [0, 2]], [2, [1, 3]], [3, [2]]]);
    expect(completeLine(line, links, neighbours, (i) => names[i], () => 1, null)).toBe(true);
    expect(line.stations).toEqual([0, 1, 2, 3]);
    expect(line.km).toEqual([0, 10, 21, 50]);
  });
  it('matches by town', () => {
    expect(mention('Budapest–Pécs', 'Budapest-Déli')).toBe(0);
    expect(mention('Budapest–Pécs', 'Dombóvár')).toBe(-1);
  });
});

describe('printed timetables', () => {
  const link = (file: string, text: string) =>
    `<td><a href="https://www.mavcsoport.hu/sites/default/files/${file}.pdf" type="application/pdf; length=1" title="x">${text}</a></td>`;
  const listed = readPage(
    [
      link('book', '2026-2027. évi belföldi vasúti közszolgáltatási menetrend – Érvényes: 2026. december 13-tól 2027. december 11-ig.'),
      link('30a_tel', '30a vonal: Budapest — Székesfehérvár | Érvényes: 2027. április 25-ig és 2027. szeptember 20-tól.'),
      link('30', '30-as vonal: [Budapest —] Székesfehérvár — Nagykanizsa | Érvényes:  2027. június 19-től 2027. augusztus 29-ig.'),
      link('45-46', '45-ös vonal: Székesfehérvár — Sárbogárd / 46-os vonal: Sárbogárd — Baja | Érvényes: 2026. december 13-tól.'),
      link('131', '131A — 131-es vonal (TramTrain): Szeged — Hódmezővásárhely | Érvényes: 2026. december 13-tól.'),
      link('10', '10-es vonal Győr — Celldömölk | Érvényes: 2026. december 13-tól.'),
      link('statement', 'Akadálymentesítési nyilatkozat'),
      '<a href="https://example.com/1.pdf">1-es vonal: X | Érvényes: 2026. december 13-tól.</a>',
    ].join('\n'),
  );
  it('reads the lines of each', () => {
    expect(listed.map((l) => l.refs)).toEqual([[], ['30a'], ['30'], ['45', '46'], ['131a', '131'], ['10']]);
  });
  it('reads the validity, open ends included', () => {
    expect(listed[1].days).toEqual([['2026-12-13', '2027-04-25'], ['2027-09-20', '2027-12-11']]);
    expect(listed[2].days).toEqual([['2027-06-19', '2027-08-29']]);
  });
  it('finds those of a line', () => {
    const labels = (ref: string, ...known: string[]) =>
      timetablesOf(ref, listed, new Set([ref.toLowerCase(), ...known])).map((l) => l.label);
    expect(labels('30')).toEqual(['30a', '30']);
    expect(labels('30', '30a')).toEqual(['30']);
    expect(labels('46')).toEqual(['45/46']);
    expect(labels('131A')).toEqual(['131A/131']);
    expect(labels('10d')).toEqual(['10']);
    expect(labels('7')).toEqual([]);
  });
});

describe('train types', () => {
  const tables: TypeTables = {
    source: '',
    tables: [
      { days: [['2026-12-13', '2026-12-20']], types: { IC: [182], Sz: [7906] } },
      { days: [['2026-12-15', '2026-12-20']], types: { Ex: [182] } },
    ],
  };
  const typed = (longName: string, extra: Partial<Trip> = {}) => {
    const feed = {
      firstDay: dayNumber('2026-12-12'),
      services: new Map([['daily', new Uint8Array(5).fill(1)]]),
      trips: [{ ...trip('t', 'daily', []), shortName: '', longName, ...extra }],
    } as unknown as Feed;
    addTypes(feed, tables, new Map([['HERNÁD', 'IR']]));
    return feed.trips.map((t) => `${t.longName}: ${feed.services.get(t.service)!.join('')}`);
  };
  it('splits a train that changes type, and goes by name before the timetable starts', () => {
    expect(typed('182 HERNÁD ')).toEqual(['IR 182 HERNÁD: 10000', 'IC 182 HERNÁD: 01100', 'Ex 182 HERNÁD: 00011']);
  });
  it('keeps a train that has one type in one piece', () => {
    expect(typed('7906 ')).toEqual(['Sz 7906: 11111']);
  });
  it('leaves unknown trains, buses and given types alone', () => {
    expect(typed('1 X')).toEqual(['1 X: 11111']);
    expect(typed('EC 182')).toEqual(['EC 182: 11111']);
    expect(typed('182 HERNÁD', { bus: true })).toEqual(['182 HERNÁD: 11111']);
  });
});
