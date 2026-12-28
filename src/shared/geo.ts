export type LonLat = [lon: number, lat: number];

const KM_PER_DEG = 111.2;

export function distance(a: LonLat, b: LonLat): number {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180);
  return Math.hypot((a[0] - b[0]) * k, a[1] - b[1]) * KM_PER_DEG;
}

/** Closest point to p on segment ab: distance in km and position 0..1 along the segment. */
export function project(p: LonLat, a: LonLat, b: LonLat): { d: number; t: number } {
  const k = Math.cos((p[1] * Math.PI) / 180);
  const ax = (a[0] - p[0]) * k;
  const ay = a[1] - p[1];
  const dx = (b[0] - a[0]) * k;
  const dy = b[1] - a[1];
  const len = dx * dx + dy * dy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len));
  return { d: Math.hypot(ax + t * dx, ay + t * dy) * KM_PER_DEG, t };
}
