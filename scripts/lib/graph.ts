import { Grid, distance, project } from './geo.ts';
import type { Stop } from './gtfs.ts';
import type { LonLat, OsmSnapshot } from './osm.ts';

/** How far a stop may lie from track, and how much further than its nearest track still counts. */
const MAX_SNAP_KM = 0.5;
const YARD_KM = 0.12;
/** Weight of leaving a stop's coordinates for a track, so nearer tracks win. */
const SNAP_COST = 3;
/** Projections closer than this to a vertex reuse it: a tiny segment has a meaningless direction. */
const MERGE_KM = 0.003;
/** Track off the line that `along` may use to bridge gaps in a line's mapping. */
const MAX_GAP_KM = 3;
/** Sharper than this is a reversal, which a train cannot do between stations. */
const MAX_TURN_COS = -0.2;

interface Edge {
  a: number;
  b: number;
  km: number;
  /** All nodes from a to b */
  nodes: number[];
  /** Index into Graph.memberships */
  sig: number;
}

export interface Passing {
  stop: string;
  km: number;
}

export interface Route {
  km: number;
  nodes: number[];
  /** Stations met on the way, in order, ends included */
  stations: Passing[];
}

class Heap {
  private keys: number[] = [];
  private values: number[] = [];
  get size() {
    return this.keys.length;
  }
  push(key: number, value: number) {
    const { keys, values } = this;
    let i = keys.length;
    keys.push(key);
    values.push(value);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent];
      values[i] = values[parent];
      i = parent;
    }
    keys[i] = key;
    values[i] = value;
  }
  pop(): [number, number] {
    const { keys, values } = this;
    const top: [number, number] = [keys[0], values[0]];
    const key = keys.pop()!;
    const value = values.pop()!;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let child = 2 * i + 1;
        if (child >= n) break;
        if (child + 1 < n && keys[child + 1] < keys[child]) child++;
        if (keys[child] >= key) break;
        keys[i] = keys[child];
        values[i] = values[child];
        i = child;
      }
      keys[i] = key;
      values[i] = value;
    }
    return top;
  }
}

export class Graph {
  coords: LonLat[] = [];
  /** stop -> its nodes on nearby tracks, with the distance from the stop's coordinates */
  snaps = new Map<string, Map<number, number>>();
  /** node -> stops standing there */
  stopsAt = new Map<number, string[]>();
  /** Distinct sets of line relation ids that ways belong to */
  memberships: Set<number>[] = [];
  private avoid: Set<number>;
  private edges: Edge[] = [];
  private out: number[][] = [];

