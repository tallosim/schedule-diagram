import { describe, expect, it } from 'vitest';
import { majorStations } from '../src/diagram/major.ts';
import { fullTimes, onSection, runsFor } from '../src/diagram/runs.ts';
import { fullWindow, pan, placeLabels, toT, toX, zoom } from '../src/diagram/scale.ts';
import { edgeOf, lineStyle } from '../src/diagram/colors.ts';
import { trainName } from '../src/diagram/names.ts';
import { between } from '../src/map/geometry.ts';
import { trainRoute } from '../src/map/train.ts';
import { lineSection, routeSection } from '../src/route/section.ts';
import type { Line, Network, Path, Train, TrainFile } from '../src/shared/types.ts';
import { timetablesOn } from '../src/timetables.ts';
import { clock, fold, todayInHungary } from '../src/time.ts';
import { formatView, parseView } from '../src/url.ts';

const train = (t: Train['t'], id = 1): Train => ({ id, label: 'IC 1', to: 'X', c: 0, agency: 'MÁV', p: 0, t, d: 0 });
const line: Line = { id: '30', ref: '30', name: '', operator: '', stations: [0, 1, 2, 3], km: [0, 10, 20, 40], trains: 1 };

describe('sections', () => {
  it('trims a line and starts again from zero', () => {
    expect(lineSection(line, 1, 3)).toMatchObject({ stations: [1, 2, 3], km: [0, 10, 30] });
  });
  it('can run a line backwards', () => {
    expect(lineSection(line, 3, 1)).toMatchObject({ stations: [3, 2, 1], km: [0, 20, 30] });
  });
  it('ignores stations that are not on the line', () => {
    expect(lineSection(line, 99, 2)).toMatchObject({ stations: [0, 1, 2] });
  });

  const network: Network = {
    stations: [], lines: [],
    links: [
      [0, 1, 10, ['a'], 9], [1, 2, 10, ['b'], 9], [0, 3, 11, ['c'], 6], [3, 2, 11, ['c'], 6], [4, 5, 1, ['d'], 1],
    ],
    ways: [],
  };
  it('finds the fastest route, not the shortest, and its files', () => {
    expect(routeSection(network, [0, 2])).toEqual({ stations: [0, 3, 2], km: [0, 11, 22], files: ['c'] });
  });
  it('goes through via stations, across lines', () => {
    expect(routeSection(network, [0, 1, 2])).toEqual({ stations: [0, 1, 2], km: [0, 10, 20], files: ['a', 'b'] });
  });
  it('prefers the way direct trains take', () => {
    expect(routeSection({ ...network, ways: [[50, [2, 1, 0]]] }, [0, 2])!.stations).toEqual([0, 1, 2]);
    // One odd diversion does not count
    expect(routeSection({ ...network, ways: [[50, [0, 3, 2]], [2, [0, 1, 2]]] }, [0, 2])!.stations).toEqual([0, 3, 2]);
  });
  it('says so when there is no route', () => {
    expect(routeSection(network, [0, 5])).toBeNull();
    expect(routeSection(network, [0, 0])).toBeNull();
  });
});

describe('printed timetables', () => {
  const winter = { label: '30', url: 'winter', days: [['2026-12-13', '2027-04-25'], ['2027-09-20', '2027-12-11']] as [string, string][] };
  const book = [{ label: '', url: 'book', days: [['2026-12-13', '2027-12-11']] as [string, string][] }];
  const urls = (date: string, l: Line = { ...line, timetables: [winter] }) => timetablesOn(l, book, date).map((t) => t.url);
  it('follow the date, with the book in the gaps', () => {
    expect(urls('2027-04-25')).toEqual(['winter']);
    expect(urls('2027-04-26')).toEqual(['book']);
    expect(urls('2027-09-20')).toEqual(['winter']);
    expect(urls('2026-12-12')).toEqual([]);
  });
  it('are left out for a line that MÁV prints none for', () => {
    expect(urls('2027-01-01', line)).toEqual([]);
  });
});

