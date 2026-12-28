import { useCallback, useEffect, useState } from 'react';
import { type Base, loadBase, loadTrains } from './data.ts';
import type { Lang } from './i18n/index.ts';
import type { TrainFile } from './shared/types.ts';
import { minutesInHungary, todayInHungary } from './time.ts';
import { formatView, parseView, type View } from './url.ts';

export type Loaded<T> = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; value: T };

export function useBase(): [Loaded<Base>, () => void] {
  const [result, setResult] = useState<Loaded<Base>>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let gone = false;
    setResult({ state: 'loading' });
    loadBase().then(
      (value) => gone || setResult({ state: 'ready', value }),
      () => gone || setResult({ state: 'failed' }),
    );
    return () => {
      gone = true;
    };
  }, [attempt]);
  return [result, () => setAttempt((n) => n + 1)];
}

/** The train files of a section. While new ones load, the state is "loading". */
export function useTrains(files: string[] | null): [Loaded<TrainFile[]>, () => void] {
  const key = files?.join() ?? '';
  const [result, setResult] = useState<{ key: string; loaded: Loaded<TrainFile[]> }>({
    key: '',
    loaded: { state: 'loading' },
  });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!key) return;
    let gone = false;
    setResult({ key, loaded: { state: 'loading' } });
    Promise.all(key.split(',').map(loadTrains)).then(
      (value) => gone || setResult({ key, loaded: { state: 'ready', value } }),
      () => gone || setResult({ key, loaded: { state: 'failed' } }),
    );
    return () => {
      gone = true;
    };
  }, [key, attempt]);
  return [result.key === key ? result.loaded : { state: 'loading' }, () => setAttempt((n) => n + 1)];
}

const DEFAULT_LANG: Lang = 'hu';

/** The view lives in the URL. Choosing a line or route adds a history entry, details replace it. */
export function useView(): [View, (patch: Partial<View>) => void] {
  const [view, setView] = useState(() => parseView(location.hash, DEFAULT_LANG));
  useEffect(() => {
    const read = () => setView(parseView(location.hash, DEFAULT_LANG));
    addEventListener('popstate', read);
    addEventListener('hashchange', read);
    return () => {
      removeEventListener('popstate', read);
      removeEventListener('hashchange', read);
    };
  }, []);
  const update = useCallback((patch: Partial<View>) => {
    const next = { ...parseView(location.hash, DEFAULT_LANG), ...patch };
    const url = formatView(next);
    if ('line' in patch || 'route' in patch || 'mode' in patch) history.pushState(null, '', url);
    else history.replaceState(null, '', url);
    setView(next);
  }, []);
  return [view, update];
}

export function useDark(): boolean {
  const query = '(prefers-color-scheme: dark)';
  const [dark, setDark] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const media = matchMedia(query);
    const read = () => setDark(media.matches);
    media.addEventListener('change', read);
    return () => media.removeEventListener('change', read);
  }, []);
  return dark;
}

/** Date and time in Hungary, updated twice a minute. */
export function useClock(): { today: string; minutes: number } {
  const read = () => ({ today: todayInHungary(), minutes: minutesInHungary() });
  const [now, setNow] = useState(read);
  useEffect(() => {
    const timer = setInterval(() => {
      setNow((old) => {
        const next = read();
        return next.minutes === old.minutes && next.today === old.today ? old : next;
      });
    }, 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
