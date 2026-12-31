// Fits the countdown's words and clock to any box shape: stacked in tall boxes, side by side in long, thin ones.
// All text widths are in em (width at font size 1), so the same numbers work at any size.

export const POSITIONS = ['top', 'middle', 'bottom'] as const;
export type CountdownPosition = (typeof POSITIONS)[number];
export const WIDTH_RANGE = { min: 200, max: 1920, default: 600 };
export const HEIGHT_RANGE = { min: 40, max: 600, default: 150 };

export const DIGIT_EM = 0.56;
export const COLON_EM = 0.3;
/** Always sized for "7:00:00", so nothing jumps when the clock drops from 1:00:00 to 59:59. */
const CLOCK_EM = DIGIT_EM * 5 + COLON_EM * 2;

export type CountdownLayout = { inline: boolean; label: number; clock: number; live: number; gap: number; border: number };

/** Font sizes and spacing in px for a box of this size. */
export function layoutCountdown(width: number, height: number, labelEm: number, liveEm: number): CountdownLayout {
  const border = Math.min(6, Math.max(2, height * 0.02));
  const room = Math.max(1, width - 2 * border - 2 * Math.min(height * 0.12, width * 0.04));
  const live = Math.min(height * 0.58, room / liveEm);

  const stackedClock = Math.min(height * 0.5, room / CLOCK_EM);
  const inlineClock = Math.min(height * 0.66, room / (labelEm * 0.7 + 0.4 + CLOCK_EM));
  // Whichever shape makes the clock bigger is the one that suits the box.
  if (inlineClock > stackedClock) return { inline: true, clock: inlineClock, label: inlineClock * 0.7, gap: inlineClock * 0.4, live, border };
  return { inline: false, clock: stackedClock, label: Math.min(stackedClock * 0.44, room / labelEm), gap: stackedClock * 0.1, live, border };
}
