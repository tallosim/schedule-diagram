/** The contract between the data build (scripts/) and the web app. */

/** 0 long-distance, 1 fast regional, 2 stopping, 3 replacement bus */
export type Category = 0 | 1 | 2 | 3;
export const LONG_DISTANCE = 0;
export const FAST = 1;
export const STOPPING = 2;
export const BUS = 3;

export interface Station {
  /** GTFS stop_id */
  id: string;
  name: string;
  lon: number;
  lat: number;
}

/** One of MÁV's printed timetables */
export interface Timetable {
  /** The printed line numbers, such as 30a or 45/46; empty for the book of the whole network */
  label: string;
  url: string;
  /** First and last days of validity, YYYY-MM-DD */
  days: [from: string, to: string][];
}

export interface Line {
  /** URL-safe and unique, normally the line number */
  id: string;
  ref: string;
  name: string;
  operator: string;
  /** Indices into Network.stations, in order along the line */
  stations: number[];
  /** Measured distance from the first station, km; drives the diagram's spacing */
  km: number[];
  /** Distinct trains in the feed that use the line */
  trains: number;
  /** All of the year. Missing if MÁV prints none for the line. */
  timetables?: Timetable[];
}

/** Stations that trains pass one after the other: a, b, km, files holding those trains, and minutes at a fast train's pace */
export type Link = [a: number, b: number, km: number, files: string[], minutes: number];

export interface Network {
  stations: Station[];
  lines: Line[];
  links: Link[];
  /** The different ways trains run: how many run each in the whole timetable, and the stations */
  ways: [runs: number, stations: number[]][];
  /** The printed timetable of the whole network, in one or more editions */
  book?: Timetable[];
}

export interface Meta {
  built: string;
  feedVersion: string;
  /** First day covered by the day masks, YYYY-MM-DD */
  firstDay: string;
  lastDay: string;
  osmDate: string;
}

export interface Path {
  /** Every station the train meets, including those it runs through */
  s: number[];
  /** Distance from the start of the journey, in units of 10 m */
  k: number[];
}

export interface Train {
  /** Stable within one build, and the same in every file the train appears in */
  id: number;
  label: string;
  to: string;
  c: Category;
  /** Who runs it, as the feed names them: MÁV, GYSEV or Gyermekvasút */
  agency: string;
  /** The feed's colours of the route: line and text, #rrggbb. Many routes have none. */
  color?: [line: string, text: string];
  /** Index into TrainFile.paths */
  p: number;
  /**
   * One entry per station of the path. A number pair is arrival and departure in minutes after
   * midnight of the service day; 0 means the train runs through without stopping.
   */
  t: ([number, number] | 0)[];
  /** Positions in the path that are request stops */
  r?: number[];
  /** Index into TrainFile.days */
  d: number;
}

export interface TrainFile {
  paths: Path[];
  /** Hex day masks, four days per digit, first day in the highest bit */
  days: string[];
  trains: Train[];
}