describe('trains on a section', () => {
  const path: Path = { s: [0, 1, 2, 3], k: [0, 1000, 2000, 4000] };
  const section = lineSection(line);

  it('spreads run-through times by distance', () => {
    expect(fullTimes(train([[100, 100], 0, 0, [140, 140]]), path)).toEqual([[100, 100], [110, 110], [120, 120], [140, 140]]);
  });
  it('keeps the way round a station that is not on the line', () => {
    const round: Path = { s: [0, 9, 1, 2], k: [0, 500, 1050, 2050] };
    expect(onSection(train([[0, 0], [5, 6], [11, 11], [20, 20]]), round, section)).toHaveLength(1);
  });
  it('breaks the line where a train leaves the section and returns elsewhere', () => {
    const away: Path = { s: [0, 1, 9, 2, 3], k: [0, 1000, 6000, 11000, 13000] };
    const pieces = onSection(train([[0, 0], [10, 10], [60, 60], [110, 110], [130, 130]]), away, section);
    expect(pieces.map((p) => p.map((q) => q.at))).toEqual([[0, 1], [2, 3]]);
  });
  it('does not draw a train on a parallel line of similar length', () => {
    const parallel: Path = { s: [0, 8, 9, 3], k: [0, 1500, 2500, 4100] };
    expect(onSection(train([[0, 0], [15, 15], [25, 25], [41, 41]]), parallel, section)).toEqual([]);
  });
  it('shows last night’s train after midnight', () => {
    const file: TrainFile = { paths: [path], days: ['8'], trains: [train([[1430, 1430], [1440, 1441], [1450, 1450], [1470, 1470]])] };
    const [today] = runsFor([file], section, 0);
    expect(today).toMatchObject({ offset: 0, direction: 1 });
    const [next] = runsFor([file], section, 1);
    expect(next.offset).toBe(-1440);
    expect(next.pieces[0].at(-1)!.arr).toBe(30);
    expect(runsFor([file], section, 2)).toEqual([]);
  });
  it('joins a train that is in several files', () => {
    const file: TrainFile = { paths: [path], days: ['8'], trains: [train([[1, 1], [2, 2], [3, 3], [4, 4]])] };
    expect(runsFor([file, structuredClone(file)], section, 0)).toHaveLength(1);
  });
});

describe('major stations', () => {
  const link = (a: number, b: number): Network['links'][number] => [a, b, 10, ['30'], 9];
  const network: Network = {
    stations: Array.from({ length: 6 }, (_, i) => ({ id: `${i}`, name: '', lon: 0, lat: 0 })),
    lines: [], links: [link(0, 1), link(1, 2), link(2, 3), link(2, 5), link(3, 4)], ways: [],
  };
  const major = (s: number[], c: Train['c'] = 2) => {
    const file: TrainFile = {
      paths: [{ s, k: s.map((i) => i * 1000) }], days: ['8'],
      trains: [{ ...train(s.map((i): [number, number] => [i, i])), c }],
    };
    return [...majorStations(network, lineSection(line), runsFor([file], lineSection(line), 0))];
  };
  it('are junctions, and where a train starts or ends', () => {
    expect(major([1, 2, 3, 4])).toEqual([1, 2]);
    expect(major([0, 1, 2, 3])).toEqual([0, 2, 3]);
  });
  it('do not come from replacement buses', () => {
    expect(major([0, 1, 2, 3], 3)).toEqual([2]);
  });
});

describe('scale', () => {
  const plot = { left: 100, top: 20, width: 800, height: 400 };
  it('zooms around the pointer', () => {
    const w = fullWindow(100);
    const z = zoom(w, 100, 600, 50, 0.5, 0.5);
    expect(toX(z, plot, 600)).toBeCloseTo(toX(w, plot, 600));
    expect(toT(z, plot, toX(z, plot, 700))).toBeCloseTo(700);
  });
  it('stays inside the day and the line', () => {
    expect(zoom(fullWindow(100), 100, 0, 0, 5, 5)).toEqual(fullWindow(100));
    expect(pan({ t0: 0, t1: 60, k0: 0, k1: 10 }, 100, 5000, -5)).toEqual({ t0: 1380, t1: 1440, k0: 0, k1: 10 });
    // Lines shorter than the smallest zoom span must not break it
    expect(zoom(fullWindow(1), 1, 0, 0, 0.1, 0.1)).toMatchObject({ k0: 0, k1: 1 });
  });
  it('labels important stations first', () => {
    expect([...placeLabels([0, 5, 20], [1, 9, 1], 13)].sort()).toEqual([1, 2]);
  });
});

