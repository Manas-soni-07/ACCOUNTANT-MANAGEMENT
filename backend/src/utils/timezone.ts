import { env } from '../config/env';

/**
 * Formats a Date into YYYY-MM-DD in the configured office/app timezone (default Asia/Kolkata).
 */
export function getDateKeyInTimezone(
  date: Date,
  timeZone = env.APP_TIMEZONE
): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Returns the timezone offset in minutes for a given Date in the configured timezone.
 */
function getTimezoneOffsetMinutes(date: Date, timeZone = env.APP_TIMEZONE): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const y = Number.parseInt(parts.find((p) => p.type === 'year')?.value ?? '0', 10);
  const m = Number.parseInt(parts.find((p) => p.type === 'month')?.value ?? '1', 10);
  const d = Number.parseInt(parts.find((p) => p.type === 'day')?.value ?? '1', 10);
  let hh = Number.parseInt(parts.find((p) => p.type === 'hour')?.value ?? '0', 10);
  if (hh === 24) hh = 0;
  const mm = Number.parseInt(parts.find((p) => p.type === 'minute')?.value ?? '0', 10);
  const ss = Number.parseInt(parts.find((p) => p.type === 'second')?.value ?? '0', 10);

  const asUtc = Date.UTC(y, m - 1, d, hh, mm, ss);
  return Math.round((asUtc - date.getTime()) / 60000);
}

/**
 * Converts a local calendar date (YYYY-MM-DD) and time (HH:mm:ss) in the configured
 * timezone into a UTC Date.
 */
export function zonedDateTimeToUtc(
  dateIso: string,
  hours = 0,
  minutes = 0,
  seconds = 0,
  ms = 0,
  timeZone = env.APP_TIMEZONE
): Date {
  const [yStr = '2026', mStr = '01', dStr = '01'] = dateIso.split('-');
  const y = Number.parseInt(yStr, 10);
  const m = Number.parseInt(mStr, 10);
  const d = Number.parseInt(dStr, 10);

  const approxUtc = new Date(Date.UTC(y, m - 1, d, hours, minutes, seconds, ms));
  const offsetMinutes = getTimezoneOffsetMinutes(approxUtc, timeZone);
  return new Date(approxUtc.getTime() - offsetMinutes * 60000);
}

export function getStartOfDayInOfficeTz(
  date: Date,
  timeZone = env.APP_TIMEZONE
): Date {
  const dateKey = getDateKeyInTimezone(date, timeZone);
  return zonedDateTimeToUtc(dateKey, 0, 0, 0, 0, timeZone);
}

export function getEndOfDayInOfficeTz(
  date: Date,
  timeZone = env.APP_TIMEZONE
): Date {
  const dateKey = getDateKeyInTimezone(date, timeZone);
  return zonedDateTimeToUtc(dateKey, 23, 59, 59, 999, timeZone);
}

export function addCalendarDaysToDateKey(dateKey: string, days: number): string {
  const [yStr = '2026', mStr = '01', dStr = '01'] = dateKey.split('-');
  const dt = new Date(
    Date.UTC(
      Number.parseInt(yStr, 10),
      Number.parseInt(mStr, 10) - 1,
      Number.parseInt(dStr, 10) + days
    )
  );
  return dt.toISOString().slice(0, 10);
}
