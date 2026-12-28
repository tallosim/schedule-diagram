/** Day masks: which dates a train runs, as a hex string with four days per digit. */
const DAY = 86_400_000;

export const dayNumber = (iso: string): number => Date.parse(`${iso}T00:00:00Z`) / DAY;
export const isoDay = (day: number): string => new Date(day * DAY).toISOString().slice(0, 10);
export const addDays = (iso: string, n: number): string => isoDay(dayNumber(iso) + n);

/** Monday = 0 */
export const weekday = (day: number): number => (((day + 3) % 7) + 7) % 7;

export function toMask(days: Uint8Array): string {
  let out = '';
  for (let i = 0; i < days.length; i += 4) {
    out += (
      ((days[i] ?? 0) << 3) | ((days[i + 1] ?? 0) << 2) | ((days[i + 2] ?? 0) << 1) | (days[i + 3] ?? 0)
    ).toString(16);
  }
  return out;
}

export function runsOn(mask: string, index: number): boolean {
  if (index < 0 || index >= mask.length * 4) return false;
  return ((parseInt(mask[index >> 2], 16) >> (3 - (index & 3))) & 1) === 1;
}
