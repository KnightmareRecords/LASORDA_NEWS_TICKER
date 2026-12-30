// Daily countdown to the show (/countdown, its own OBS browser source). Times are Los Angeles time.

/** The show starts at 4 PM Pacific. */
const START_SECONDS = 16 * 3600;
/** The countdown appears at 9 AM Pacific, the same moment the break number resets. */
const COUNT_FROM_SECONDS = 7 * 3600;
/** How long the "live" message stays up after 4 PM before the overlay clears itself. */
const LIVE_SECONDS = 5 * 60;

export const DEFAULT_COUNTDOWN_TEXT = 'Auctions start in';
export const LIVE_TEXT = "We're live!";
export const MAX_COUNTDOWN_TEXT = 32;

export type CountdownState = { phase: 'counting' | 'live' | 'off'; clock: string };

const pacific = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric', minute: 'numeric', second: 'numeric' });

/**
 * Whole seconds until today's 4 PM Pacific (negative after it). Clock changes happen at 2 AM, before
 * the countdown shows, so the time of day alone is enough in both summer and winter.
 */
export function secondsToStart(now: number) {
  const parts = Object.fromEntries(pacific.formatToParts(now).map(({ type, value }) => [type, Number(value)]));
  return START_SECONDS - (parts.hour * 3600 + parts.minute * 60 + parts.second);
}

/** What the overlay shows with this many seconds left. */
export function countdownState(left: number): CountdownState {
  if (left > COUNT_FROM_SECONDS || left <= -LIVE_SECONDS) return { phase: 'off', clock: '' };
  if (left <= 0) return { phase: 'live', clock: '' };
  const two = (value: number) => String(value).padStart(2, '0');
  const hours = Math.floor(left / 3600);
  const rest = `${two(Math.floor(left / 60) % 60)}:${two(left % 60)}`;
  return { phase: 'counting', clock: hours ? `${hours}:${rest}` : rest };
}
