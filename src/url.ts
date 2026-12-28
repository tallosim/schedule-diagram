import type { Lang } from './i18n/index.ts';

/** Everything a shared link restores. Stations are GTFS stop ids, which survive data updates. */
export interface View {
  mode: 'line' | 'route';
  line: string | null;
  from: string | null;
  to: string | null;
  /** A, any via stations, B. Empty strings are places not chosen yet. */
  route: string[];
  /** Null means today */
  date: string | null;
  lang: Lang;
}

export const emptyView = (lang: Lang): View => ({
  mode: 'line',
  line: null,
  from: null,
  to: null,
  route: ['', ''],
  date: null,
  lang,
});

export function parseView(hash: string, fallback: Lang): View {
  const q = new URLSearchParams(hash.replace(/^#/, ''));
  const lang = q.get('lang');
  const route = q.get('route')?.split(',') ?? [];
  const date = q.get('date');
  return {
    mode: q.has('route') ? 'route' : 'line',
    line: q.get('line'),
    from: q.get('from'),
    to: q.get('to'),
    route: route.length >= 2 ? route : ['', ''],
    date: date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    lang: lang === 'hu' || lang === 'en' ? lang : fallback,
  };
}

export function formatView(view: View): string {
  const parts: string[] = [];
  const add = (key: string, value: string | null) => {
    if (value) parts.push(`${key}=${value.split(',').map(encodeURIComponent).join(',')}`);
  };
  if (view.mode === 'route') {
    parts.push(`route=${view.route.map(encodeURIComponent).join(',')}`);
  } else {
    add('line', view.line);
    if (view.line) {
      add('from', view.from);
      add('to', view.to);
    }
  }
  add('date', view.date);
  if (view.lang !== 'hu') add('lang', view.lang);
  return parts.length ? `#${parts.join('&')}` : '#';
}
