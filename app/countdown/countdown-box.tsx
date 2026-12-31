'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { LIVE_TEXT, type CountdownColors } from '@/lib/countdown';
import { COLON_EM, DIGIT_EM, layoutCountdown } from '@/lib/countdown-layout';

const FONT = "'Ticker Display', Impact, 'Arial Narrow Bold', sans-serif";
const LABEL_SPACING = 0.06;
const LIVE_SPACING = 0.04;

let canvas: CanvasRenderingContext2D | null = null;
/** Width of a line at font size 1, as drawn (capitals plus letter spacing). */
function textEm(text: string, spacing: number) {
  canvas ??= document.createElement('canvas').getContext('2d');
  const upper = text.toUpperCase();
  if (!canvas) return upper.length * (0.6 + spacing);
  canvas.font = `100px ${FONT}`;
  return Math.max(1, canvas.measureText(upper).width / 100 + upper.length * spacing);
}

type Props = { on: boolean; live: boolean; text: string; clock: string; colors: CountdownColors; opacity: number; width: number; height: number };

/** The countdown box itself, used by /countdown and the control-panel preview. Draws at exactly width × height px. */
export function CountdownBox({ on, live, text, clock, colors, opacity, width, height }: Props) {
  // Text is measured with the real font, so measure again once it has loaded.
  const [, setFontReady] = useState(false);
  useEffect(() => {
    let current = true;
    document.fonts.load(`100px ${FONT}`).then(() => { if (current) setFontReady(true); }, () => { /* the fallback font is measured instead */ });
    return () => { current = false; };
  }, []);

  const layout = layoutCountdown(width, height, textEm(text, LABEL_SPACING), textEm(LIVE_TEXT, LIVE_SPACING));
  const style = {
    '--cd-accent': colors.accentColor, '--cd-bg': colors.backgroundColor, '--cd-text': colors.textColor, '--cd-opacity': `${opacity}%`,
    width, height, gap: layout.gap, borderWidth: layout.border, flexDirection: layout.inline ? 'row' : 'column', fontFamily: FONT,
  } as CSSProperties;
  return (
    <div className={`countdown-box${on ? ' is-on' : ''}`} style={style} aria-hidden={!on}>
      {live ? (
        <span className="countdown-live" style={{ fontSize: layout.live, letterSpacing: `${LIVE_SPACING}em` }}>{LIVE_TEXT}</span>
      ) : (
        <>
          <span className="countdown-label" style={{ fontSize: layout.label, letterSpacing: `${LABEL_SPACING}em` }}>{text}</span>
          {/* Every digit gets the same width, so the clock doesn't wobble as it counts. */}
          <span className="countdown-clock" style={{ fontSize: layout.clock }} role="timer" aria-label={clock}>
            {clock.split('').map((char, index) => (
              <span key={clock.length - index} style={{ width: `${char === ':' ? COLON_EM : DIGIT_EM}em` }}>{char}</span>
            ))}
          </span>
        </>
      )}
    </div>
  );
}
