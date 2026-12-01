// The AI only writes new lines around Jay's shows. Cloudflare's free AI allowance behaves like a rolling
// 24-hour limit (seen 2026-11-30), so lines written overnight and in the morning used it up before and
// during streams. Outside these hours saved AI lines still air; new stories air in their original wording.

/** Los Angeles time, start included, end not: 2 PM up to midnight. */
export const AI_START_HOUR = 14;
export const AI_END_HOUR = 24;
export const AI_HOURS_LABEL = '2 PM to midnight Pacific';

const pacificHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: 'numeric' });

export function inAiHours(now = Date.now()) {
  const hour = Number(pacificHour.format(now));
  return hour >= AI_START_HOUR && hour < AI_END_HOUR;
}
