import { DAY_MINUTES } from './runs.ts';

/** The visible window: minutes across, kilometres down. */
export interface Window {
  t0: number;
  t1: number;
  k0: number;
  k1: number;
}

export interface Plot {
  left: number;
  top: number;
  width: number;
  height: number;
}

const MIN_MINUTES = 20;
const MIN_KM = 1.5;
/** Room above the first and below the last station, px */
export const EDGE = 12;

export const fullWindow = (km: number): Window => ({ t0: 0, t1: DAY_MINUTES, k0: 0, k1: km });

export const toX = (w: Window, p: Plot, t: number) => p.left + ((t - w.t0) / (w.t1 - w.t0)) * p.width;
export const toY = (w: Window, p: Plot, k: number) =>
  p.top + EDGE + ((k - w.k0) / (w.k1 - w.k0)) * (p.height - 2 * EDGE);
export const toT = (w: Window, p: Plot, x: number) => w.t0 + ((x - p.left) / p.width) * (w.t1 - w.t0);
export const toK = (w: Window, p: Plot, y: number) =>
  w.k0 + ((y - p.top - EDGE) / (p.height - 2 * EDGE)) * (w.k1 - w.k0);

function fit(from: number, span: number, min: number, max: number): [number, number] {
  const s = Math.min(Math.max(span, Math.min(min, max)), max);
  const a = Math.min(Math.max(from, 0), max - s);
  return [a, a + s];
}

/** Scales around a point (minutes, km) that stays where it is; factors below 1 zoom in. */
export function zoom(w: Window, km: number, t: number, k: number, ft: number, fk: number): Window {
  // Clamp the span first, so zooming against a limit does not drag the window sideways.
  const st = Math.min(Math.max((w.t1 - w.t0) * ft, MIN_MINUTES), DAY_MINUTES);
  const sk = Math.min(Math.max((w.k1 - w.k0) * fk, Math.min(MIN_KM, km)), km);
  const [t0, t1] = fit(t - ((t - w.t0) / (w.t1 - w.t0)) * st, st, MIN_MINUTES, DAY_MINUTES);
  const [k0, k1] = fit(k - ((k - w.k0) / (w.k1 - w.k0)) * sk, sk, MIN_KM, km);
  return { t0, t1, k0, k1 };
}

export function pan(w: Window, km: number, dt: number, dk: number): Window {
  const [t0, t1] = fit(w.t0 + dt, w.t1 - w.t0, MIN_MINUTES, DAY_MINUTES);
  const [k0, k1] = fit(w.k0 + dk, w.k1 - w.k0, MIN_KM, km);
  return { t0, t1, k0, k1 };
}

/** Minutes between labelled time lines, and between the faint ones. */
export function timeSteps(pxPerMinute: number): [major: number, minor: number] {
  const steps: [number, number][] = [
    [5, 1], [10, 2], [15, 5], [30, 10], [60, 15], [120, 60], [180, 60], [240, 60],
  ];
  return steps.find(([major]) => major * pxPerMinute >= 52) ?? [360, 60];
}

/** Picks the station labels that fit, most important first. Returns indices. */
export function placeLabels(ys: number[], importance: number[], gap: number): Set<number> {
  const placed: number[] = [];
  const out = new Set<number>();
  const order = ys.map((_, i) => i).sort((a, b) => importance[b] - importance[a]);
  for (const i of order) {
    if (placed.some((y) => Math.abs(y - ys[i]) < gap)) continue;
    placed.push(ys[i]);
    out.add(i);
  }
  return out;
}
