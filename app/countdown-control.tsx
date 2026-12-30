'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { Check, Copy, Timer } from 'lucide-react';
import { CountdownBox } from '@/app/countdown/countdown-box';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { appearsLabel, DEFAULT_COUNTDOWN_TEXT, fieldToMinutes, MAX_COUNTDOWN_TEXT, minutesToField, minutesToLabel, type CountdownColors } from '@/lib/countdown';

type Saved = { enabled: boolean; text: string; startMinutes: number; opacity: number; ownColors: CountdownColors | null; tickerColors: CountdownColors };
type Draft = { text: string; time: string; opacity: number; ownColors: CountdownColors | null };

const COLOR_FIELDS = [
  ['accentColor', 'Border and words'],
  ['backgroundColor', 'Background'],
  ['textColor', 'Clock'],
] as const;

const draftOf = (saved: Saved): Draft => ({ text: saved.text, time: minutesToField(saved.startMinutes), opacity: saved.opacity, ownColors: saved.ownColors });
const sameDraft = (a: Draft, b: Draft) => a.text === b.text && a.time === b.time && a.opacity === b.opacity && COLOR_FIELDS.every(([key]) => a.ownColors?.[key] === b.ownColors?.[key]);

/** Daily countdown to the show: a separate OBS source (/countdown) with on/off, wording, start time and colors. */
export function CountdownControl({ adminKey, onError }: { adminKey: string; onError: (message: string) => void }) {
  const [saved, setSaved] = useState<Saved | null>(null);
  const [draft, setDraft] = useState<Draft>({ text: '', time: '', opacity: 100, ownColors: null });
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

  async function save(changes: Partial<Pick<Saved, 'enabled' | 'text' | 'startMinutes' | 'opacity' | 'ownColors'>>) {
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

  return (
    <section className="mb-6 rounded-2xl border border-white/10 bg-[#101520] p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <form className="min-w-0 flex-1 basis-80" onSubmit={(event) => { event.preventDefault(); if (minutes !== null) void save({ text: draft.text, startMinutes: minutes, opacity: draft.opacity, ownColors: draft.ownColors }); }}>
          <div className="flex items-center gap-2">
            <Timer className="size-4 text-[#ffb000]" />
            <h2 className="text-xl font-semibold">Show countdown</h2>
            <Switch aria-label="Show the countdown on stream" className="ml-2" checked={saved?.enabled ?? false} disabled={locked} onCheckedChange={(enabled) => void save({ enabled })} />
          </div>
          <p className="mt-1 text-sm text-slate-400">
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

          <div className="mt-4 max-w-xl">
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
          </div>
          <p className="mt-2 min-h-4 text-xs text-slate-500">
            {!adminKey ? 'Enter your admin key (Custom headlines, below) to change it.' : state === 'saving' ? 'Saving…' : unsaved ? 'Not saved yet.' : state === 'saved' ? 'Saved. On stream within 15 seconds.' : ''}
          </p>
          <p className="mt-2 text-xs leading-5 text-slate-500">
            In OBS it is its own Browser Source, 600 × 150, so you can drag it anywhere. To place it when the countdown isn&apos;t showing, add <code>?left=600</code> to the address for a 10-minute test, then take it off again.
          </p>
        </form>
        <div className="w-[240px] shrink-0">
          <p className="mb-1.5 text-xs text-slate-500">Preview</p>
          <div className="flex h-[70px] w-[240px] items-center justify-center overflow-hidden rounded-lg bg-[radial-gradient(circle_at_35%_25%,#26364c,#0b1018_65%)]" style={{ '--u': '.58px' } as CSSProperties}>
            {colors && <CountdownBox on live={false} text={draft.text.trim() || DEFAULT_COUNTDOWN_TEXT} clock="20:00" colors={colors} opacity={draft.opacity} />}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">{saved && !saved.enabled ? 'Turned off: nothing shows on stream.' : 'Sample time.'}</p>
        </div>
      </div>
    </section>
  );
}
