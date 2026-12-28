const TZ = 'Europe/Budapest';

/** Today's date in Hungary, YYYY-MM-DD, wherever the browser is. */
export const todayInHungary = (now = new Date()): string =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: TZ }).format(now);

/** Minutes after midnight in Hungary. */
export function minutesInHungary(now = new Date()): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })
    .format(now)
    .split(':')
    .map(Number);
  return h * 60 + m;
}

export function clock(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Lower case without accents, so "gyor" finds "Győr". */
export const fold = (text: string): string =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