  constructor(
    osm: OsmSnapshot,
    stops: Iterable<Stop>,
    lines: { id: number; ways: number[] }[],
    /** Line relations that trains only take when there is no reasonable other way */
    avoid: Set<number> = new Set(),
  ) {
    this.avoid = avoid;
    const linesOf = new Map<number, number[]>();
    for (const line of lines) {
      for (const way of line.ways) linesOf.set(way, [...(linesOf.get(way) ?? []), line.id]);
    }

    const ids = Object.keys(osm.ways).map(Number);
    const grid = new Grid<number>();
    const segments: [way: number, index: number][] = [];
    for (const way of ids) {
      const line = osm.ways[way];
      for (let i = 0; i + 1 < line.length; i++) {
        grid.add(line[i], line[i + 1], segments.length);
        segments.push([way, i]);
      }
    }

    // Project every stop onto each nearby way, and add the projection as a vertex of that way.
    const inserts = new Map<number, { stop: string; index: number; t: number; d: number }[]>();
    for (const stop of stops) {
      const p: LonLat = [stop.lon, stop.lat];
      const best = new Map<number, { index: number; t: number; d: number }>();
      for (const s of grid.near(p)) {
        const [way, index] = segments[s];
        const { d, t } = project(p, osm.ways[way][index], osm.ways[way][index + 1]);
        if (d <= MAX_SNAP_KM && d < (best.get(way)?.d ?? Infinity)) best.set(way, { index, t, d });
      }
      const nearest = Math.min(...[...best.values()].map((b) => b.d));
      for (const [way, b] of best) {
        if (b.d > nearest + YARD_KM) continue;
        const list = inserts.get(way) ?? [];
        list.push({ stop: stop.id, ...b });
        inserts.set(way, list);
      }
    }

    const nodeIds = new Map<string, number>();
    const node = (p: LonLat): number => {
      const key = `${p[0]},${p[1]}`;
      let id = nodeIds.get(key);
      if (id === undefined) {
        nodeIds.set(key, (id = this.coords.length));
        this.coords.push(p);
      }
      return id;
    };

    const sigIds = new Map<string, number>();
    const raw: Edge[] = [];
    for (const way of ids) {
      const line = osm.ways[way];
      const members = (linesOf.get(way) ?? []).sort((a, b) => a - b);
      const sigKey = members.join();
      let sig = sigIds.get(sigKey);
      if (sig === undefined) {
        sigIds.set(sigKey, (sig = this.memberships.length));
        this.memberships.push(new Set(members));
      }
      const extra = (inserts.get(way) ?? []).sort((a, b) => a.index - b.index || a.t - b.t);
      const nodes: number[] = [];
      let e = 0;
      for (let i = 0; i < line.length; i++) {
        const here = node(line[i]);
        if (nodes.at(-1) !== here) nodes.push(here);
        for (; e < extra.length && extra[e].index === i; e++) {
          const { t, stop, d } = extra[e];
          const [a, b] = [line[i], line[i + 1]];
          const p: LonLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          let n = nodes.at(-1)!;
          if (distance(p, b) < MERGE_KM) n = node(b);
          else if (distance(p, this.coords[n]) >= MERGE_KM) n = node(p);
          if (nodes.at(-1) !== n) nodes.push(n);
          const snap = this.snaps.get(stop) ?? new Map<number, number>();
          snap.set(n, Math.min(d, snap.get(n) ?? Infinity));
          this.snaps.set(stop, snap);
        }
      }
      for (let i = 0; i + 1 < nodes.length; i++) {
        const [a, b] = [nodes[i], nodes[i + 1]];
        raw.push({ a, b, km: distance(this.coords[a], this.coords[b]), nodes: [a, b], sig });
      }
    }
    for (const [stop, snap] of this.snaps) {
      for (const n of snap.keys()) this.stopsAt.set(n, [...(this.stopsAt.get(n) ?? []), stop]);
    }
    this.contract(raw);
  }

  /** Merges chains of plain track, so routing only looks at junctions and stations. */
  private contract(raw: Edge[]) {
    const at: number[][] = this.coords.map(() => []);
    raw.forEach((e, i) => {
      at[e.a].push(i);
      at[e.b].push(i);
    });
    const plain = (n: number) =>
      at[n].length === 2 && !this.stopsAt.has(n) && raw[at[n][0]].sig === raw[at[n][1]].sig;
    const used = new Uint8Array(raw.length);
    const walk = (first: number, from: number) => {
      const nodes = [from];
      let km = 0;
      let i = first;
      let n = from;
      for (;;) {
        used[i] = 1;
        km += raw[i].km;
        n = raw[i].a === n ? raw[i].b : raw[i].a;
        nodes.push(n);
        if (!plain(n)) break;
        const next = at[n][0] === i ? at[n][1] : at[n][0];
        if (used[next]) break;
        i = next;
      }
      this.edges.push({ a: from, b: n, km, nodes, sig: raw[first].sig });
    };
    for (let n = 0; n < at.length; n++) {
      if (plain(n)) continue;
      for (const i of at[n]) if (!used[i]) walk(i, n);
    }
    this.out = this.coords.map(() => []);
    this.edges.forEach((e, i) => {
      this.out[e.a].push(2 * i);
      this.out[e.b].push(2 * i + 1);
    });
  }

  private head = (d: number) => (d & 1 ? this.edges[d >> 1].a : this.edges[d >> 1].b);

