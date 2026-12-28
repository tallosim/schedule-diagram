import { runsOn } from '../shared/days.ts';
import type { Path, Train, TrainFile } from '../shared/types.ts';
import type { Section } from '../route/section.ts';

export const DAY_MINUTES = 1440;

/** A train at a station of the section. Times are minutes after midnight of the shown day. */
export interface Point {
  /** Position in the section */
  at: number;
  km: number;
  arr: number;
  dep: number;
  stop: boolean;
  request: boolean;
}

export interface Run {
  /** Unique within the diagram: the same train can appear for today and for yesterday */
  key: string;
  train: Train;
  path: Path;
  /** -1440 for a train that left on the previous day, otherwise 0 */
  offset: number;
  /** Unbroken stretches within the section */
  pieces: Point[][];
  /** 1 away from the first station, -1 towards it */
  direction: 1 | -1;
}

/** Arrival and departure at every station of the path; run-through times follow the distance. */
export function fullTimes(train: Train, path: Path): [number, number][] {
  const out: [number, number][] = [];
  let last = 0;
  for (let i = 0; i < train.t.length; i++) {
    const t = train.t[i];
    if (t === 0) continue;
    out[i] = t;
    const span = path.k[i] - path.k[last];
    for (let j = last + 1; j < i; j++) {
      const share = span > 0 ? (path.k[j] - path.k[last]) / span : 0;
      const at = out[last][1] + share * (t[0] - out[last][1]);
      out[j] = [at, at];
    }
    last = i;
  }
  return out;
}

/** The parts of a train's journey that lie on the section. */
export function onSection(train: Train, path: Path, section: Section, offset = 0): Point[][] {
  const position = new Map(section.stations.map((s, i) => [s, i]));
  if (path.s.filter((s) => position.has(s)).length < 2) return [];
  const times = fullTimes(train, path);
  const pieces: Point[][] = [];
  let piece: Point[] = [];
  let before = -1;
  path.s.forEach((station, i) => {
    const at = position.get(station);
    if (at === undefined) return;
    const last = piece.at(-1);
    if (last) {
      // Leaving the section and coming back elsewhere is not travelling along it. A curve or a
      // station beside the line is, but then the length is similar and only one of the two
      // has stations in between: Cegléd and Lajosmizse are different ways to Kecskemét.
      const travelled = (path.k[i] - path.k[before]) / 100;
      const along = Math.abs(section.km[at] - last.km);
      const [passed, skipped] = [i - before - 1, Math.abs(at - last.at) - 1];
      const sameWay =
        (passed === 0 && skipped === 0) ||
        ((passed === 0 || skipped === 0 || along < 5) &&
          Math.abs(travelled - along) <= Math.max(1.5, along * 0.15));
      if (!sameWay) {
        pieces.push(piece);
        piece = [];
      }
    }
    piece.push({
      at,
      km: section.km[at],
      arr: times[i][0] + offset,
      dep: times[i][1] + offset,
      stop: train.t[i] !== 0,
      request: train.r?.includes(i) ?? false,
    });
    before = i;
  });
  pieces.push(piece);
  return pieces.filter((p) => p.length > 1);
}

/** All trains on the section on one day, including those still under way from the day before. */
export function runsFor(files: TrainFile[], section: Section, dayIndex: number): Run[] {
  const runs = new Map<string, Run>();
  for (const file of files) {
    for (const train of file.trains) {
      for (const [day, offset] of [[dayIndex, 0], [dayIndex - 1, -DAY_MINUTES]] as const) {
        const key = `${train.id}${offset ? 'y' : ''}`;
        if (runs.has(key) || !runsOn(file.days[train.d], day)) continue;
        const end = train.t.at(-1) as [number, number];
        if (end[1] + offset <= 0) continue;
        const path = file.paths[train.p];
        const pieces = onSection(train, path, section, offset).filter(
          (p) => p.at(-1)!.dep >= 0 && p[0].arr <= DAY_MINUTES,
        );
        if (pieces.length === 0) continue;
        const travel = pieces.reduce((n, p) => n + p.at(-1)!.at - p[0].at, 0);
        runs.set(key, { key, train, path, offset, pieces, direction: travel >= 0 ? 1 : -1 });
      }
    }
  }
  return [...runs.values()].sort((a, b) => a.pieces[0][0].dep - b.pieces[0][0].dep);
}
