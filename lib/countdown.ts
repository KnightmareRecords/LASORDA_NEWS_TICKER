// Daily countdown to the show (/countdown, its own OBS browser source). Times are Los Angeles time.

/** 4 PM, in minutes after midnight Pacific. The start time can be changed in the control panel. */
export const DEFAULT_START_MINUTES = 16 * 60;
/** The countdown appears this long before the start (9 AM for a 4 PM show). */
const SHOW_BEFORE_SECONDS = 7 * 3600;
/** How long the "live" message stays up after the start before the overlay clears itself. */
const LIVE_SECONDS = 5 * 60;

export const DEFAULT_COUNTDOWN_TEXT = 'Auctions start in';
export const LIVE_TEXT = "We're live!";
export const MAX_COUNTDOWN_TEXT = 32;

export type CountdownColors = { accentColor: string; backgroundColor: string; textColor: string };
export type CountdownState = { phase: 'counting' | 'live' | 'off'; clock: string };

const two = (value: number) => String(value).padStart(2, '0');

const pacific = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric' });
const pacificParts = (ms: number) => Object.fromEntries(pacific.formatToParts(ms).map(({ type, value }) => [type, Number(value)]));

/** Whole seconds until the show: negative while "live" is up, then counting to the next day's start. */
export function secondsToStart(now: number, startMinutes = DEFAULT_START_MINUTES) {
  const { year, month, day } = pacificParts(now);
  const hour = Math.floor(startMinutes / 60);
  // Yesterday's start still counts just after midnight (a late show's "live" message).
  for (const offset of [-1, 0, 1]) {
    // Pacific is UTC-7 in summer and UTC-8 in winter: use whichever lands on the right hour that day.
    const summer = Date.UTC(year, month - 1, day + offset, hour + 7, startMinutes % 60);
    const start = pacificParts(summer).hour === hour ? summer : summer + 3_600_000;
    const left = Math.ceil((start - now) / 1000);
    if (left > -LIVE_SECONDS) return left;
  }
  return Infinity;
}

/** What the overlay shows with this many seconds left. */
export function countdownState(left: number): CountdownState {
  if (left > SHOW_BEFORE_SECONDS || left <= -LIVE_SECONDS) return { phase: 'off', clock: '' };
  if (left <= 0) return { phase: 'live', clock: '' };
  const hours = Math.floor(left / 3600);
  const rest = `${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  return { phase: 'counting', clock: hours ? `${hours}:${rest}` : rest };
}

/** 960 → "16:00", the value a time field uses. */
export const minutesToField = (minutes: number) => `${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;

/** "16:00" → 960; null for an empty or unfinished time field. */
export function fieldToMinutes(value: string) {
  const match = /^([01]\d|2[0-3]):([0-5]\d)/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

/** 960 → "4:00 PM". */
export const minutesToLabel = (minutes: number) => `${Math.floor(minutes / 60) % 12 || 12}:${two(minutes % 60)} ${minutes < 720 ? 'AM' : 'PM'}`;

/** When the countdown first appears, e.g. "9:00 AM". */
export const appearsLabel = (startMinutes: number) => minutesToLabel((startMinutes - SHOW_BEFORE_SECONDS / 60 + 1440) % 1440);
