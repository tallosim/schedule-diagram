import type { Timetable } from '../../src/shared/types.ts';

export interface Listed extends Timetable {
  /** The lines it is about, in lower case; none for the book of the whole network */
  refs: string[];
}

const FILES = 'https://www.mavcsoport.hu/sites/default/files/';
const MONTHS = [
  'január', 'február', 'március', 'április', 'május', 'június',
  'július', 'augusztus', 'szeptember', 'október', 'november', 'december',
];

/** "2027. április 25-ig és 2027. szeptember 20-tól": an end that is not given is left empty. */
function validity(text: string): [from: string, to: string][] {
  const ranges: [string, string][] = [];
  for (const [, year, month, day, end] of text.matchAll(/(\d{4})\.\s*(\p{L}+)\s*(\d+)-(t[óő]l|ig)/gu)) {
    const m = MONTHS.indexOf(month.toLowerCase()) + 1;
    if (m === 0) throw new Error(`Unknown month in "${text}"`);
    const date = `${year}-${String(m).padStart(2, '0')}-${day.padStart(2, '0')}`;
    const open = ranges.at(-1);
    if (end !== 'ig') ranges.push([date, '']);
    else if (open && !open[1]) open[1] = date;
    else ranges.push(['', date]);
  }
  return ranges;
}

/** Reads the links of MÁV's timetable page. */
export function readPage(html: string): Listed[] {
  const listed: Listed[] = [];
  for (const [, url, content] of html.matchAll(/<a\s[^>]*?href="([^"]+\.pdf)"[^>]*>(.*?)<\/a>/gs)) {
    const text = content.replace(/<[^>]+>/g, '').replace(/&nbsp;|\s+/g, ' ').replaceAll('&amp;', '&').trim();
    const days = validity(text);
    if (!url.startsWith(FILES) || !days.length) continue;
    // "45-ös vonal: … / 46-os vonal: …", "30a vonal: …", "131A — 131-es vonal (TramTrain): …"
    const refs = [...text.matchAll(/(?<![\w-])(\d+[a-z]?)(?:-[aeoö]s)?(?= vonal| — \d)/gi)].map((m) => m[1]);
    // Any other document on the page is not a timetable we know how to use.
    if (!refs.length && !/^\d{4}-\d{4}\. évi .*vasúti .*menetrend/.test(text)) continue;
    listed.push({ label: refs.join('/'), url, days, refs: refs.map((r) => r.toLowerCase()) });
  }
  // Open ends reach to the first and the last day of the whole timetable.
  const dates = listed.flatMap((l) => l.days.flat()).filter(Boolean).sort();
  for (const { days } of listed) {
    for (const range of days) {
      range[0] ||= dates[0];
      range[1] ||= dates.at(-1)!;
    }
  }
  return listed;
}

/**
 * The timetables of a line. MÁV prints the Budapest end of some lines on its own, as 30a, 40a, 80a
 * or 100a, and some branches with the main line, as 1d with 1. `known` has all lines of the app.
 */
export function timetablesOf(ref: string, listed: Listed[], known: Set<string>): Timetable[] {
  const of = (...refs: string[]) =>
    listed.filter((l) => l.refs.some((r) => refs.includes(r))).map(({ refs: _, ...timetable }) => timetable);
  const own = ref.toLowerCase();
  const suburban = `${own}a`;
  const found = known.has(suburban) ? of(own) : of(own, suburban);
  return found.length ? found : of(own.replace(/[a-z]$/, ''));
}
