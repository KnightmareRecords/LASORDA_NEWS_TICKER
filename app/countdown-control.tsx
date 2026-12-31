'use client';

import { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Timer } from 'lucide-react';
import { PanelSection } from '@/app/panel-section';
import { CountdownBox } from '@/app/countdown/countdown-box';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { appearsLabel, countdownState, DEFAULT_COUNTDOWN_TEXT, fieldToMinutes, MAX_COUNTDOWN_TEXT, minutesToField, minutesToLabel, secondsToStart, type CountdownColors } from '@/lib/countdown';
import { HEIGHT_RANGE, POSITIONS, WIDTH_RANGE, type CountdownPosition } from '@/lib/countdown-layout';

/** The parts of the box's look that save exactly as they are edited. */
type Look = { opacity: number; width: number; height: number; position: CountdownPosition };
type Saved = Look & { enabled: boolean; text: string; startMinutes: number; ownColors: CountdownColors | null; tickerColors: CountdownColors };
type Draft = Look & { text: string; time: string; ownColors: CountdownColors | null };

const COLOR_FIELDS = [
  ['accentColor', 'Border and words'],
  ['backgroundColor', 'Background'],
  ['textColor', 'Clock'],
] as const;

const PREVIEW = { width: 240, height: 150 };
const POSITION_LABEL: Record<CountdownPosition, string> = { top: 'Top', middle: 'Middle', bottom: 'Bottom' };
const lookOf = ({ opacity, width, height, position }: Look): Look => ({ opacity, width, height, position });

const draftOf = (saved: Saved): Draft => ({ text: saved.text, time: minutesToField(saved.startMinutes), ...lookOf(saved), ownColors: saved.ownColors });
const sameDraft = (a: Draft, b: Draft) => a.text === b.text && a.time === b.time && a.opacity === b.opacity && a.width === b.width && a.height === b.height && a.position === b.position && COLOR_FIELDS.every(([key]) => a.ownColors?.[key] === b.ownColors?.[key]);

