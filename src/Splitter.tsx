import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';
import { useTexts } from './i18n/index.ts';

/** Below this width the map sits above the diagram; the stylesheet uses the same limit. */
const STACKED = '(max-width: 860px)';
const [MIN, MAX] = [10, 90];

type Layout = 'x' | 'y';
/** The map's share of the window for each layout, and the train details' share of the diagram's area */
type Shares = Partial<Record<Layout | 'details', number>>;
const KEY = 'menetrendabra.split';

function read(): Shares {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown> | null;
    const share = (v: unknown) => (typeof v === 'number' && v >= MIN && v <= MAX ? v : undefined);
    return { x: share(saved?.x), y: share(saved?.y), details: share(saved?.details) };
  } catch {
    return {};
  }
}

function save(shares: Shares) {
  try {
    localStorage.setItem(KEY, JSON.stringify(shares));
  } catch {
    // Without storage the position lasts until the page is closed.
  }
}

export interface Split {
  style: CSSProperties;
  shares: Shares;
  setShares: (s: Shares) => void;
}

/** The sizes the dividers were dragged to, in percent. */
export function useSplit(): Split {
  const [shares, set] = useState(read);
  const style = {
    ...(shares.x !== undefined && { '--split-x': `${shares.x}%` }),
    ...(shares.y !== undefined && { '--split-y': `${shares.y}%` }),
    ...(shares.details !== undefined && { '--split-details': `${shares.details}%` }),
  } as CSSProperties;
  return {
    style,
    shares,
    setShares: (next) => {
      set(next);
      save(next);
    },
  };
}

interface Props {
  /** The map lies before its divider, the train details after theirs */
  of: 'map' | 'details';
  /** The pane being sized; its parent is the area being divided */
  pane: RefObject<HTMLElement | null>;
  split: Split;
}

export function Splitter({ of, pane, split: { shares, setShares } }: Props) {
  const t = useTexts();
  const [mapLayout, setLayout] = useState<Layout>(() => (matchMedia(STACKED).matches ? 'y' : 'x'));
  const layout = of === 'map' ? mapLayout : 'x';
  const key = of === 'map' ? mapLayout : 'details';
  // Which way the pane grows
  const sign = of === 'map' ? 1 : -1;
  const [now, setNow] = useState(50);
  // Where the pointer would be at size zero, so that the divider does not jump to it
  const grab = useRef<number | null>(null);

  useEffect(() => {
    const media = matchMedia(STACKED);
    const change = () => setLayout(media.matches ? 'y' : 'x');
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);

  /** Pane and area along the divided direction. The stylesheet may have limited the pane's size. */
  const measure = () => {
    const a = pane.current!.getBoundingClientRect();
    const b = pane.current!.parentElement!.getBoundingClientRect();
    return layout === 'x' ? { size: a.width, whole: b.width } : { size: a.height, whole: b.height };
  };
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      const { size, whole } = measure();
      setNow(Math.round((size / whole) * 100));
    });
    observer.observe(pane.current!);
    return () => observer.disconnect();
  }, [layout]);

  const move = (share: number) =>
    setShares({ ...shares, [key]: Math.round(Math.max(MIN, Math.min(MAX, share)) * 10) / 10 });
  const reset = () => setShares({ ...shares, [key]: undefined });
  const along = (e: { clientX: number; clientY: number }) => (layout === 'x' ? e.clientX : e.clientY);

  return (
    <div
      className="splitter"
      role="separator"
      tabIndex={0}
      aria-label={of === 'map' ? t.resize : t.resizeDetails}
      aria-orientation={layout === 'x' ? 'vertical' : 'horizontal'}
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={now}
      title={t.resizeHint}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        grab.current = along(e) - sign * measure().size;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (grab.current === null) return;
        move(((sign * (along(e) - grab.current)) / measure().whole) * 100);
      }}
      onLostPointerCapture={() => {
        grab.current = null;
      }}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        const { size, whole } = measure();
        const share = (size / whole) * 100;
        const [less, more] = layout === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
        if (e.key === less) move(share - sign * 3);
        else if (e.key === more) move(share + sign * 3);
        else if (e.key === 'Home') move(MIN);
        else if (e.key === 'End') move(MAX);
        else if (e.key === 'Enter') reset();
        else return;
        e.preventDefault();
      }}
    />
  );
}