  /** True if a train can continue from directed edge d onto directed edge e. */
  private smooth(d: number, e: number): boolean {
    if (d >> 1 === e >> 1) return false;
    const { nodes: n1 } = this.edges[d >> 1];
    const { nodes: n2 } = this.edges[e >> 1];
    const [p, q] = d & 1 ? [n1[1], n1[0]] : [n1[n1.length - 2], n1[n1.length - 1]];
    const r = e & 1 ? n2[n2.length - 2] : n2[1];
    const k = Math.cos((this.coords[q][1] * Math.PI) / 180);
    const ux = (this.coords[q][0] - this.coords[p][0]) * k;
    const uy = this.coords[q][1] - this.coords[p][1];
    const vx = (this.coords[r][0] - this.coords[q][0]) * k;
    const vy = this.coords[r][1] - this.coords[q][1];
    return ux * vx + uy * vy > MAX_TURN_COS * Math.hypot(ux, uy) * Math.hypot(vx, vy);
  }

  /**
   * Shortest path over directed track. Returns the last directed edge and cost for each target
   * reached, or for the single best target when `all` is false.
   */
  private search(
    from: Map<number, number>,
    targets: Map<number, number>,
    weight: (e: Edge) => number,
    limit: number,
    all: boolean,
    reversals = false,
  ) {
    const cost = new Map<number, number>();
    const prev = new Map<number, number>();
    const length = new Map<number, number>();
    const done = new Set<number>();
    const heap = new Heap();
    for (const [n, d] of from) {
      for (const e of this.out[n]) {
        const c = d * SNAP_COST + this.edges[e >> 1].km * weight(this.edges[e >> 1]);
        if (c < (cost.get(e) ?? Infinity)) {
          cost.set(e, c);
          prev.set(e, -1);
          length.set(e, this.edges[e >> 1].km);
          heap.push(c, e);
        }
      }
    }
    const reached = new Map<number, { cost: number; km: number; edge: number }>();
    let best = Infinity;
    while (heap.size) {
      const [c, d] = heap.pop();
      if (c > limit || (!all && c >= best)) break;
      if (done.has(d)) continue;
      done.add(d);
      const n = this.head(d);
      const snap = targets.get(n);
      if (snap !== undefined) {
        const total = c + snap * SNAP_COST;
        if (total < (reached.get(n)?.cost ?? Infinity)) {
          reached.set(n, { cost: total, km: length.get(d)!, edge: d });
        }
        best = Math.min(best, total);
      }
      for (const e of this.out[n]) {
        if (done.has(e) || !(reversals || this.smooth(d, e))) continue;
        const next = c + this.edges[e >> 1].km * weight(this.edges[e >> 1]);
        if (next < (cost.get(e) ?? Infinity)) {
          cost.set(e, next);
          prev.set(e, d);
          length.set(e, length.get(d)! + this.edges[e >> 1].km);
          heap.push(next, e);
        }
      }
    }
    return { reached, prev };
  }

  private trace(last: number, prev: Map<number, number>): Route {
    const chain: number[] = [];
    for (let d = last; d !== -1; d = prev.get(d)!) chain.push(d);
    chain.reverse();
    const nodes: number[] = [];
    const best = new Map<string, { km: number; d: number }>();
    let km = 0;
    const visit = (n: number) => {
      for (const stop of this.stopsAt.get(n) ?? []) {
        const d = this.snaps.get(stop)!.get(n)!;
        if (d < (best.get(stop)?.d ?? Infinity)) best.set(stop, { km, d });
      }
    };
    const first = this.edges[chain[0] >> 1];
    visit(chain[0] & 1 ? first.b : first.a);
    for (const d of chain) {
      const e = this.edges[d >> 1];
      const list = d & 1 ? e.nodes.toReversed() : e.nodes;
      nodes.push(...(nodes.length ? list.slice(1) : list));
      km += e.km;
      visit(this.head(d));
    }
    const stations = [...best]
      .map(([stop, b]) => ({ stop, km: b.km }))
      .sort((a, b) => a.km - b.km);
    return { km, nodes, stations };
  }

