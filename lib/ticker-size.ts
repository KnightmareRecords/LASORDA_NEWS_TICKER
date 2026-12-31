// Size and position of the news ticker bar inside its OBS source. 0 = automatic: height from the text
// size, width of the whole source, which is exactly how the ticker looked before these settings existed.
import type { CountdownPosition } from '@/lib/countdown-layout';

export type BarSize = { fontSize: number; barHeight: number; barWidth: number; barPosition: CountdownPosition };

export const BAR_HEIGHT = { min: 30, max: 160 };
export const BAR_WIDTH = { min: 600, max: 1920 };
export const TEXT_SIZE = { min: 18, max: 96 };
/** Automatic bar height: 25px text → 42px bar. */
const HEIGHT_PER_TEXT = 1.68;
/** The team panels are 1.35× the text, so the bar has to stay a little taller than that. */
const TIGHTEST = 1.4;

export const barHeightOf = ({ barHeight, fontSize }: Pick<BarSize, 'barHeight' | 'fontSize'>) => barHeight || fontSize * HEIGHT_PER_TEXT;

/** Text size that suits a bar of this height. */
export const textForHeight = (height: number) => Math.max(TEXT_SIZE.min, Math.round(height / HEIGHT_PER_TEXT));

/** Largest text that still fits in a bar of this height. */
export const maxTextFor = (height: number) => Math.min(TEXT_SIZE.max, Math.max(TEXT_SIZE.min, Math.floor(height / TIGHTEST)));

const isCustom = ({ barHeight, barWidth, barPosition }: BarSize) => barHeight > 0 || barWidth > 0 || barPosition !== 'top';

/** OBS source height the previews use: bar + break tab, or room for the largest bar once a size is chosen. */
export const SOURCE_HEIGHT = 110;
export const LARGE_SOURCE_HEIGHT = 300;
export const previewSourceHeight = (size: BarSize) => (isCustom(size) ? LARGE_SOURCE_HEIGHT : SOURCE_HEIGHT);

/** CSS variables for .ticker-stage. */
export function barStyle(size: BarSize): Record<string, string> {
  const { barHeight, barWidth, barPosition } = size;
  const text = barHeight ? Math.min(size.fontSize, maxTextFor(barHeight)) : size.fontSize;
  return {
    '--ticker-size': `${text}px`,
    '--bar-h': barHeight ? `${barHeight}px` : `calc(var(--ticker-size, 25px) * ${HEIGHT_PER_TEXT})`,
    '--bar-w': barWidth ? `min(${barWidth}px, 100vw)` : '100vw',
    '--bar-top': barPosition === 'top' ? '0px' : `max(0px, calc((100vh - var(--bar-h) - var(--tab-h)) * ${barPosition === 'middle' ? 0.5 : 1}))`,
    // Spacing and borders grow with text beyond the old maximum of 36px; up to there nothing changes.
    '--grow': String(Math.max(1, text / 36)),
  };
}
