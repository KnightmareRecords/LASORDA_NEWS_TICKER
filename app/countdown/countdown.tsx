'use client';

// Daily countdown to the 4 PM Pacific show. Its own OBS browser source, so it moves independently of
// the ticker. It fills whatever size the source is (designed for 600×150) and uses the ticker's colors.
// Live-stream rule: a failed request never shows anything new — the overlay keeps what it had, and the
// clock itself needs no network once the page is open.

import { useEffect, useState, type CSSProperties } from 'react';
import { countdownState, DEFAULT_COUNTDOWN_TEXT, LIVE_TEXT, secondsToStart } from '@/lib/countdown';
import { createJsonPoller } from '@/lib/ticker-runtime';

const POLL_MS = 15_000;
/** Follow the server's clock only when this computer's is clearly off, so small network delays never make it jump. */
const CLOCK_TOLERANCE_MS = 1500;

type Settings = { enabled: boolean; text: string; accentColor: string; backgroundColor: string; textColor: string };
type Answer = Partial<Settings> & { now?: number };

export function Countdown() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  // The last thing on screen, kept while the overlay fades out.
  const [shown, setShown] = useState<{ live: boolean; clock: string }>({ live: false, clock: '' });

  useEffect(() => {
    // ?left=600 pretends the show starts 600 seconds after the page opens (previews, positioning in OBS, testing).
    const param = new URLSearchParams(window.location.search).get('left');
    const pretend = param !== null && Number.isFinite(Number(param)) ? Number(param) : null;
    const opened = Date.now();
    let clockOffset = 0;

    const tick = () => {
      const next = pretend === null ? secondsToStart(Date.now() + clockOffset) : Math.ceil(pretend - (Date.now() - opened) / 1000);
      setLeft(next);
      const { phase, clock } = countdownState(next);
      if (phase !== 'off') {
        const live = phase === 'live';
        setShown((old) => (old.live === live && old.clock === clock ? old : { live, clock }));
      }
    };
    const poll = createJsonPoller();
    const load = async () => {
      const asked = Date.now();
      try {
        const data = await poll<Answer>('/api/countdown');
        if (typeof data.now === 'number') {
          const offset = data.now - (asked + Date.now()) / 2;
          if (Math.abs(offset - clockOffset) > CLOCK_TOLERANCE_MS) clockOffset = offset;
        }
        if (typeof data.enabled !== 'boolean') return;
        setSettings({
          enabled: data.enabled,
          text: data.text || DEFAULT_COUNTDOWN_TEXT,
          accentColor: data.accentColor || '#ffb000',
          backgroundColor: data.backgroundColor || '#0a0e16',
          textColor: data.textColor || '#ffffff',
        });
      } catch { /* keep what is showing */ }
    };
    tick();
    void load();
    const tickTimer = setInterval(tick, 200);
    const pollTimer = setInterval(load, POLL_MS);
    return () => { clearInterval(tickTimer); clearInterval(pollTimer); };
  }, []);

  const on = Boolean(settings?.enabled) && left !== null && countdownState(left).phase !== 'off';
  const style = settings
    ? ({ '--cd-accent': settings.accentColor, '--cd-bg': settings.backgroundColor, '--cd-text': settings.textColor } as CSSProperties)
    : undefined;
  return (
    <main className="countdown-stage" style={style}>
      <div className={`countdown-box${on ? ' is-on' : ''}`} aria-hidden={!on}>
        {shown.live ? (
          <span className="countdown-live">{LIVE_TEXT}</span>
        ) : (
          <>
            <span className="countdown-label">{settings?.text ?? DEFAULT_COUNTDOWN_TEXT}</span>
            {/* Every digit gets the same width, so the clock doesn't wobble as it counts. */}
            <span className="countdown-clock" role="timer" aria-label={shown.clock}>
              {shown.clock.split('').map((char, index) => (
                <span key={shown.clock.length - index} className={char === ':' ? 'countdown-colon' : 'countdown-digit'}>{char}</span>
              ))}
            </span>
          </>
        )}
      </div>
    </main>
  );
}
