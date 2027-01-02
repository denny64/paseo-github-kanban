// No imports: the test runs this file directly under Node's type stripping.

export const UNITS = ["day", "week", "month", "year"] as const;
export type Unit = (typeof UNITS)[number];
export type Every = { count: number; unit: Unit };

// Times are kept as the clock on the wall ("2027-02-02T09:00") plus a time zone, so 9:00
// stays 9:00 when the clocks change, whatever zone the daemon runs in.
const WALL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

// The wall time as if it were UTC, or null when there is no such date.
function parse(wall: string): Date | null {
  const match = WALL.exec(wall);
  const date = match && new Date(`${wall}:00Z`);
  // Some engines turn 30 February into 2 March.
  return date && !Number.isNaN(date.getTime()) && format(date) === wall ? date : null;
}
const format = (date: Date) => date.toISOString().slice(0, 16);
export const isWall = (wall: string) => parse(wall) !== null;

// The n-th time after the first. Counted from the first, so the 31st comes back after a short month.
export function occurrence(start: string, { count, unit }: Every, n: number): string {
  const date = parse(start)!;
  const steps = count * n;
  if (unit === "day" || unit === "week") {
    date.setUTCDate(date.getUTCDate() + steps * (unit === "week" ? 7 : 1));
    return format(date);
  }
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + steps * (unit === "year" ? 12 : 1));
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return format(date);
}

// How far a zone's clock is ahead of UTC at a moment.
function offset(at: number, zone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: zone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric",
  }).formatToParts(at);
  const part = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return Date.UTC(part("year"), part("month") - 1, part("day"), part("hour"), part("minute"), part("second")) - Math.floor(at / 1000) * 1000;
}

export function wallToTime(wall: string, zone: string): number {
  const utc = parse(wall)!.getTime();
  const guess = utc - offset(utc, zone);
  return utc - offset(guess, zone);
}

// The first time that is still to come. What was missed in between is not made up for.
export function nextRun(start: string, every: Every, zone: string, now: number): string {
  let n = 0;
  while (wallToTime(occurrence(start, every, n), zone) <= now) n += 1;
  return new Date(wallToTime(occurrence(start, every, n), zone)).toISOString();
}

export const everyLabel = ({ count, unit }: Every) => (count === 1 ? `Every ${unit}` : `Every ${count} ${unit}s`);

// A moment as this device's clock shows it.
export function wallOf(date: Date): string {
  return format(new Date(date.getTime() - date.getTimezoneOffset() * 60_000));
}

// What a new plan starts with: one period from now, at the given time of day.
export const firstRun = (every: Every, now: Date, time = "09:00") => `${occurrence(wallOf(now), every, 1).slice(0, 10)}T${time}`;
