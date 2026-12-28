import type { CSSProperties } from 'react';
import type { Train } from '../shared/types.ts';

/** Relative luminance of #rrggbb, 0 black to 1 white */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The feed's colours are used as they are, but its yellows would vanish on a white page and its
 * black on a dark one. Those get a thin edge: a darker shade, or on a dark page the route's text
 * colour, which makes the black Z72 black and yellow.
 */
export function edgeOf([color, text]: NonNullable<Train['color']>, dark: boolean): string | undefined {
  const light = luminance(color);
  if (dark) return light < 0.05 ? text : undefined;
  return light > 0.4 ? `color-mix(in srgb, ${color} 55%, #000)` : undefined;
}

/** A train's colour for the stylesheet: the feed's, or that of its category where the feed has none. */
export function lineStyle({ c, color }: Pick<Train, 'c' | 'color'>, dark: boolean): CSSProperties {
  return {
    '--line': color?.[0] ?? `var(--cat-${c})`,
    ...(color && { '--edge': edgeOf(color, dark) }),
  } as CSSProperties;
}
