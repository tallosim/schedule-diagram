import { BUS, type Train } from '../shared/types.ts';
import { lineStyle } from './colors.ts';

/** A piece of a train's line as the diagram draws it. */
export function Key({ train, dark }: { train: Pick<Train, 'c' | 'color'>; dark: boolean }) {
  const line = { x1: 2.5, x2: 15.5, y1: 3, y2: 3, strokeDasharray: train.c === BUS ? '3.5 6' : undefined };
  return (
    <svg className="key" style={lineStyle(train, dark)} viewBox="0 0 18 6" aria-hidden>
      <line className="edge" {...line} />
      <line {...line} />
    </svg>
  );
}
