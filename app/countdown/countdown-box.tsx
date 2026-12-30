import type { CSSProperties } from 'react';
import { LIVE_TEXT, type CountdownColors } from '@/lib/countdown';

/** The countdown box itself, used by /countdown and the control-panel preview. Sized by --u (see globals.css). */
export function CountdownBox({ on, live, text, clock, colors, opacity }: { on: boolean; live: boolean; text: string; clock: string; colors: CountdownColors; opacity: number }) {
  const style = { '--cd-accent': colors.accentColor, '--cd-bg': colors.backgroundColor, '--cd-text': colors.textColor, '--cd-opacity': `${opacity}%` } as CSSProperties;
  return (
    <div className={`countdown-box${on ? ' is-on' : ''}`} style={style} aria-hidden={!on}>
      {live ? (
        <span className="countdown-live">{LIVE_TEXT}</span>
      ) : (
        <>
          <span className="countdown-label">{text}</span>
          {/* Every digit gets the same width, so the clock doesn't wobble as it counts. */}
          <span className="countdown-clock" role="timer" aria-label={clock}>
            {clock.split('').map((char, index) => (
              <span key={clock.length - index} className={char === ':' ? 'countdown-colon' : 'countdown-digit'}>{char}</span>
            ))}
          </span>
        </>
      )}
    </div>
  );
}
