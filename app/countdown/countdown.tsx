'use client';

// Daily countdown to the show (4 PM Pacific unless changed in the control panel). Its own OBS browser source, so it moves independently of
// the ticker. The box is drawn at the size set in the control panel, never larger than the OBS source.
// Live-stream rule: a failed request never shows anything new — the overlay keeps what it had, and the
// clock itself needs no network once the page is open.

import { useEffect, useState } from 'react';
import { CountdownBox } from './countdown-box';
import { countdownState, DEFAULT_COUNTDOWN_TEXT, DEFAULT_START_MINUTES, secondsToStart, type CountdownColors } from '@/lib/countdown';
import { HEIGHT_RANGE, WIDTH_RANGE, type CountdownPosition } from '@/lib/countdown-layout';
import { createJsonPoller } from '@/lib/ticker-runtime';

const POLL_MS = 15_000;
/** Follow the server's clock only when this computer's is clearly off, so small network delays never make it jump. */
const CLOCK_TOLERANCE_MS = 1500;

type Settings = CountdownColors & { enabled: boolean; text: string; opacity: number; width: number; height: number; position: CountdownPosition };
type Answer = Partial<Settings> & { startMinutes?: number; now?: number };

export function Countdown() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [source, setSource] = useState({ width: 0, height: 0 });
  // The last thing on screen, kept while the overlay fades out.
  const [shown, setShown] = useState<{ live: boolean; clock: string }>({ live: false, clock: '' });

  useEffect(() => {
    // ?left=600 pretends the show starts 600 seconds after the page opens (previews, positioning in OBS, testing).
    const param = new URLSearchParams(window.location.search).get('left');
    const pretend = param !== null && Number.isFinite(Number(param)) ? Number(param) : null;
    const opened = Date.now();
    let clockOffset = 0;
    let startMinutes = DEFAULT_START_MINUTES;

    const tick = () => {
      const next = pretend === null ? secondsToStart(Date.now() + clockOffset, startMinutes) : Math.ceil(pretend - (Date.now() - opened) / 1000);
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
        if (typeof data.startMinutes === 'number') startMinutes = data.startMinutes;
        // Apply a new start time before showing anything, so an old time never flashes up.
        tick();
        setSettings({
          enabled: data.enabled,
          text: data.text || DEFAULT_COUNTDOWN_TEXT,
          accentColor: data.accentColor || '#ffb000',
          backgroundColor: data.backgroundColor || '#0a0e16',
          textColor: data.textColor || '#ffffff',
          opacity: data.opacity ?? 100,
          width: data.width ?? WIDTH_RANGE.default,
          height: data.height ?? HEIGHT_RANGE.default,
          position: data.position ?? 'middle',
        });
      } catch { /* keep what is showing */ }
    };
    const measure = () => setSource({ width: window.innerWidth, height: window.innerHeight });
    measure();
    window.addEventListener('resize', measure);
    tick();
    void load();
    const tickTimer = setInterval(tick, 200);
    const pollTimer = setInterval(load, POLL_MS);
    return () => { clearInterval(tickTimer); clearInterval(pollTimer); window.removeEventListener('resize', measure); };
  }, []);

  const on = Boolean(settings?.enabled) && left !== null && countdownState(left).phase !== 'off';
  return (
    <main className={`countdown-stage is-${settings?.position ?? 'middle'}`}>
      {settings && <CountdownBox on={on} live={shown.live} text={settings.text} clock={shown.clock} colors={settings} opacity={settings.opacity} width={Math.min(settings.width, source.width)} height={Math.min(settings.height, source.height)} />}
    </main>
  );
}
