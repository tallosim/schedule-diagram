import { type LonLat, project } from '../../src/shared/geo.ts';

export { distance, project } from '../../src/shared/geo.ts';

/** Douglas–Peucker, tolerance in km. */
export function simplify(line: LonLat[], tolerance: number): LonLat[] {
  if (line.length < 3) return line;
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const stack: [number, number][] = [[0, line.length - 1]];
  while (stack.length) {
    const [from, to] = stack.pop()!;
    let worst = 0;
    let at = -1;
    for (let i = from + 1; i < to; i++) {
      const { d } = project(line[i], line[from], line[to]);
      if (d > worst) [worst, at] = [d, i];
    }
    if (worst > tolerance) {
      keep[at] = 1;
      stack.push([from, at], [at, to]);
    }
  }
  return line.filter((_, i) => keep[i]);
}

/** Buckets points or segments into cells of about 1 km. */
export class Grid<T> {
  private cells = new Map<number, T[]>();
  private static key(x: number, y: number) {
    return x * 100_000 + y;
  }
  add(a: LonLat, b: LonLat, item: T) {
    const [x0, x1] = [a[0], b[0]].map((v) => Math.floor(v * 75)).sort((p, q) => p - q);
    const [y0, y1] = [a[1], b[1]].map((v) => Math.floor(v * 110)).sort((p, q) => p - q);
    for (let x = x0; x <= x1; x++) {
      for (let y = y0; y <= y1; y++) {
        const key = Grid.key(x, y);
        const cell = this.cells.get(key);
        if (cell) cell.push(item);
        else this.cells.set(key, [item]);
      }
    }
  }
  near(p: LonLat): Set<T> {
    const x = Math.floor(p[0] * 75);
    const y = Math.floor(p[1] * 110);
    const found = new Set<T>();
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        for (const item of this.cells.get(Grid.key(x + i, y + j)) ?? []) found.add(item);
      }
    }
    return found;
  }
}
