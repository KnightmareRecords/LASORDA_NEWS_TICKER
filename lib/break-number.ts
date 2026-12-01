// "Break #" tab shown under the ticker (/break). 0 = blank, 1–10 = Break One … Break Ten.

export const MAX_BREAK = 10;

const WORDS = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** "One" for 1, "" for 0 or anything out of range. */
export function breakWord(number: number) {
  return Number.isInteger(number) && number >= 1 && number <= MAX_BREAK ? WORDS[number] : '';
}

/** Dropdown choices: Blank, Break One … Break Ten. */
export const BREAK_CHOICES = WORDS.map((word, number) => ({ number, label: number === 0 ? 'Blank (hide)' : `Break ${word}` }));

/** The break number goes back to this one every day at RESET_HOUR, Los Angeles time (Jay's choice). */
const RESET_BREAK = 1;
const RESET_HOUR = 9;

const pacific = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric' });
function pacificParts(ms: number) {
  const parts = Object.fromEntries(pacific.formatToParts(ms).map(({ type, value }) => [type, Number(value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour };
}

/** The most recent 9:00 AM Pacific at or before `now` (ms), right across daylight saving changes. */
export function latestReset(now: number) {
  const { year, month, day, hour } = pacificParts(now);
  const dayOfReset = hour < RESET_HOUR ? day - 1 : day;
  // Pacific is UTC-7 in summer and UTC-8 in winter: use whichever lands on 9 AM that day.
  const summer = Date.UTC(year, month - 1, dayOfReset, RESET_HOUR + 7);
  return pacificParts(summer).hour === RESET_HOUR ? summer : Date.UTC(year, month - 1, dayOfReset, RESET_HOUR + 8);
}

/** What to show: the saved pick, or Break One once a 9 AM Pacific has passed since it was picked (Blank too). */
export function currentBreak(number: number, setAt: number, now = Date.now()) {
  return setAt < latestReset(now) ? RESET_BREAK : number;
}