  private trainWeight(e: Edge): number {
    const lines = this.memberships[e.sig];
    if (lines.size === 0) return 1.2;
    return [...lines].every((l) => this.avoid.has(l)) ? 4 : 1;
  }

  /** The way a train takes between two stops. */
  route(from: string, to: string): Route | null {
    const [a, b] = [this.snaps.get(from), this.snaps.get(to)];
    if (!a || !b) return null;
    const direct = distance(this.coords[a.keys().next().value!], this.coords[b.keys().next().value!]);
    const { reached, prev } = this.search(
      a,
      b,
      (e) => this.trainWeight(e),
      direct * 3 + 30,
      false,
    );
    let last: { cost: number; edge: number } | undefined;
    for (const r of reached.values()) if (!last || r.cost < last.cost) last = r;
    if (!last) return null;
    const route = this.trace(last.edge, prev);
    // The ends are the stops themselves, wherever along the platform the path starts or finishes.
    const middle = route.stations.filter((s) => s.stop !== from && s.stop !== to);
    route.stations = [
      { stop: from, km: 0 },
      ...middle.filter((s) => s.km > 0.05 && s.km < route.km - 0.05),
      { stop: to, km: route.km },
    ];
    return route;
  }

  /** The longest run of track along one line relation, end station to end station. */
  along(line: number): Route | null {
    const onLine = new Map<number, number>();
    for (const e of this.edges) {
      if (!this.memberships[e.sig].has(line)) continue;
      for (const n of [e.a, e.b]) {
        for (const stop of this.stopsAt.get(n) ?? []) {
          onLine.set(n, Math.min(this.snaps.get(stop)!.get(n)!, onLine.get(n) ?? Infinity));
        }
      }
    }
    if (onLine.size < 2) return null;
    const OFF_LINE = 8;
    const weight = (e: Edge) => (this.memberships[e.sig].has(line) ? 1 : OFF_LINE);
    const targets = new Map([...onLine.keys()].map((n) => [n, 0]));
    const farthest = (start: string) => {
      const from = [...this.snaps.get(start)!.keys()].filter((n) => onLine.has(n));
      // Reversals are fine here: this measures the line, it does not run a train along it.
      const { reached, prev } = this.search(
        new Map(from.map((n) => [n, 0])),
        targets,
        weight,
        2000,
        true,
        true,
      );
      // Judge each station by its nearest track, not by the far side of a double line.
      const nearest = new Map<string, { cost: number; km: number; edge: number }>();
      for (const [node, r] of reached) {
        for (const stop of this.stopsAt.get(node)!) {
          if (stop !== start && r.cost < (nearest.get(stop)?.cost ?? Infinity)) nearest.set(stop, r);
        }
      }
      let end = '';
      let top = { km: 0, edge: -1 };
      for (const [stop, r] of nearest) {
        const offLine = (r.cost - r.km) / (OFF_LINE - 1);
        if (offLine <= MAX_GAP_KM && r.km > top.km) [end, top] = [stop, r];
      }
      return { end, ...top, prev };
    };
    // Several starts, because a line may be mapped in pieces that are too far apart to bridge.
    let best: { km: number; edge: number; prev: Map<number, number> } | null = null;
    const starts = [...this.stopsOn(line)];
    const step = Math.max(1, Math.floor(starts.length / 6));
    for (let i = 0; i < starts.length; i += step) {
      const one = farthest(starts[i]);
      if (!one.end) continue;
      const two = farthest(one.end);
      for (const c of [one, two]) if (c.edge >= 0 && c.km > (best?.km ?? 0)) best = c;
    }
    return best && this.trace(best.edge, best.prev);
  }

  /** Stops that touch this line's track at all. */
  stopsOn(line: number): Set<string> {
    const found = new Set<string>();
    for (const e of this.edges) {
      if (!this.memberships[e.sig].has(line)) continue;
      for (const n of [e.a, e.b]) for (const stop of this.stopsAt.get(n) ?? []) found.add(stop);
    }
    return found;
  }
}
