import { edgeOf } from './colors.ts';
import { BUS, type Train } from '../shared/types.ts';
import type { Run } from './runs.ts';
import { SYMBOLS } from './symbols.ts';
import { type TrainName, trainName } from './names.ts';
import { type Plot, timeSteps, toX, toY, type Window } from './scale.ts';

export interface Theme {
  surface: string;
  text: string;
  muted: string;
  grid: string;
  gridStrong: string;
  accent: string;
  dark: boolean;
  /** By Category, for trains without a colour in the feed */
  colors: string[];
}

export function readTheme(element: Element, dark: boolean): Theme {
  const css = getComputedStyle(element);
  const v = (name: string) => css.getPropertyValue(name).trim();
  return {
    dark,
    surface: v('--surface'),
    text: v('--text'),
    muted: v('--muted'),
    grid: v('--grid'),
    gridStrong: v('--grid-strong'),
    accent: v('--accent'),
    colors: [v('--cat-0'), v('--cat-1'), v('--cat-2'), v('--cat-3')],
  };
}

interface Scene {
  runs: Run[];
  window: Window;
  plot: Plot;
  km: number[];
  labelled: Set<number>;
  hovered: string | null;
  selected: string | null;
  now: number | null;
  theme: Theme;
}

/** As in the stylesheet; a canvas does not inherit it */
export const FONT_FAMILY = "'Public Sans Variable', system-ui, sans-serif";
const FONT = `500 11px ${FONT_FAMILY}`;

export function draw(ctx: CanvasRenderingContext2D, scene: Scene) {
  const { runs, window: w, plot: p, km, theme } = scene;
  const x = (t: number) => toX(w, p, t);
  const y = (k: number) => toY(w, p, k);
  ctx.save();
  ctx.beginPath();
  ctx.rect(p.left, p.top, p.width, p.height);
  ctx.clip();

  const pxPerMinute = p.width / (w.t1 - w.t0);
  const [major, minor] = timeSteps(pxPerMinute);
  ctx.lineWidth = 1;
  for (let t = Math.ceil(w.t0 / minor) * minor; t <= w.t1; t += minor) {
    ctx.strokeStyle = t % major === 0 ? theme.gridStrong : theme.grid;
    ctx.beginPath();
    const px = Math.round(x(t)) + 0.5;
    ctx.moveTo(px, p.top);
    ctx.lineTo(px, p.top + p.height);
    ctx.stroke();
  }
  km.forEach((k, i) => {
    const py = Math.round(y(k)) + 0.5;
    if (py < p.top || py > p.top + p.height) return;
    ctx.strokeStyle = scene.labelled.has(i) ? theme.gridStrong : theme.grid;
    ctx.beginPath();
    ctx.moveTo(p.left, py);
    ctx.lineTo(p.left + p.width, py);
    ctx.stroke();
  });

  const focus = scene.selected ?? scene.hovered;
  const path = (run: Run) => {
    ctx.beginPath();
    for (const piece of run.pieces) {
      piece.forEach((q, i) => {
        if (i === 0) ctx.moveTo(x(q.arr), y(q.km));
        else ctx.lineTo(x(q.arr), y(q.km));
        if (q.dep !== q.arr) ctx.lineTo(x(q.dep), y(q.km));
      });
    }
  };
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  const base = pxPerMinute > 1.2 ? 2 : 1.4;
  const paint = ({ train }: Run) => {
    const color = train.color?.[0] ?? theme.colors[train.c];
    return { color, edge: train.color && edgeOf(train.color, theme.dark) };
  };
  const line = (run: Run, width: number, alpha: number) => {
    ctx.globalAlpha = alpha;
    ctx.setLineDash(run.train.c === BUS ? [6, 6] : []);
    path(run);
    const { color, edge } = paint(run);
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = width + (theme.dark ? 1.2 : 0.8);
      ctx.stroke();
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  };
  for (const run of runs) if (run.key !== focus) line(run, base, focus ? (scene.selected ? 0.25 : 0.55) : 0.9);
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Request stops, once there is room to tell them from the line
  const dots = (run: Run, r: number) => {
    const { color, edge } = paint(run);
    for (const q of run.pieces.flat()) {
      if (!q.stop || (!q.request && run.key !== focus)) continue;
      ctx.beginPath();
      ctx.arc((x(q.arr) + x(q.dep)) / 2, y(q.km), r, 0, 2 * Math.PI);
      ctx.fillStyle = q.request ? theme.surface : color;
      ctx.strokeStyle = edge ?? color;
      ctx.lineWidth = 1.5;
      ctx.fill();
      ctx.stroke();
    }
  };
  if (pxPerMinute > 2.4 && !scene.selected) for (const run of runs) dots(run, 2.8);

  const focused = runs.find((r) => r.key === focus);
  if (focused) {
    path(focused);
    ctx.strokeStyle = theme.surface;
    ctx.lineWidth = 7;
    ctx.stroke();
    line(focused, 3, 1);
    ctx.setLineDash([]);
    dots(focused, 3.6);
  }

  if (pxPerMinute > 1) trainNames(ctx, scene, x, y, focus);

  if (scene.now !== null) {
    ctx.strokeStyle = theme.accent;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x(scene.now), p.top);
    ctx.lineTo(x(scene.now), p.top + p.height);
    ctx.stroke();
  }
  ctx.restore();
}

