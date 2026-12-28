import { type CSSProperties, type RefObject, useEffect, useRef, useState } from 'react';
import { useTexts } from './i18n/index.ts';

/** Below this width the map sits above the diagram; the stylesheet uses the same limit. */
const STACKED = '(max-width: 860px)';
const [MIN, MAX] = [10, 90];

type Layout = 'x' | 'y';
type Shares = Partial<Record<Layout, number>>;
const KEY = 'menetrendabra.split';

function read(): Shares {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown> | null;
    const share = (v: unknown) => (typeof v === 'number' && v >= MIN && v <= MAX ? v : undefined);
    return { x: share(saved?.x), y: share(saved?.y) };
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

/** The map's share of the window in percent, for side by side and stacked layouts. */
export function useSplit(): { style: CSSProperties; shares: Shares; setShares: (s: Shares) => void } {
  const [shares, set] = useState(read);
  const style = {
    ...(shares.x !== undefined && { '--split-x': `${shares.x}%` }),
    ...(shares.y !== undefined && { '--split-y': `${shares.y}%` }),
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
  /** The pane before the divider; its parent is the area being divided */
  pane: RefObject<HTMLElement | null>;
  shares: Shares;
  onChange: (shares: Shares) => void;
}

export function Splitter({ pane, shares, onChange }: Props) {
  const t = useTexts();
  const [layout, setLayout] = useState<Layout>(() => (matchMedia(STACKED).matches ? 'y' : 'x'));
  const [now, setNow] = useState(50);
  // Where on the divider it was grabbed, so that it does not jump to the pointer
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
    return layout === 'x'
      ? { start: b.left, size: a.width, whole: b.width }
      : { start: b.top, size: a.height, whole: b.height };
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
    onChange({ ...shares, [layout]: Math.round(Math.max(MIN, Math.min(MAX, share)) * 10) / 10 });
  const reset = () => onChange({ ...shares, [layout]: undefined });
  const along = (e: { clientX: number; clientY: number }) => (layout === 'x' ? e.clientX : e.clientY);

  return (
    <div
      className="splitter"
      role="separator"
      tabIndex={0}
      aria-label={t.resize}
      aria-orientation={layout === 'x' ? 'vertical' : 'horizontal'}
      aria-valuemin={MIN}
      aria-valuemax={MAX}
      aria-valuenow={now}
      title={t.resizeHint}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        const { start, size } = measure();
        grab.current = along(e) - start - size;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        if (grab.current === null) return;
        const { start, whole } = measure();
        move(((along(e) - grab.current - start) / whole) * 100);
      }}
      onLostPointerCapture={() => {
        grab.current = null;
      }}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        const { size, whole } = measure();
        const share = (size / whole) * 100;
        const [less, more] = layout === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
        if (e.key === less) move(share - 3);
        else if (e.key === more) move(share + 3);
        else if (e.key === 'Home') move(MIN);
        else if (e.key === 'End') move(MAX);
        else if (e.key === 'Enter') reset();
        else return;
        e.preventDefault();
      }}
    />
  );
}
