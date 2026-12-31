'use client';

import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { POSITIONS, type CountdownPosition } from '@/lib/countdown-layout';
import { BAR_HEIGHT, BAR_WIDTH, barHeightOf, LARGE_SOURCE_HEIGHT, maxTextFor, textForHeight, TEXT_SIZE, type BarSize } from '@/lib/ticker-size';

const POSITION_LABEL: Record<CountdownPosition, string> = { top: 'Top', middle: 'Middle', bottom: 'Bottom' };

function SizeSlider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void }) {
  return (
    <div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-slate-400">{label}</span>
        <span className="font-mono text-xs text-[#ffb000]">{value} px</span>
      </div>
      <Slider aria-label={`Ticker ${label.toLowerCase()}`} min={min} max={max} step={step} value={[value]} onValueChange={(next) => onChange(Array.isArray(next) ? next[0] : next)} className="mt-3" />
    </div>
  );
}

/** Height, text size, width and position of the news ticker bar (part of "Ticker appearance"). */
export function TickerSizeControls({ size, onChange }: { size: BarSize; onChange: (changes: Partial<BarSize>) => void }) {
  const height = Math.round(barHeightOf(size));
  return (
    <div className="mt-5 space-y-5">
      <SizeSlider label="Height" value={height} min={BAR_HEIGHT.min} max={BAR_HEIGHT.max} step={2} onChange={(barHeight) => onChange({ barHeight, fontSize: textForHeight(barHeight) })} />
      {/* Changing the text keeps the bar's height, so the two can be set separately. */}
      <SizeSlider label="Text size" value={size.fontSize} min={TEXT_SIZE.min} max={maxTextFor(height)} step={1} onChange={(fontSize) => onChange({ fontSize, barHeight: height })} />
      <div className="flex items-center gap-2">
        <Switch id="ticker-full-width" checked={size.barWidth === 0} onCheckedChange={(full) => onChange({ barWidth: full ? 0 : 1000 })} />
        <label htmlFor="ticker-full-width" className="text-sm text-slate-300">Full width of the OBS source</label>
      </div>
      {size.barWidth > 0 && <SizeSlider label="Width" value={size.barWidth} min={BAR_WIDTH.min} max={BAR_WIDTH.max} step={10} onChange={(barWidth) => onChange({ barWidth })} />}
      <div>
        <label htmlFor="ticker-position" className="block text-xs font-medium text-slate-400">Position inside the OBS source</label>
        <select id="ticker-position" value={size.barPosition} onChange={(event) => onChange({ barPosition: event.target.value as CountdownPosition })} className="mt-1.5 block h-10 w-full rounded-lg border border-white/10 bg-[#151b27] px-2 text-sm text-white">
          {POSITIONS.map((position) => <option key={position} value={position}>{POSITION_LABEL[position]}</option>)}
        </select>
      </div>
      <p className="text-xs leading-5 text-slate-500">The logo, text and break tab follow the height. For anything taller than 60, make the OBS ticker source {LARGE_SOURCE_HEIGHT} tall. Uploaded promo banners stay 60 tall.</p>
    </div>
  );
}