const BADGE = 10;
const GAP = 3;
const outlines = new Map<string, Path2D>();

/** The agency is only written where trains of several run. */
type Label = TrainName & { agency?: string; color?: Train['color'] };

function nameWidth(ctx: CanvasRenderingContext2D, { type, code, text, agency }: Label): number {
  const parts: number[] = [];
  if (type) parts.push((SYMBOLS[type].width / SYMBOLS[type].height) * BADGE);
  if (code) parts.push(ctx.measureText(code).width + 6);
  if (text) parts.push(ctx.measureText(text).width);
  if (agency) parts.push(ctx.measureText(agency).width + 6);
  return parts.reduce((sum, w) => sum + w, 0) + GAP * (parts.length - 1);
}

/** Badges and text in a row, centred on the origin and standing just above the train's line. */
function drawName(ctx: CanvasRenderingContext2D, name: Label, ink: string, surface: string) {
  const { type, code, text, agency, color } = name;
  const top = -4 - BADGE;
  const width = nameWidth(ctx, name);
  let left = -width / 2;
  ctx.fillStyle = surface;
  ctx.globalAlpha = 0.85;
  ctx.fillRect(left - 2, top - 1, width + 4, BADGE + 2);
  ctx.globalAlpha = 1;
  ctx.fillStyle = ink;
  if (type) {
    if (type === 'IR' && color) ctx.fillStyle = color[0];
    const shape = SYMBOLS[type];
    if (!outlines.has(type)) outlines.set(type, new Path2D(shape.path));
    const scale = BADGE / shape.height;
    ctx.save();
    ctx.translate(left, top);
    ctx.scale(scale, scale);
    ctx.fill(outlines.get(type)!);
    ctx.restore();
    ctx.fillStyle = ink;
    left += shape.width * scale + GAP;
  }
  if (code) {
    const w = ctx.measureText(code).width + 6;
    ctx.fillStyle = color?.[0] ?? ink;
    ctx.beginPath();
    ctx.roundRect(left, top, w, BADGE, 2);
    ctx.fill();
    ctx.fillStyle = color?.[1] ?? surface;
    ctx.fillText(code, left + 3, -5);
    ctx.fillStyle = ink;
    left += w + GAP;
  }
  if (text) {
    ctx.fillText(text, left, -5);
    left += ctx.measureText(text).width + GAP;
  }
  if (agency) {
    ctx.strokeStyle = ink;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.roundRect(left + 0.5, top, ctx.measureText(agency).width + 5, BADGE, 2);
    ctx.stroke();
    ctx.fillText(agency, left + 3, -5);
  }
}

/** Train names along their lines, wherever they fit without touching each other. */
function trainNames(
  ctx: CanvasRenderingContext2D,
  { runs, plot: p, theme }: Scene,
  x: (t: number) => number,
  y: (k: number) => number,
  focus: string | null,
) {
  const CELL = 9;
  const severalAgencies = new Set(runs.map((r) => r.train.agency)).size > 1;
  const taken = new Set<string>();
  ctx.font = FONT;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  const ordered = focus ? runs.toSorted((a, b) => +(b.key === focus) - +(a.key === focus)) : runs;
  for (const run of ordered) {
    const faded = focus !== null && run.key !== focus;
    const name: Label = {
      ...trainName(run.train),
      agency: severalAgencies ? run.train.agency : undefined,
      color: faded ? undefined : run.train.color,
    };
    const width = nameWidth(ctx, name) + 8;
    for (const piece of run.pieces) {
      const pts = piece.flatMap((q) => [[x(q.arr), y(q.km)], [x(q.dep), y(q.km)]]);
      const along = [0];
      for (let i = 1; i < pts.length; i++) {
        along.push(along[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      }
      const at = (d: number) => {
        const i = Math.max(1, along.findIndex((a) => a >= d));
        const f = (d - along[i - 1]) / (along[i] - along[i - 1] || 1);
        return [pts[i - 1][0] + f * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + f * (pts[i][1] - pts[i - 1][1])];
      };
      // Look for room in the visible part only
      const total = along.at(-1)!;
      const step = Math.max(24, width / 2);
      for (let d = width / 2; d <= total - width / 2; d += step) {
        const [a, b] = [at(d - width / 2), at(d + width / 2)];
        const inside = [a, b].every(
          ([px, py]) => px > p.left + 4 && px < p.left + p.width - 4 && py > p.top + 14 && py < p.top + p.height - 4,
        );
        const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
        // A bent stretch would cross its own name.
        if (!inside || chord < width * 0.97) continue;
        const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const [nx, ny] = [Math.sin(angle) * 8, -Math.cos(angle) * 8];
        const cells: string[] = [];
        for (let s = 0; s <= 1; s += CELL / width) {
          const cx = Math.round((a[0] + s * (b[0] - a[0]) + nx) / CELL);
          const cy = Math.round((a[1] + s * (b[1] - a[1]) + ny) / CELL);
          for (const [i, j] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1]]) cells.push(`${cx + i},${cy + j}`);
        }
        if (cells.some((c) => taken.has(c))) continue;
        cells.forEach((c) => taken.add(c));
        ctx.save();
        ctx.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        ctx.rotate(angle);
        drawName(ctx, name, faded ? theme.muted : theme.text, theme.surface);
        ctx.restore();
        break;
      }
    }
  }
}