/** What viewers see right now, so an empty overlay outside its hours doesn't look broken. */
function StreamStatus({ enabled, startMinutes }: { enabled: boolean; startMinutes: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const { phase, clock } = countdownState(secondsToStart(now, startMinutes));
  const showing = enabled && phase !== 'off';
  const status = !enabled ? 'Turned off' : phase === 'counting' ? `Showing, ${clock} left` : phase === 'live' ? 'Showing “We\'re live!”' : `Hidden until ${appearsLabel(startMinutes)} Pacific`;
  return (
    <p className="text-xs">
      <span className={`rounded-full px-2.5 py-1 font-semibold tabular-nums ${showing ? 'bg-emerald-400/10 text-emerald-300' : 'bg-white/5 text-slate-300'}`}>Right now: {status}</span>
    </p>
  );
}

/** Daily countdown to the show: a separate OBS source (/countdown) with on/off, wording, start time and colors. */
export function CountdownControl({ adminKey, onError }: { adminKey: string; onError: (message: string) => void }) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [draft, setDraft] = useState<Draft>({ text: '', time: '', opacity: 100, width: WIDTH_RANGE.default, height: HEIGHT_RANGE.default, position: 'middle', ownColors: null });
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await fetch('/api/countdown', { cache: 'no-store' });
        const data = await response.json() as Saved | { enabled: null };
        if (data.enabled === null) throw new Error('not loaded');
        setSaved(data);
        setDraft(draftOf(data));
      } catch {
        onError('The countdown settings could not be loaded. Refresh the page to try again.');
      }
    };
    void load();
  }, [onError]);

  async function save(changes: Partial<Omit<Saved, 'tickerColors'>>) {
    setState('saving');
    try {
      const response = await fetch('/api/countdown', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey }, body: JSON.stringify(changes) });
      const data = await response.json().catch(() => ({})) as Saved & { error?: string };
      if (!response.ok) throw new Error(data.error || 'The countdown was not saved.');
      setSaved(data);
      // Flipping the switch must not wipe other changes that are not saved yet.
      if (changes.enabled === undefined) setDraft(draftOf(data));
      setState('saved');
      window.setTimeout(() => setState((current) => (current === 'saved' ? 'idle' : current)), 5500);
    } catch (err) {
      setState('idle');
      onError(err instanceof Error ? err.message : 'The countdown was not saved.');
    }
  }

  async function copyUrl() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/countdown`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      onError(`Copy this address by hand: ${window.location.origin}/countdown`);
    }
  }

  const locked = !adminKey || !saved || state === 'saving';
  const unsaved = saved !== null && !sameDraft(draft, draftOf(saved));
  const minutes = fieldToMinutes(draft.time);
  const colors = draft.ownColors ?? saved?.tickerColors;
  // Shrink the box to fit the preview; small boxes are shown at their real size.
  const scale = Math.min(1, PREVIEW.width / draft.width, PREVIEW.height / draft.height);

  return (
    <PanelSection
      id="countdown"
      title="Show countdown"
      icon={<Timer className="size-5" />}
      summary={saved && (
        <div className="flex flex-wrap items-center gap-2">
          {unsaved && <span className="rounded-full bg-[#ffb000]/15 px-2.5 py-1 text-xs font-semibold text-[#ffc13b]">Unsaved changes</span>}
          <StreamStatus enabled={saved.enabled} startMinutes={saved.startMinutes} />
        </div>
      )}
      actions={
        <label className="flex items-center gap-2 text-sm font-medium text-slate-300">
          <Switch aria-label="Show the countdown on stream" checked={saved?.enabled ?? false} disabled={locked} onCheckedChange={(enabled) => void save({ enabled })} />
          {saved?.enabled ? 'On' : 'Off'}
        </label>
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-5">
        <form className="min-w-0 flex-1 basis-80" onSubmit={(event) => { event.preventDefault(); if (minutes !== null) void save({ text: draft.text, startMinutes: minutes, ...lookOf(draft), ownColors: draft.ownColors }); }}>
          <p className="text-sm text-slate-400">
            {saved && `Counts down to ${minutesToLabel(saved.startMinutes)} Pacific every day, starting at ${appearsLabel(saved.startMinutes)}. Then it says “We're live!” for 5 minutes and disappears by itself.`}
          </p>

          <div className="mt-4 grid max-w-xl gap-3 sm:grid-cols-[minmax(0,1fr)_170px]">
            <div>
              <label htmlFor="countdown-text" className="block text-xs font-medium text-slate-400">Words above the clock</label>
              <Input id="countdown-text" value={draft.text} maxLength={MAX_COUNTDOWN_TEXT} placeholder={DEFAULT_COUNTDOWN_TEXT} disabled={locked} onChange={(event) => setDraft({ ...draft, text: event.target.value })} className="mt-1.5 h-11 border-white/15 bg-[#151b27] text-white" />
            </div>
            <div>
              <label htmlFor="countdown-time" className="block text-xs font-medium text-slate-400">Counts down to (Pacific)</label>
              <Input id="countdown-time" type="time" required value={draft.time} disabled={locked} onChange={(event) => setDraft({ ...draft, time: event.target.value })} className="mt-1.5 h-11 border-white/15 bg-[#151b27] text-white [color-scheme:dark]" />
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2">
            <Switch id="countdown-match" checked={!draft.ownColors} disabled={locked} onCheckedChange={(match) => { if (saved) setDraft({ ...draft, ownColors: match ? null : saved.ownColors ?? saved.tickerColors }); }} />
            <label htmlFor="countdown-match" className="text-sm text-slate-300">Use the ticker&apos;s colors</label>
          </div>
          {draft.ownColors && (
            <div className="mt-3 grid max-w-xl grid-cols-3 gap-3">
              {COLOR_FIELDS.map(([key, label]) => (
                <label key={key} htmlFor={`countdown-${key}`} className="text-xs font-medium text-slate-400">
                  {label}
                  <span className="mt-1.5 flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2">
                    <input id={`countdown-${key}`} type="color" value={draft.ownColors?.[key]} disabled={locked} onChange={(event) => { const { value } = event.target; setDraft((current) => (current.ownColors ? { ...current, ownColors: { ...current.ownColors, [key]: value } } : current)); }} className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0" />
                    <span className="hidden font-mono text-[10px] text-slate-500 sm:inline">{draft.ownColors?.[key]}</span>
                  </span>
                </label>
              ))}
            </div>
          )}

          <div className="mt-5 grid max-w-xl gap-5 sm:grid-cols-2">
            {([['width', 'Width', WIDTH_RANGE], ['height', 'Height', HEIGHT_RANGE]] as const).map(([key, label, range]) => (
              <div key={key}>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-medium text-slate-400">{label}</span>
                  <span className="font-mono text-xs text-[#ffb000]">{draft[key]} px</span>
                </div>
                <Slider aria-label={`Countdown ${key}`} min={range.min} max={range.max} step={10} value={[draft[key]]} disabled={locked} onValueChange={(value) => { const size = Array.isArray(value) ? value[0] : value; setDraft((current) => ({ ...current, [key]: size })); }} className="mt-3" />
              </div>
            ))}
          </div>
          <div className="mt-5">
            <label htmlFor="countdown-position" className="block text-xs font-medium text-slate-400">Position inside the OBS source</label>
            <select id="countdown-position" value={draft.position} disabled={locked} onChange={(event) => setDraft({ ...draft, position: event.target.value as CountdownPosition })} className="mt-1.5 block h-11 w-full max-w-xs rounded-lg border border-white/15 bg-[#151b27] px-2 text-base text-white disabled:opacity-60">
              {POSITIONS.map((position) => <option key={position} value={position}>{POSITION_LABEL[position]}</option>)}
            </select>
          </div>

          <div className="mt-5 max-w-xl">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-400">Background opacity</span>
              <span className="font-mono text-xs text-[#ffb000]">{draft.opacity}%</span>
            </div>
            <Slider aria-label="Countdown background opacity" min={0} max={100} step={5} value={[draft.opacity]} disabled={locked} onValueChange={(value) => { const opacity = Array.isArray(value) ? value[0] : value; setDraft((current) => ({ ...current, opacity })); }} className="mt-3" />
            <div className="mt-2 flex justify-between text-xs text-slate-500"><span>See-through</span><span>Solid</span></div>
          </div>

          <div className="mt-5 flex flex-wrap items-center gap-2">
            <Button type="submit" disabled={locked || !unsaved || minutes === null} className="h-10 bg-[#ffb000] text-black hover:bg-[#ffc13b]">Save countdown</Button>
            <Button type="button" variant="outline" className="h-10 border-white/15 bg-white/5 text-white hover:bg-white/10" onClick={() => void copyUrl()}>
              {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy countdown URL'}
            </Button>
            <Button type="button" variant="outline" title="Opens a 10-minute sample countdown with the saved settings, at any time of day" className="h-10 border-white/15 bg-white/5 text-white hover:bg-white/10" onClick={() => window.open('/countdown?left=600', '_blank')}>
              Open test countdown <ExternalLink />
            </Button>
          </div>
          <p className="mt-2 min-h-4 text-xs text-slate-500">
            {!adminKey ? 'Enter your admin key (top of the page) to change it.' : state === 'saving' ? 'Saving…' : unsaved ? 'Not saved yet.' : state === 'saved' ? 'Saved. On stream within 15 seconds.' : ''}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            In OBS it is its own Browser Source, so you can drag it anywhere. Make the source bigger than the box, for example 1080 × 400: the rest is see-through, and the box can then change size from here. It never gets larger than the source. To place it when the countdown isn&apos;t showing, add <code>?left=600</code> to the address for a 10-minute test, then take it off again.
          </p>
        </form>
        <div className="w-[240px] shrink-0">
          <p className="mb-1.5 text-xs text-slate-500">Preview</p>
          <div className="flex h-[170px] w-[240px] items-center justify-center overflow-hidden rounded-lg bg-[radial-gradient(circle_at_35%_25%,#26364c,#0b1018_65%)]">
            {colors && <div className="shrink-0" style={{ transform: `scale(${scale})` }}><CountdownBox on live={false} text={draft.text.trim() || DEFAULT_COUNTDOWN_TEXT} clock="20:00" colors={colors} opacity={draft.opacity} width={draft.width} height={draft.height} /></div>}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">{saved && !saved.enabled ? 'Turned off: nothing shows on stream.' : `Sample time. ${draft.width} × ${draft.height}${scale < 1 ? ', shrunk to fit' : ''}.`}</p>
        </div>
      </div>
    </PanelSection>
  );
}
