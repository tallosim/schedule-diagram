import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTexts } from '../i18n/index.ts';
import type { Section } from '../route/section.ts';
import type { Station } from '../shared/types.ts';
import { clock } from '../time.ts';
import { draw, readTheme } from './draw.ts';
import type { Point, Run } from './runs.ts';
import { TrainName } from './TrainName.tsx';
import { fullWindow, pan, placeLabels, type Plot, timeSteps, toK, toT, toX, toY, zoom } from './scale.ts';

interface Props {
  name: string;
  section: Section;
  stations: Station[];
  runs: Run[];
  now: number | null;
  dark: boolean;
  selected: string | null;
  onSelect: (key: string | null) => void;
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

export function Diagram({ name, section, stations, runs, now, dark, selected, onSelect }: Props) {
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

  const names = useMemo(() => section.stations.map((s) => stations[s].name), [section, stations]);
  const narrow = size.width < 560;
  const longest = Math.max(...names.map((n) => n.length));
  // The km column stands between the names and the plot, clear of the first time label,
  // which is centred on the plot's edge.
  const kmGap = 24;
  const kmWidth = t.km(length).length * 6.4 + 10 + kmGap - 8;
  const plot: Plot = useMemo(() => {
    const left = Math.min(narrow ? 104 : 190, longest * 6.4 + 18) + kmWidth;
    return { left, top: 26, width: Math.max(50, size.width - left - 10), height: Math.max(50, size.height - 34) };
  }, [size, narrow, longest, kmWidth]);

  const importance = useMemo(() => {
    const stops = section.stations.map(() => 0);
    for (const r of runs) for (const p of r.pieces.flat()) if (p.stop) stops[p.at]++;
    stops[0] = stops[stops.length - 1] = Infinity;
    return stops;
  }, [runs, section]);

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
      theme: readTheme(c),
    });
  }, [size, win, plot, runs, section, labelled, hover, selected, now, dark]);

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
  const maxChars = Math.floor((plot.left - kmWidth - 14) / 6.2);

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
        {ticks.map((m) => (
          <text key={m} x={toX(win, plot, m)} y={16} textAnchor={toX(win, plot, m) > size.width - 20 ? 'end' : 'middle'} dx={toX(win, plot, m) > size.width - 20 ? size.width - 2 - toX(win, plot, m) : 0} className="tick">
            {m === 1440 ? '24:00' : clock(m)}
          </text>
        ))}
        <text x={plot.left - kmGap} y={16} textAnchor="end">
          km
        </text>
        {names.map(
          (n, i) =>
            visible[i] &&
            labelled.has(i) && (
              <g key={section.stations[i]}>
                <text
                  x={plot.left - 8 - kmWidth}
                  y={ys[i] + 4}
                  textAnchor="end"
                  className={hover && (hover.from.at === i || hover.to.at === i) ? 'station on' : 'station'}
                >
                  {n.length > maxChars ? `${n.slice(0, maxChars - 1)}…` : n}
                </text>
                <text x={plot.left - kmGap} y={ys[i] + 4} textAnchor="end" className="distance">
                  {t.km(section.km[i])}
                </text>
              </g>
            ),
        )}
        {now !== null && now >= win.t0 && now <= win.t1 && (
          <text x={toX(win, plot, now) + 4} y={plot.top + 1} className="now">
            {t.now}
          </text>
        )}
      </svg>
      {hover && !moved.current && (
        <div
          className="tip"
          style={{
            left: Math.min(hover.x + 14, size.width - 230),
            top: hover.y > size.height - 110 ? hover.y - 96 : hover.y + 14,
          }}
        >
          <strong>
            <i className={`key c${hover.run.train.c}`} />
            <TrainName train={hover.run.train} />
          </strong>
          <span>→ {hover.run.train.to}</span>
          <span>{where(hover, names, t)}</span>
        </div>
      )}
      <div className="zoom">
        <button type="button" aria-label={t.zoomIn} title={t.zoomIn} onClick={() => zoomAt(...middle, 0.6, 1)}>
          +
        </button>
        <button type="button" aria-label={t.zoomOut} title={t.zoomOut} onClick={() => zoomAt(...middle, 1.6, 1)}>
          −
        </button>
        <button type="button" aria-label={t.reset} title={t.reset} onClick={() => setWin(fullWindow(length))}>
          ⤢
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
