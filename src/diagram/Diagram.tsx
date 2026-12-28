import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../Icon.tsx';
import { useTexts } from '../i18n/index.ts';
import type { Section } from '../route/section.ts';
import type { Station } from '../shared/types.ts';
import { clock } from '../time.ts';
import { draw, FONT_FAMILY, readTheme } from './draw.ts';
import { Key } from './Key.tsx';
import type { Point, Run } from './runs.ts';
import { Agency, TrainName } from './TrainName.tsx';
import { fullWindow, pan, placeLabels, type Plot, timeSteps, toK, toT, toX, toY, zoom } from './scale.ts';

interface Props {
  name: string;
  section: Section;
  stations: Station[];
  /** Shown in bold: junctions, and where trains start or end */
  bold: Set<number>;
  runs: Run[];
  now: number | null;
  dark: boolean;
  selected: string | null;
  onSelect: (key: string | null) => void;
}

const ruler = document.createElement('canvas').getContext('2d')!;
function labelWidth(text: string, isBold = false): number {
  // As .station.major in the stylesheet
  ruler.font = `${isBold ? 700 : 400} 12px ${FONT_FAMILY}`;
  return ruler.measureText(text).width;
}

interface Hover {
  run: Run;
  x: number;
  y: number;
  from: Point;
  to: Point;
  time: number;
}

/** The run nearest to a point on screen, if it is within reach. */
function nearest(runs: Run[], x: number, y: number, reach: number, px: (t: number) => number, py: (k: number) => number) {
  let best: { d: number; run: Run; from: Point; to: Point; time: number } | null = null;
  const test = (run: Run, from: Point, to: Point, t0: number, t1: number) => {
    const [ax, ay, bx, by] = [px(t0), py(from.km), px(t1), py(to.km)];
    const [dx, dy] = [bx - ax, by - ay];
    const len = dx * dx + dy * dy;
    const f = len === 0 ? 0 : Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len));
    const d = Math.hypot(ax + f * dx - x, ay + f * dy - y);
    if (d < (best?.d ?? reach)) best = { d, run, from, to, time: t0 + f * (t1 - t0) };
  };
  for (const run of runs) {
    for (const piece of run.pieces) {
      piece.forEach((p, i) => {
        test(run, p, p, p.arr, p.dep);
        if (i > 0) test(run, piece[i - 1], p, piece[i - 1].dep, p.arr);
      });
    }
  }
  return best as { d: number; run: Run; from: Point; to: Point; time: number } | null;
}