describe('train names', () => {
  const name = (label: string, c: Train['c'] = 2) => trainName({ label, c });
  it('shows the badges of the printed timetable', () => {
    expect(name('IC 852 TÓPART')).toEqual({ type: 'IC', text: '852 TÓPART' });
    expect(name('Sz 6256')).toEqual({ type: 'Sz', text: '6256' });
    expect(name('VESz 7810')).toEqual({ type: 'Sz', text: '7810' });
    expect(name('S50')).toEqual({ code: 'S50', text: '' });
    expect(name('1A')).toEqual({ code: '1A', text: '' });
    expect(name('IR 9601 HELIKON')).toEqual({ type: 'IR', text: '9601 HELIKON' });
    expect(name('rj 174 HUNGÁRIA')).toEqual({ type: 'rj', text: '174 HUNGÁRIA' });
    expect(name('IR87 AGRIA')).toEqual({ type: 'IR', code: '87', text: 'AGRIA' });
    expect(name('Pótló 9601 HELIKON', 3)).toEqual({ type: 'bus', text: '9601 HELIKON' });
    expect(name('S21', 3)).toEqual({ type: 'bus', code: 'S21', text: '' });
  });
  it('does not guess a type the data leaves out', () => {
    expect(name('1204 ADRIA')).toEqual({ text: '1204 ADRIA' });
  });
});

describe('train colours', () => {
  it('uses the colour of the route, or that of the category', () => {
    expect(lineStyle({ c: 2, color: ['#00a0e3', '#ffffff'] }, false)).toMatchObject({ '--line': '#00a0e3' });
    expect(lineStyle({ c: 2 }, false)).toEqual({ '--line': 'var(--cat-2)' });
  });
  it('gives an edge only to colours the page would swallow', () => {
    const edged = (dark: boolean) =>
      ['#ffff00', '#fecc00', '#b0cb1f', '#f5ad0e', '#00a0e3', '#29803c', '#000000'].filter((c) => edgeOf([c, '#fecc00'], dark));
    expect(edged(false)).toEqual(['#ffff00', '#fecc00', '#b0cb1f', '#f5ad0e']);
    expect(edged(true)).toEqual(['#000000']);
    expect(edgeOf(['#000000', '#fecc00'], true)).toBe('#fecc00');
  });
});

describe('details', () => {
  it('cuts geometry between two points in either direction', () => {
    const track: [number, number][] = [[19, 47], [19.1, 47], [19.2, 47]];
    const cut = between(track, [19.15, 47], [19.05, 47]);
    expect(cut.map((p) => +p[0].toFixed(3))).toEqual([19.15, 19.1, 19.05]);
  });
  it('follows a train along the tracks of several lines', () => {
    const at = (id: string, lon: number, lat = 47) => ({ id, name: id, lon, lat });
    const network: Network = {
      stations: [at('A', 19), at('B', 19.2), at('C', 19.4), at('D', 19.4, 47.2)],
      lines: [
        { ...line, id: 'x', stations: [0, 1, 2], km: [0, 10, 20] },
        { ...line, id: 'y', stations: [2, 3], km: [0, 20] },
      ],
      links: [[0, 1, 10, ['x'], 9], [1, 2, 10, ['x'], 9], [2, 3, 20, ['y'], 9]],
      ways: [],
    };
    const track = (id: string, coordinates: [number, number][]) =>
      ({ type: 'Feature' as const, properties: { id, ref: id, name: '' }, geometry: { type: 'LineString' as const, coordinates } });
    const shapes = {
      type: 'FeatureCollection' as const,
      features: [track('x', [[19, 47], [19.2, 47], [19.4, 47]]), track('y', [[19.4, 47], [19.5, 47.1], [19.4, 47.2]])],
    };
    const path: Path = { s: [0, 1, 2, 3], k: [0, 1000, 2000, 4000] };
    const run = { key: '', train: train([[0, 0], 0, [20, 20], [40, 40]]), path, offset: 0, pieces: [], direction: 1 as const };
    const route = trainRoute(run, network, shapes);
    // Over the bend of the second line, not straight from C to D
    expect(route.line).toContainEqual([19.5, 47.1]);
    expect(route.stops).toEqual([{ station: 0, end: true }, { station: 2, end: false }, { station: 3, end: true }]);
  });
  it('round-trips the URL', () => {
    for (const hash of ['#line=30&from=12&to=34&date=2027-01-02', '#route=1,2,3&lang=en', '#']) {
      expect(formatView(parseView(hash, 'hu'))).toBe(hash);
    }
    expect(parseView('#line=30&date=tomorrow&lang=de', 'hu')).toMatchObject({ date: null, lang: 'hu' });
  });
  it('writes times and folds accents', () => {
    expect([clock(65), clock(1445), clock(-10)]).toEqual(['01:05', '00:05', '23:50']);
    expect(fold('Győr')).toBe('gyor');
    expect(todayInHungary(new Date('2026-12-31T23:30:00Z'))).toBe('2027-01-01');
  });
});