export function Diagram({ name, section, stations, bold, runs, now, dark, selected, onSelect }: Props) {
  const t = useTexts();
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const length = section.km.at(-1)!;
  const [win, setWin] = useState(() => {
    const full = fullWindow(length);
    // On a phone the whole day is unreadable, so start with the hours around now.
    if (window.innerWidth >= 700) return full;
    const start = Math.min(Math.max((now ?? 7 * 60) - 60, 0), 1440 - 300);
    return { ...full, t0: start, t1: start + 300 };
  });
  const [hover, setHover] = useState<Hover | null>(null);

  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width, height });
    });
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  // The canvas and the measured labels have to wait for the web font.
  const [fontReady, setFontReady] = useState(false);
  useEffect(() => {
    let gone = false;
    document.fonts.ready.then(() => gone || setFontReady(true));
    return () => {
      gone = true;
    };
  }, []);

  const names = useMemo(() => section.stations.map((s) => stations[s].name), [section, stations]);
  const narrow = size.width < 560;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const widths = useMemo(
    () => names.map((n, i) => labelWidth(n, bold.has(section.stations[i]))),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [names, bold, fontReady],
  );
  const longest = Math.max(...widths);
  // The km column stands between the names and the plot, clear of the first time label,
  // which is centred on the plot's edge.
  const kmGap = 24;
  const kmWidth = labelWidth(t.km(length)) + 20 + kmGap - 8;
  const plot: Plot = useMemo(() => {
    const left = Math.min(narrow ? 104 : 190, longest + 20) + kmWidth;
    return { left, top: 26, width: Math.max(50, size.width - left - 10), height: Math.max(50, size.height - 34) };
  }, [size, narrow, longest, kmWidth]);

  const importance = useMemo(() => {
    const stops = section.stations.map(() => 0);
    for (const r of runs) for (const p of r.pieces.flat()) if (p.stop) stops[p.at]++;
    // Where there is no room for every name, the bold ones go first.
    section.stations.forEach((s, i) => bold.has(s) && (stops[i] += 1e6));
    stops[0] = stops[stops.length - 1] = Infinity;
    return stops;
  }, [runs, section, bold]);

  const ys = section.km.map((k) => toY(win, plot, k));
  const visible = ys.map((y) => y >= plot.top && y <= plot.top + plot.height);
  const labelled = useMemo(
    () => placeLabels(ys, importance.map((v, i) => (visible[i] ? v : -1)), 13),
    // ys and visible follow from the window and the plot
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [win, plot, importance],
  );

  useEffect(() => {
    const c = canvas.current!;
    if (!size.width) return;
    const ratio = window.devicePixelRatio || 1;
    c.width = Math.round(size.width * ratio);
    c.height = Math.round(size.height * ratio);
    const ctx = c.getContext('2d')!;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, size.width, size.height);
    draw(ctx, {
      runs,
      window: win,
      plot,
      km: section.km,
      labelled,
      hovered: hover?.run.key ?? null,
      selected,
      now,
      theme: readTheme(c, dark),
    });
  }, [size, win, plot, runs, section, labelled, hover, selected, now, dark, fontReady]);

  const find = useCallback(
    (x: number, y: number, reach: number): Hover | null => {
      if (x < plot.left || y < plot.top) return null;
      const hit = nearest(runs, x, y, reach, (m) => toX(win, plot, m), (k) => toY(win, plot, k));
      return hit && { ...hit, x, y };
    },
    [runs, win, plot],
  );

  // Pointer handling: one pointer pans, two pinch, a tap selects.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const moved = useRef(false);
  const local = (e: { clientX: number; clientY: number }) => {
    const r = box.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const zoomAt = useCallback(
    (x: number, y: number, ft: number, fk: number) =>
      setWin((w) => zoom(w, length, toT(w, plot, x), toK(w, plot, y), ft, fk)),
    [plot, length],
  );

  useEffect(() => {
    const element = box.current!;
    // React's wheel listener is passive, which cannot stop the page from zooming.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const { x, y } = local(e);
      const delta = (e.deltaY || e.deltaX) * (e.deltaMode === 1 ? 16 : 1);
      const f = Math.exp(Math.max(-120, Math.min(120, delta)) * (e.ctrlKey ? 0.01 : 0.0025));
      setHover(null);
      // Time by default: the from and to fields already narrow down the distance.
      if (e.shiftKey || x < plot.left) zoomAt(x, y, 1, f);
      else zoomAt(x, y, f, 1);
    };
    element.addEventListener('wheel', wheel, { passive: false });
    return () => element.removeEventListener('wheel', wheel);
  }, [zoomAt, plot]);

  const middle = [plot.left + plot.width / 2, plot.top + plot.height / 2] as const;
  const pxPerMinute = plot.width / (win.t1 - win.t0);
  const [major] = timeSteps(pxPerMinute);
  const ticks: number[] = [];
  for (let m = Math.ceil(win.t0 / major) * major; m <= win.t1; m += major) ticks.push(m);
  const room = plot.left - kmWidth - 16;
  const fitted = (i: number) => {
    if (widths[i] <= room + 1) return names[i];
    const isBold = bold.has(section.stations[i]);
    let length = names[i].length - 1;
    while (length > 1 && labelWidth(`${names[i].slice(0, length)}…`, isBold) > room) length--;
    return `${names[i].slice(0, length)}…`;
  };
  const nowText = now !== null && now >= win.t0 && now <= win.t1 ? `${t.now} ${clock(now)}` : null;
  const nowWidth = nowText ? labelWidth(nowText) + 14 : 0;
  // Centred on its line, but never over the edge
  const nowX = nowText ? Math.min(Math.max(toX(win, plot, now!), plot.left), size.width - nowWidth / 2 - 2) : 0;

  return (
    <div
      ref={box}
      className="diagram"
      role="application"
      aria-label={t.diagramLabel(runs.length, name)}
      tabIndex={0}
      onKeyDown={(e) => {
        const [dt, dk] = [(win.t1 - win.t0) * 0.15, (win.k1 - win.k0) * 0.15];
        const move = (a: number, b: number) => setWin((w) => pan(w, length, a, b));
        if (e.key === 'ArrowLeft') move(-dt, 0);
        else if (e.key === 'ArrowRight') move(dt, 0);
        else if (e.key === 'ArrowUp') move(0, -dk);
        else if (e.key === 'ArrowDown') move(0, dk);
        else if (e.key === '+' || e.key === '=') zoomAt(...middle, 0.7, 1);
        else if (e.key === '-') zoomAt(...middle, 1.4, 1);
        else if (e.key === '0') setWin(fullWindow(length));
        else if (e.key === 'Escape') onSelect(null);
        else return;
        e.preventDefault();
      }}
      onPointerDown={(e) => {
        if ((e.target as Element).closest('button')) return;
        box.current!.setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, local(e));
        if (pointers.current.size === 1) moved.current = false;
      }}
      onPointerMove={(e) => {
        const at = local(e);
        const last = pointers.current.get(e.pointerId);
        if (!last) {
          if (e.pointerType === 'mouse') setHover(find(at.x, at.y, 12));
          return;
        }
        if (pointers.current.size === 1) {
          const [dx, dy] = [at.x - last.x, at.y - last.y];
          if (!moved.current && Math.hypot(dx, dy) < 5) return;
          moved.current = true;
          setHover(null);
          setWin((w) =>
            pan(w, length, (-dx / plot.width) * (w.t1 - w.t0), (-dy / plot.height) * (w.k1 - w.k0)),
          );
        } else {
          const other = [...pointers.current].find(([id]) => id !== e.pointerId)![1];
          const before = Math.hypot(last.x - other.x, last.y - other.y);
          const after = Math.hypot(at.x - other.x, at.y - other.y);
          moved.current = true;
          if (before > 10 && after > 10) zoomAt((at.x + other.x) / 2, (at.y + other.y) / 2, before / after, before / after);
        }
        pointers.current.set(e.pointerId, at);
      }}
      onPointerUp={(e) => {
        const tap = pointers.current.delete(e.pointerId) && !moved.current;
        if (!tap) return;
        const { x, y } = local(e);
        onSelect(find(x, y, e.pointerType === 'mouse' ? 12 : 22)?.run.key ?? null);
      }}
      onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
      onPointerLeave={() => setHover(null)}
    >
      <canvas ref={canvas} />
      <svg width={size.width} height={size.height} aria-hidden>
        {ticks.filter((m) => !nowText || Math.abs(toX(win, plot, m) - nowX) > nowWidth / 2 + 20).map((m) => (
          <text key={m} x={toX(win, plot, m)} y={16} textAnchor={toX(win, plot, m) > size.width - 20 ? 'end' : 'middle'} dx={toX(win, plot, m) > size.width - 20 ? size.width - 2 - toX(win, plot, m) : 0} className="tick">
            {m === 1440 ? '24:00' : clock(m)}
          </text>
        ))}
        <text x={plot.left - kmGap} y={16} textAnchor="end">
          km
        </text>
        {names.map(
          (_, i) =>
            visible[i] &&
            labelled.has(i) && (
              <g key={section.stations[i]}>
                <text
                  x={plot.left - 8 - kmWidth}
                  y={ys[i] + 4}
                  textAnchor="end"
                  className={[
                    'station',
                    bold.has(section.stations[i]) && 'major',
                    hover && (hover.from.at === i || hover.to.at === i) && 'on',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  {fitted(i)}
                </text>
                <text x={plot.left - kmGap} y={ys[i] + 4} textAnchor="end" className="distance">
                  {t.km(section.km[i])}
                </text>
              </g>
            ),
        )}
        {nowText && (
          <g className="now">
            <rect x={nowX - nowWidth / 2} y={2} width={nowWidth} height={20} rx={5} />
            <text x={nowX} y={16} textAnchor="middle">
              {nowText}
            </text>
          </g>
        )}
      </svg>
      {hover && !moved.current && (
        <div
          className="tip"
          style={{
            left: Math.max(4, Math.min(hover.x + 14, size.width - 306)),
            // Above the pointer near the bottom edge
            ...(hover.y > size.height - 140
              ? { top: hover.y - 14, transform: 'translateY(-100%)' }
              : { top: hover.y + 14 }),
          }}
        >
          <strong>
            <Key train={hover.run.train} dark={dark} />
            <TrainName train={hover.run.train} />
            <Agency train={hover.run.train} />
          </strong>
          <span className="journey">
            {stations[hover.run.path.s[hover.run.train.t.findIndex((s) => s !== 0)]].name} → {hover.run.train.to}
          </span>
          <span>{where(hover, names, t)}</span>
        </div>
      )}
      <div className="zoom">
        <button type="button" aria-label={t.zoomIn} title={t.zoomIn} onClick={() => zoomAt(...middle, 0.6, 1)}>
          <Icon name="plus" />
        </button>
        <button type="button" aria-label={t.zoomOut} title={t.zoomOut} onClick={() => zoomAt(...middle, 1.6, 1)}>
          <Icon name="minus" />
        </button>
        <button type="button" aria-label={t.reset} title={t.reset} onClick={() => setWin(fullWindow(length))}>
          <Icon name="expand" />
        </button>
      </div>
    </div>
  );
}

function where(h: Hover, names: string[], t: ReturnType<typeof useTexts>): string {
  // Close to a station in time counts as being there.
  const near = [h.from, h.to].find((p) => h.time >= p.arr - 0.5 && h.time <= p.dep + 0.5);
  if (!near) return `${clock(h.time)}, ${t.between(names[h.from.at], names[h.to.at])}`;
  const times = Math.round(near.arr) === Math.round(near.dep) ? clock(near.dep) : `${clock(near.arr)}–${clock(near.dep)}`;
  const note = !near.stop ? ` (${t.estimated})` : near.request ? ` (${t.request})` : '';
  return `${times} ${names[near.at]}${note}`;
}
