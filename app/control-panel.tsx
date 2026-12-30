'use client';

import { FormEvent, useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { ArrowDown, ArrowUp, Check, Copy, Download, ExternalLink, Eye, Hash, Image as ImageIcon, Megaphone, MonitorPlay, Palette, Plus, Radio, RefreshCw, Repeat, SkipForward, Smartphone, Sparkles, Timer, Trash2, Trophy, Upload, Zap } from 'lucide-react';
import { AI_HOURS_LABEL } from '@/lib/ai-hours';
import { BREAK_CHOICES } from '@/lib/break-number';
import { DEFAULT_COUNTDOWN_TEXT, MAX_COUNTDOWN_TEXT } from '@/lib/countdown';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Slider } from '@/components/ui/slider';
import type { Promo } from '@/lib/promos';
import { MAX_FEEDS, RECOMMENDED_FEEDS } from '@/lib/feeds';
import { HOUSE_PANEL_KEY, panelColors, teamFullName, teamLabel, TEAMS, TEAMS_BY_KEY, type TeamLeague } from '@/lib/teams';

const TAG_SUGGESTIONS = ['BREAKING', 'DEVELOPING STORY', 'BREAK ALERT', 'NEW DROP', 'GIVEAWAY', 'FINAL'];
const LEAGUES: TeamLeague[] = ['NFL', 'NBA', 'MLB', 'NHL', 'NCAA'];
const LEAGUE_GROUP_LABEL: Record<TeamLeague, string> = { NFL: 'NFL', NBA: 'NBA', MLB: 'MLB', NHL: 'NHL', NCAA: 'College (major conferences)' };

function TeamChip({ teamKey }: { teamKey: string | null }) {
  if (teamKey === HOUSE_PANEL_KEY) {
    return <span className="inline-flex items-center rounded bg-[#e9eef0] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-slate-900">Lasorda Logo</span>;
  }
  const team = teamKey ? TEAMS_BY_KEY.get(teamKey) : undefined;
  if (!team) return null;
  const colors = panelColors(team);
  return (
    <span className="inline-flex items-center rounded px-2 py-0.5 text-xs font-bold uppercase tracking-wide" style={{ background: colors.background, color: colors.text }}>
      {teamLabel(team)}
    </span>
  );
}

type CustomHeadline = {
  id: number;
  text: string;
  enabled: boolean;
  placement: 'rotation' | 'next';
  team: string | null;
  tag: string | null;
  createdAt: number;
};

type TickerSettings = {
  accentColor: string;
  backgroundColor: string;
  textColor: string;
  fontFamily: string;
  fontSize: number;
  scrollSpeed: number;
  feedUrl: string;
  feedLabel: string;
  aiSummaries: boolean;
  segmentSeconds: number;
  promoSeconds: number;
  scoresEnabled: boolean;
};

type ScoresStatus = { live: number; final: number; upcoming: number; leaguesDown: string[] };

/** One news feed's status from /api/headlines. */
type FeedState = { url: string; name: string; stories: number; error: string | null };

type AiStats = { off?: boolean; resting?: boolean; available?: boolean; ok?: number; rejected?: number; waiting?: number; skipped?: number; error?: string | null };

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};

const defaultSettings: TickerSettings = {
  accentColor: '#ffb000',
  backgroundColor: '#0a0e16',
  textColor: '#ffffff',
  fontFamily: 'Geist',
  fontSize: 25,
  scrollSpeed: 90,
  feedUrl: 'https://www.espn.com/espn/rss/news',
  feedLabel: 'SPORTS',
  aiSummaries: true,
  segmentSeconds: 180,
  promoSeconds: 10,
  scoresEnabled: true,
};

type ModelContext = {
  registerTool: (tool: {
    name: string;
    title: string;
    description: string;
    inputSchema: object;
    annotations: { readOnlyHint: boolean; untrustedContentHint: boolean };
    execute: (input: unknown) => Promise<unknown>;
  }, options?: { signal?: AbortSignal }) => void | Promise<void>;
};

async function errorFrom(response: Response, fallback: string) {
  const body = await response.json().catch(() => null) as { error?: string } | null;
  return body?.error || fallback;
}

export function ControlPanel() {
  const [items, setItems] = useState<CustomHeadline[]>([]);
  const [headline, setHeadline] = useState('');
  const [placement, setPlacement] = useState<'rotation' | 'next'>('rotation');
  const [team, setTeam] = useState('');
  const [tag, setTag] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');
  const [adminKey, setAdminKey] = useState('');
  const [settings, setSettings] = useState<TickerSettings>(defaultSettings);
  const [appearanceSaving, setAppearanceSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [savedSettings, setSavedSettings] = useState<TickerSettings>(defaultSettings);
  const [feedStatus, setFeedStatus] = useState<{ ok: boolean; stale: boolean; ageMinutes: number; count: number; error: string | null; ai: AiStats | null; feeds: FeedState[] } | null>(null);
  const previewRef = useRef<HTMLIFrameElement>(null);
  const settingsRef = useRef(settings);
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null);
  const [promos, setPromos] = useState<Promo[]>([]);
  const [promoText, setPromoText] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [scoresStatus, setScoresStatus] = useState<ScoresStatus | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const postToPreview = useCallback((message: object) => {
    previewRef.current?.contentWindow?.postMessage(message, window.location.origin);
  }, []);
  const checkFeed = useCallback(async () => {
    try {
      const response = await fetch('/api/headlines', { cache: 'no-store' });
      const data = (await response.json()) as { headlines: { source: string }[]; feedAvailable: boolean; feedError?: string | null; feedStale?: boolean; feedAgeSeconds?: number; ai?: AiStats; feeds?: FeedState[] };
      setFeedStatus({
        ok: data.feedAvailable,
        stale: Boolean(data.feedStale),
        ageMinutes: Math.max(1, Math.round((data.feedAgeSeconds ?? 0) / 60)),
        count: data.headlines.filter((item) => item.source !== 'LIVE').length,
        error: data.feedError ?? null,
        ai: data.ai ?? null,
        feeds: Array.isArray(data.feeds) ? data.feeds : [],
      });
    } catch {
      setFeedStatus(null);
    }
  }, []);
  const refreshPreview = useCallback(() => postToPreview({ type: 'ticker-preview:refresh' }), [postToPreview]);

  useEffect(() => void checkFeed(), [checkFeed]);

  const checkScores = useCallback(async () => {
    try {
      const response = await fetch('/api/scores', { cache: 'no-store' });
      const data = (await response.json()) as { games: { state: string }[]; leagues: { league: string; ok: boolean }[] };
      setScoresStatus({
        live: data.games.filter((game) => game.state === 'live').length,
        final: data.games.filter((game) => game.state === 'final').length,
        upcoming: data.games.filter((game) => game.state === 'upcoming').length,
        leaguesDown: data.leagues.filter((league) => !league.ok).map((league) => league.league),
      });
    } catch {
      setScoresStatus(null);
    }
  }, []);
  useEffect(() => void checkScores(), [checkScores]);

  const loadPromos = useCallback(async () => {
    try {
      const response = await fetch('/api/promos', { cache: 'no-store' });
      if (response.ok) setPromos(await response.json());
    } catch {
      // list stays as is
    }
  }, []);
  useEffect(() => void loadPromos(), [loadPromos]);

  const load = useCallback(async () => {
    try {
      setError('');
      const response = await fetch('/api/custom', { cache: 'no-store' });
      if (!response.ok) throw new Error('Could not load custom headlines.');
      setItems(await response.json());
      refreshPreview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }, [refreshPreview]);

  useEffect(() => void load(), [load]);

  // Live preview: push every (unsaved) appearance change into the preview ticker.
  useEffect(() => {
    settingsRef.current = settings;
    postToPreview({ type: 'ticker-preview:settings', settings });
  }, [settings, postToPreview]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== previewRef.current?.contentWindow) return;
      if ((event.data as { type?: string } | null)?.type === 'ticker-preview:ready') {
        postToPreview({ type: 'ticker-preview:settings', settings: settingsRef.current });
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [postToPreview]);

  useEffect(() => {
    void fetch('/api/settings', { cache: 'no-store' })
      .then((response) => {
        if (!response.ok) throw new Error('Could not load ticker appearance.');
        return response.json() as Promise<TickerSettings>;
      })
      .then((loaded) => {
        setSettings(loaded);
        setSavedSettings(loaded);
      })
      .catch(() => setError('Could not load ticker appearance.'));
  }, []);

  useEffect(() => {
    if ('serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js');
    const capturePrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as InstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', capturePrompt);
    return () => window.removeEventListener('beforeinstallprompt', capturePrompt);
  }, []);

  useEffect(() => {
    const savedKey = window.localStorage.getItem('ticker-admin-key') || window.sessionStorage.getItem('ticker-admin-key') || '';
    setAdminKey(savedKey);
    if (savedKey) window.localStorage.setItem('ticker-admin-key', savedKey);
  }, []);

  function saveAdminKey(value: string) {
    setAdminKey(value);
    if (value) window.localStorage.setItem('ticker-admin-key', value);
    else window.localStorage.removeItem('ticker-admin-key');
    window.sessionStorage.removeItem('ticker-admin-key');
  }

  async function saveAppearance() {
    setAppearanceSaving(true);
    setError('');
    try {
      const response = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
        body: JSON.stringify(settings),
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not save appearance.'));
      const saved = await response.json() as TickerSettings;
      setSettings(saved);
      setSavedSettings(saved);
      refreshPreview();
      void checkFeed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setAppearanceSaving(false);
    }
  }

  async function installApp() {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }

  useEffect(() => {
    const modelContext = (document as Document & { modelContext?: ModelContext }).modelContext;
    if (!modelContext?.registerTool) return;
    const lifecycle = new AbortController();
    void Promise.resolve(modelContext.registerTool({
      name: 'add_custom_ticker_headline',
      title: 'Add custom ticker headline',
      description: 'Add a stream announcement to the live ticker, either in normal rotation or at the front once.',
      inputSchema: {
        type: 'object',
        properties: {
          text: { type: 'string', minLength: 1, maxLength: 180 },
          placement: { type: 'string', enum: ['rotation', 'next'] },
        },
        required: ['text'],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      async execute(input) {
        const candidate = input as { text?: unknown; placement?: unknown };
        if (typeof candidate.text !== 'string' || !candidate.text.trim() || candidate.text.length > 180) {
          throw new Error('Headline text must be between 1 and 180 characters.');
        }
        const selectedPlacement = candidate.placement === 'next' ? 'next' : 'rotation';
        const response = await fetch('/api/custom', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
          body: JSON.stringify({ text: candidate.text.trim(), placement: selectedPlacement }),
        });
        if (!response.ok) throw new Error('The headline could not be added.');
        await load();
        const created = await response.json() as CustomHeadline;
        return { id: created.id, text: created.text, placement: created.placement };
      },
    }, { signal: lifecycle.signal })).catch(() => undefined);
    return () => lifecycle.abort();
  }, [adminKey, load]);

  async function addHeadline(event: FormEvent) {
    event.preventDefault();
    const clean = headline.trim();
    if (!clean) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
        body: JSON.stringify({ text: clean, placement, team: team || null, tag: tag.trim() || null }),
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'Could not add the headline.'));
      setHeadline('');
      setPlacement('rotation');
      setTeam('');
      setTag('');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  }

  async function update(id: number, patch: Partial<Pick<CustomHeadline, 'enabled' | 'placement'>>) {
    setError('');
    try {
      const response = await fetch(`/api/custom/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
        body: JSON.stringify(patch),
        signal: AbortSignal.timeout(15_000),
      });
      if (!response.ok) throw new Error(await errorFrom(response, 'That change did not save.'));
      setItems((current) => current.map((item) => (item.id === id ? { ...item, ...patch } : item)));
      refreshPreview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That change did not save.');
    }
  }

  async function remove(id: number) {
    if (!adminKey) {
      setError('Enter your admin key before deleting a headline.');
      return;
    }
    setDeletingId(id);
    setError('');
    try {
      const response = await fetch(`/api/custom/${id}`, { method: 'DELETE', headers: { 'X-Admin-Key': adminKey } });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error || 'That headline could not be removed.');
      }
      setItems((current) => current.filter((item) => item.id !== id));
      refreshPreview();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That headline could not be removed.');
    } finally {
      setDeletingId(null);
    }
  }

  async function promoRequest(run: () => Promise<Response>, fallback: string) {
    setPromoBusy(true);
    setError('');
    try {
      const response = await run();
      if (!response.ok) throw new Error(await errorFrom(response, fallback));
      await loadPromos();
      refreshPreview();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
      await loadPromos();
      return false;
    } finally {
      setPromoBusy(false);
    }
  }

  async function addTextPromo(event: FormEvent) {
    event.preventDefault();
    const text = promoText.trim();
    if (!text) return;
    const ok = await promoRequest(() => fetch('/api/promos', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
      body: JSON.stringify({ text }),
    }), 'Could not add the promo.');
    if (ok) setPromoText('');
  }

  async function uploadPromo(file: File) {
    const form = new FormData();
    form.append('file', file);
    await promoRequest(() => fetch('/api/promos', { method: 'POST', headers: { 'X-Admin-Key': adminKey }, body: form }), 'The upload did not work.');
    if (fileRef.current) fileRef.current.value = '';
  }

  async function togglePromo(promo: Promo, enabled: boolean) {
    setPromos((current) => current.map((item) => (item.id === promo.id ? { ...item, enabled } : item)));
    await promoRequest(() => fetch(`/api/promos/${promo.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
      body: JSON.stringify({ enabled }),
    }), 'That change did not save.');
  }

  async function movePromo(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= promos.length) return;
    const reordered = [...promos];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    setPromos(reordered);
    await promoRequest(() => fetch('/api/promos', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey },
      body: JSON.stringify({ order: reordered.map((item) => item.id) }),
    }), 'The new order did not save.');
  }

  async function deletePromo(promo: Promo) {
    await promoRequest(() => fetch(`/api/promos/${promo.id}`, { method: 'DELETE', headers: { 'X-Admin-Key': adminKey } }), 'That promo could not be removed.');
  }

  const showPromoInPreview = (promo: Promo) => postToPreview({ type: 'ticker-preview:promo', promo });

  // News feeds: the setting holds one address per line; edited here as a list.
  const feedLines = settings.feedUrl.split('\n');
  const setFeedLines = (lines: string[]) => setSettings((current) => ({ ...current, feedUrl: lines.join('\n') }));
  const hasFeed = feedLines.some((line) => line.trim());
  const usingRecommended = RECOMMENDED_FEEDS.every((feed) => feedLines.map((line) => line.trim()).includes(feed.url)) && feedLines.filter((line) => line.trim()).length === RECOMMENDED_FEEDS.length;

  async function copyTickerUrl() {
    await navigator.clipboard.writeText(`${window.location.origin}/ticker`);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  }

  return (
    <main className="min-h-screen bg-[#080b12] text-white">
      <div className="mx-auto max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        <header className="mb-9 flex flex-col gap-6 border-b border-white/10 pb-8 md:flex-row md:items-end md:justify-between">
          <div>
            {/* oxlint-disable-next-line next/no-img-element */}
            <img src="/brand/lasordas-card-house.png" alt="Lasorda's Card House" className="mb-4 h-14 w-auto" />
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.2em] text-[#ffb000]">
              <Radio className="size-4" /> Live broadcast tools
            </div>
            <h1 className="text-3xl font-bold tracking-[-0.04em] sm:text-5xl">Ticker control</h1>
            <p className="mt-3 max-w-2xl text-base text-slate-400">Import any RSS news feed and mix in your own stream announcements.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {installPrompt && (
              <Button variant="outline" className="border-white/15 bg-white/5 text-white hover:bg-white/10" onClick={installApp}>
                <Download /> Install app
              </Button>
            )}
            <Button variant="outline" className="border-white/15 bg-white/5 text-white hover:bg-white/10" onClick={copyTickerUrl}>
              {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy OBS URL'}
            </Button>
            <Button variant="outline" title="Open this on your phone to see the ticker at the size stream viewers see it" className="border-white/15 bg-white/5 text-white hover:bg-white/10" onClick={() => window.open('/phone', '_blank')}>
              <Smartphone /> Phone view
            </Button>
            <Button className="bg-[#ffb000] text-black hover:bg-[#ffc13b]" onClick={() => window.open('/ticker?preview=1', '_blank')}>
              Preview ticker <ExternalLink />
            </Button>
          </div>
        </header>

        <PreviewStage
          frameRef={previewRef}
          adminKey={adminKey}
          onError={setError}
          unsaved={JSON.stringify(settings) !== JSON.stringify(savedSettings)}
          feedChanged={settings.feedUrl !== savedSettings.feedUrl || settings.feedLabel !== savedSettings.feedLabel}
        />

        <BreakControl adminKey={adminKey} onError={setError} />

        <CountdownControl adminKey={adminKey} onError={setError} />

        <section className="grid gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(320px,0.6fr)]">
          <div className="rounded-2xl border border-white/10 bg-[#101520] p-5 shadow-2xl shadow-black/20 sm:p-7">
            <div className="mb-5 flex items-center justify-between">
              <div>
                <h2 className="text-xl font-semibold">Custom headlines</h2>
                <p className="mt-1 text-sm text-slate-400">Your enabled items are mixed in between the news stories.</p>
              </div>
              <Button aria-label="Refresh list" size="icon" variant="ghost" className="text-slate-400 hover:bg-white/10 hover:text-white" onClick={load}><RefreshCw /></Button>
            </div>

            {error && <p role="alert" className="mb-4 rounded-lg border border-red-400/25 bg-red-400/10 px-3 py-2 text-sm text-red-200">{error}</p>}

            <div className="mb-4">
              <label htmlFor="admin-key" className="mb-2 block text-sm font-medium text-slate-200">Admin key</label>
              <Input id="admin-key" type="password" value={adminKey} onChange={(event) => saveAdminKey(event.target.value)} placeholder="Enter your private editing key" autoComplete="off" className="h-10 border-white/15 bg-white/5 text-white placeholder:text-slate-600" />
              <p className="mt-1.5 text-xs text-slate-500">Required only for adding or changing headlines. The OBS ticker does not need it.</p>
            </div>

            <form onSubmit={addHeadline} className="mb-7 rounded-xl border border-white/10 bg-black/20 p-4">
              <label htmlFor="headline" className="mb-2 block text-sm font-medium text-slate-200">New headline</label>
              <Input id="headline" value={headline} maxLength={180} onChange={(event) => setHeadline(event.target.value)} placeholder="Example: $5 starts on every card for the next 10 minutes" className="h-11 border-white/15 bg-white/5 text-white placeholder:text-slate-600" />
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <label htmlFor="headline-team" className="text-xs font-medium text-slate-400">
                  Team panel (optional)
                  <select id="headline-team" value={team} onChange={(event) => setTeam(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-white/15 bg-[#151b27] px-2 text-sm text-white">
                    <option value="">None — show LIVE</option>
                    <option value={HOUSE_PANEL_KEY}>Lasorda Logo</option>
                    {LEAGUES.map((league) => (
                      <optgroup key={league} label={LEAGUE_GROUP_LABEL[league]}>
                        {TEAMS.filter((item) => item.league === league).map((item) => (
                          <option key={item.key} value={item.key}>{teamFullName(item)}</option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label htmlFor="headline-tag" className="text-xs font-medium text-slate-400">
                  Tag (optional)
                  <Input id="headline-tag" list="tag-suggestions" value={tag} maxLength={24} onChange={(event) => setTag(event.target.value.toUpperCase())} placeholder="e.g. DEVELOPING STORY" className="mt-1.5 h-10 border-white/15 bg-white/5 text-white placeholder:text-slate-600" />
                  <datalist id="tag-suggestions">{TAG_SUGGESTIONS.map((suggestion) => <option key={suggestion} value={suggestion}>{suggestion}</option>)}</datalist>
                </label>
              </div>
              <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <label className="flex cursor-pointer items-center gap-2 text-sm text-slate-300">
                  <Switch checked={placement === 'next'} onCheckedChange={(checked) => setPlacement(checked ? 'next' : 'rotation')} />
                  <Zap className="size-4 text-[#ffb000]" /> Put at the front once
                </label>
                <Button type="submit" disabled={saving || !headline.trim() || !adminKey} className="h-10 bg-[#ffb000] px-4 text-black hover:bg-[#ffc13b]">
                  <Plus /> {saving ? 'Adding…' : 'Add to ticker'}
                </Button>
              </div>
            </form>

            <div className="space-y-2">
              {loading ? <p className="py-10 text-center text-sm text-slate-500">Loading headlines…</p> : items.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 py-10 text-center text-sm text-slate-500">No custom headlines yet.</div>
              ) : items.map((item) => (
                <article key={item.id} className={`flex items-start gap-3 rounded-xl border p-4 transition ${item.enabled ? 'border-white/10 bg-white/[0.035]' : 'border-white/5 bg-transparent opacity-55'}`}>
                  <Switch aria-label={`${item.enabled ? 'Disable' : 'Enable'} ${item.text}`} checked={item.enabled} onCheckedChange={(enabled) => update(item.id, { enabled })} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    {(item.team || item.tag) && (
                      <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
                        {item.tag && <span className="rounded bg-[#d0002a] px-1.5 py-0.5 text-[10px] font-extrabold tracking-[0.12em] text-white">{item.tag}</span>}
                        <TeamChip teamKey={item.team} />
                      </div>
                    )}
                    <p className="break-words text-[15px] leading-6 text-slate-100">{item.text}</p>
                    <button type="button" onClick={() => update(item.id, { placement: item.placement === 'next' ? 'rotation' : 'next' })} className={`mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-1 text-xs font-semibold ${item.placement === 'next' ? 'bg-[#ffb000]/15 text-[#ffc13b]' : 'bg-white/5 text-slate-500 hover:text-slate-300'}`}>
                      <Zap className="size-3" /> {item.placement === 'next' ? 'Plays first next refresh' : 'Normal rotation'}
                    </button>
                  </div>
                  <Button type="button" aria-label={`Delete ${item.text}`} disabled={deletingId !== null} size="icon-sm" variant="ghost" className="text-slate-500 hover:bg-red-400/10 hover:text-red-300" onClick={() => remove(item.id)}><Trash2 /></Button>
                </article>
              ))}
            </div>

            <div className="mt-10 border-t border-white/10 pt-7">
              <div className="mb-1 flex items-center gap-2">
                <Megaphone className="size-4 text-[#ffb000]" />
                <h2 className="text-xl font-semibold">Promos</h2>
              </div>
              <p className="mb-5 text-sm text-slate-400">Shown one at a time, in this order, between the news and scores segments. Each fades in, stays {settings.promoSeconds} seconds, and fades out. A file that won’t load is skipped automatically.</p>

              <form onSubmit={addTextPromo} className="rounded-xl border border-white/10 bg-black/20 p-4">
                <label htmlFor="promo-text" className="mb-2 block text-sm font-medium text-slate-200">Text slide</label>
                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input id="promo-text" value={promoText} maxLength={90} onChange={(event) => setPromoText(event.target.value)} placeholder="Example: FOLLOW US ON INSTAGRAM @lasordascardhouse" className="h-10 border-white/15 bg-white/5 text-white placeholder:text-slate-600" />
                  <Button type="submit" disabled={promoBusy || !promoText.trim() || !adminKey} className="h-10 bg-[#ffb000] px-4 text-black hover:bg-[#ffc13b]"><Plus /> Add</Button>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">Uses your colors and the team-panel font. Anything starting with @ shows in the accent color.</p>
                <div className="mt-4 border-t border-white/10 pt-4">
                  <span className="mb-2 block text-sm font-medium text-slate-200">Image, GIF or video</span>
                  <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" className="hidden" onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadPromo(file); }} />
                  <Button type="button" variant="outline" disabled={promoBusy || !adminKey} onClick={() => fileRef.current?.click()} className="h-10 border-white/15 bg-white/5 text-white hover:bg-white/10"><Upload /> {promoBusy ? 'Working…' : 'Upload file'}</Button>
                  <p className="mt-1.5 text-xs text-slate-500">Make it the same size as your OBS browser source: 1080 × 60 for a vertical stream, 1920 × 60 for horizontal. Wider files are trimmed evenly on both sides, so keep the message in the middle. PNG, JPG, GIF, WebP, MP4 or WebM, up to 25 MB. Videos play muted.</p>
                </div>
              </form>

              <div className="mt-4 space-y-2">
                {promos.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/15 py-8 text-center text-sm text-slate-500">No promos yet. The ticker switches straight between news and scores.</div>
                ) : promos.map((promo, index) => (
                  <article key={promo.id} className={`flex items-center gap-2 rounded-xl border p-3 transition ${promo.enabled ? 'border-white/10 bg-white/[0.035]' : 'border-white/5 opacity-55'}`}>
                    <Switch aria-label={`${promo.enabled ? 'Disable' : 'Enable'} promo`} checked={promo.enabled} onCheckedChange={(enabled) => togglePromo(promo, enabled)} />
                    <span className="w-5 text-center font-mono text-xs text-slate-500">{index + 1}</span>
                    <div className="min-w-0 flex-1">
                      {promo.kind === 'text' ? (
                        <p className="truncate text-sm font-semibold uppercase tracking-wide text-slate-100">{promo.text}</p>
                      ) : (
                        <div className="flex min-w-0 items-center gap-2">
                          {promo.kind === 'video'
                            ? <video src={promo.url ?? undefined} muted loop autoPlay playsInline className="h-8 max-w-[220px] rounded bg-black object-contain" />
                            // oxlint-disable-next-line next/no-img-element
                            : <img src={promo.url ?? undefined} alt="" className="h-8 max-w-[220px] rounded bg-black object-contain" />}
                          <span className="flex min-w-0 items-center gap-1 truncate text-xs text-slate-400"><ImageIcon className="size-3 shrink-0" /> {promo.text || promo.kind}</span>
                        </div>
                      )}
                    </div>
                    <Button type="button" aria-label="Show in live preview" title="Show in live preview" size="icon-sm" variant="ghost" className="text-slate-400 hover:bg-white/10 hover:text-white" onClick={() => showPromoInPreview(promo)}><Eye /></Button>
                    <Button type="button" aria-label="Move up" size="icon-sm" variant="ghost" disabled={index === 0 || promoBusy} className="text-slate-400 hover:bg-white/10 hover:text-white" onClick={() => movePromo(index, -1)}><ArrowUp /></Button>
                    <Button type="button" aria-label="Move down" size="icon-sm" variant="ghost" disabled={index === promos.length - 1 || promoBusy} className="text-slate-400 hover:bg-white/10 hover:text-white" onClick={() => movePromo(index, 1)}><ArrowDown /></Button>
                    <Button type="button" aria-label="Delete promo" size="icon-sm" variant="ghost" disabled={promoBusy} className="text-slate-500 hover:bg-red-400/10 hover:text-red-300" onClick={() => deletePromo(promo)}><Trash2 /></Button>
                  </article>
                ))}
              </div>
            </div>
          </div>

          <aside className="space-y-6">
            <section className="rounded-2xl border border-white/10 bg-[#101520] p-5">
              <div className="mb-5 flex items-center gap-2">
                <Repeat className="size-4 text-[#ffb000]" />
                <h2 className="font-semibold">Rotation</h2>
              </div>
              <p className="text-xs leading-5 text-slate-500">News → promo → scores → next promo → news … Your custom headlines appear only in the news segment.</p>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <label className="text-xs font-medium text-slate-400">
                  Each segment
                  <Select value={String(settings.segmentSeconds)} onValueChange={(value) => setSettings((current) => ({ ...current, segmentSeconds: Number(value || 180) }))}>
                    <SelectTrigger className="mt-2 h-10 w-full border-white/10 bg-white/5 text-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[30, 60, 120, 180, 240, 300, 420, 600].map((seconds) => <SelectItem key={seconds} value={String(seconds)}>{seconds < 60 ? `${seconds} sec` : `${seconds / 60} min`}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </label>
                <label className="text-xs font-medium text-slate-400">
                  Each promo
                  <Select value={String(settings.promoSeconds)} onValueChange={(value) => setSettings((current) => ({ ...current, promoSeconds: Number(value || 10) }))}>
                    <SelectTrigger className="mt-2 h-10 w-full border-white/10 bg-white/5 text-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[5, 8, 10, 12, 15, 20, 30].map((seconds) => <SelectItem key={seconds} value={String(seconds)}>{seconds} sec</SelectItem>)}
                    </SelectContent>
                  </Select>
                </label>
              </div>
              <div className="mt-4 rounded-lg border border-white/10 bg-black/20 p-3">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium text-slate-200">
                  <span className="flex items-center gap-2"><Trophy className="size-4 text-[#ffb000]" /> Game scores</span>
                  <Switch checked={settings.scoresEnabled} onCheckedChange={(checked) => setSettings((current) => ({ ...current, scoresEnabled: checked }))} />
                </label>
                <p className="mt-1.5 text-xs leading-5 text-slate-500">NFL, NBA, MLB, NHL, college football and basketball from ESPN: live games first, then today’s finals and upcoming start times (college: ranked teams, plus all live games). With no games, this segment is skipped.</p>
                {settings.scoresEnabled && scoresStatus && (
                  <p className="mt-2 text-xs leading-5 text-slate-300">
                    Right now: {scoresStatus.live} live · {scoresStatus.final} final · {scoresStatus.upcoming} upcoming
                    {scoresStatus.leaguesDown.length > 0 && <span className="text-slate-500"> · not loading: {scoresStatus.leaguesDown.join(', ')} (skipped quietly)</span>}
                  </p>
                )}
              </div>
              <Button disabled={!adminKey || appearanceSaving} onClick={saveAppearance} className="mt-4 h-10 w-full bg-[#ffb000] text-black hover:bg-[#ffc13b]">
                {appearanceSaving ? 'Saving…' : 'Save rotation'}
              </Button>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#101520] p-5">
              <div className="mb-5 flex items-center gap-2">
                <Radio className="size-4 text-[#ffb000]" />
                <h2 className="font-semibold">News feed</h2>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-400">Feeds (mixed)</span>
                <Button type="button" size="sm" variant="ghost" disabled={usingRecommended} title="One clean news feed per sport: NFL, NBA, MLB, NHL, college football and basketball" className="h-7 px-2 text-xs text-[#ffb000] hover:bg-white/10 hover:text-[#ffc13b]" onClick={() => setFeedLines(RECOMMENDED_FEEDS.map((feed) => feed.url))}>
                  {usingRecommended ? 'Using recommended mix' : 'Use recommended mix'}
                </Button>
              </div>
              <div className="mt-2 space-y-2">
                {feedLines.map((line, index) => {
                  const known = RECOMMENDED_FEEDS.find((feed) => feed.url === line.trim());
                  const state = feedStatus?.feeds.find((feed) => feed.url === line.trim());
                  return (
                    <div key={index}>
                      <div className="flex items-center gap-1.5">
                        <Input aria-label={`Feed ${index + 1}`} type="url" value={line} placeholder="https://…" onChange={(event) => setFeedLines(feedLines.map((item, position) => (position === index ? event.target.value : item)))} className="h-9 border-white/10 bg-white/5 text-xs text-white" />
                        <Button type="button" aria-label={`Remove feed ${index + 1}`} size="icon-sm" variant="ghost" disabled={feedLines.length === 1} className="text-slate-500 hover:bg-red-400/10 hover:text-red-300" onClick={() => setFeedLines(feedLines.filter((_item, position) => position !== index))}><Trash2 /></Button>
                      </div>
                      {(known || state) && (
                        <p className={`mt-0.5 pl-1 text-[11px] ${state?.error ? 'text-red-300' : 'text-slate-500'}`}>
                          {known?.name ?? state?.name}
                          {state && (state.error ? ` — not loading: ${state.error}` : ` — ${state.stories} stories`)}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
              {feedLines.length < MAX_FEEDS && (
                <Button type="button" size="sm" variant="ghost" className="mt-1 h-7 px-2 text-xs text-slate-400 hover:bg-white/10 hover:text-white" onClick={() => setFeedLines([...feedLines, ''])}>
                  <Plus /> Add feed
                </Button>
              )}
              <label htmlFor="feed-label" className="mt-4 block text-xs font-medium text-slate-400">
                On-screen label
                <Input id="feed-label" value={settings.feedLabel} maxLength={18} onChange={(event) => setSettings((current) => ({ ...current, feedLabel: event.target.value.toUpperCase() }))} placeholder="SPORTS" className="mt-2 h-10 border-white/10 bg-white/5 text-white" />
              </label>
              {feedStatus && (feedStatus.ok && feedStatus.stale ? (
                <p className="mt-3 rounded-lg border border-[#ffb000]/25 bg-[#ffb000]/10 px-3 py-2 text-xs leading-5 text-[#ffd27a]">Couldn’t refresh the feed just now: {feedStatus.error} Still showing the {feedStatus.count} headlines saved {feedStatus.ageMinutes} min ago — it will retry in a couple of minutes.</p>
              ) : feedStatus.ok ? (
                <p className="mt-3 rounded-lg border border-emerald-400/15 bg-emerald-400/[0.06] px-3 py-2 text-xs text-emerald-200/80">Feed working — {feedStatus.count} headlines loaded. New stories are picked up every 15 minutes.</p>
              ) : (
                <p role="alert" className="mt-3 rounded-lg border border-red-400/25 bg-red-400/10 px-3 py-2 text-xs leading-5 text-red-200">Feed not loading: {feedStatus.error || 'unknown error'} Only your custom headlines are showing.</p>
              ))}
              <div className="mt-4 rounded-lg border border-white/10 bg-black/20 p-3">
                <label className="flex cursor-pointer items-center justify-between gap-3 text-sm font-medium text-slate-200">
                  <span className="flex items-center gap-2"><Sparkles className="size-4 text-[#ffb000]" /> AI short lines</span>
                  <Switch checked={settings.aiSummaries} onCheckedChange={(checked) => setSettings((current) => ({ ...current, aiSummaries: checked }))} />
                </label>
                <p className="mt-1.5 text-xs leading-5 text-slate-500">Rewrites each story into one short line. Lines with any number or name that isn’t in the original story are thrown out and the original text airs instead. Turn off and save to air the feeds’ own text as-is.</p>
                {settings.aiSummaries && feedStatus?.ai && !feedStatus.ai.off && (
                  <p className="mt-2 text-xs leading-5 text-slate-300">
                    {feedStatus.ai.available === false
                      ? 'AI isn’t connected on this server yet — publish with DEPLOY.cmd.'
                      : feedStatus.ai.resting
                        ? `AI is resting: it writes new lines from ${AI_HOURS_LABEL}. ${feedStatus.ai.ok ?? 0} saved AI lines are airing; new stories air in their original wording.`
                      : feedStatus.ai.error
                        ? `AI paused for a few minutes (${feedStatus.ai.error}) — original text is airing.`
                        : `${feedStatus.ai.ok ?? 0} AI lines · ${feedStatus.ai.rejected ?? 0} kept original (failed safety check) · ${feedStatus.ai.waiting ?? 0} still being written · ${feedStatus.ai.skipped ?? 0} skipped as not news (rankings, previews, analysis)`}
                  </p>
                )}
              </div>
              <p className="mt-3 text-xs leading-5 text-slate-500">Stories take turns between feeds (so sports are spread out); the same story from two sites airs once. Each feed adds its newest 12 stories. A feed that stops working is skipped while the others keep going. Changing feeds does not change your custom headlines.</p>
              <Button disabled={!adminKey || appearanceSaving || !hasFeed} onClick={saveAppearance} className="mt-4 h-10 w-full bg-[#ffb000] text-black hover:bg-[#ffc13b]">
                {appearanceSaving ? 'Saving…' : 'Save news feeds'}
              </Button>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#101520] p-5">
              <div className="mb-5 flex items-center gap-2">
                <Palette className="size-4 text-[#ffb000]" />
                <h2 className="font-semibold">Ticker appearance</h2>
              </div>
              <div className="grid grid-cols-3 gap-3">
                {([
                  ['accentColor', 'Accent'],
                  ['backgroundColor', 'Background'],
                  ['textColor', 'Text'],
                ] as const).map(([key, label]) => (
                  <label key={key} className="text-xs font-medium text-slate-400">
                    {label}
                    <span className="mt-2 flex h-10 items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2">
                      <input type="color" value={settings[key]} onChange={(event) => setSettings((current) => ({ ...current, [key]: event.target.value }))} className="h-6 w-7 cursor-pointer border-0 bg-transparent p-0" />
                      <span className="hidden font-mono text-[10px] text-slate-500 xl:inline">{settings[key]}</span>
                    </span>
                  </label>
                ))}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <label className="text-xs font-medium text-slate-400">
                  Font
                  <Select value={settings.fontFamily} onValueChange={(value) => setSettings((current) => ({ ...current, fontFamily: value || 'Geist' }))}>
                    <SelectTrigger className="mt-2 h-10 w-full border-white/10 bg-white/5 text-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {['Geist', 'Arial', 'Impact', 'Georgia', 'Courier New'].map((font) => <SelectItem key={font} value={font}>{font}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </label>
                <label className="text-xs font-medium text-slate-400">
                  Text size
                  <Select value={String(settings.fontSize)} onValueChange={(value) => setSettings((current) => ({ ...current, fontSize: Number(value || 25) }))}>
                    <SelectTrigger className="mt-2 h-10 w-full border-white/10 bg-white/5 text-white"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {[20, 22, 25, 28, 32, 36].map((size) => <SelectItem key={size} value={String(size)}>{size}px</SelectItem>)}
                    </SelectContent>
                  </Select>
                </label>
              </div>
              <div className="mt-5">
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="scroll-speed" className="text-xs font-medium text-slate-400">Scroll speed</label>
                  <span className="font-mono text-xs text-[#ffb000]">{settings.scrollSpeed} px/s</span>
                </div>
                <Slider
                  id="scroll-speed"
                  aria-label="Ticker scroll speed"
                  min={30}
                  max={180}
                  step={10}
                  value={[settings.scrollSpeed]}
                  onValueChange={(value) => setSettings((current) => ({ ...current, scrollSpeed: Array.isArray(value) ? value[0] : value }))}
                  className="mt-4"
                />
                <div className="mt-2 flex justify-between text-xs text-slate-500"><span>Slower</span><span>Faster</span></div>
              </div>
              <Button disabled={!adminKey || appearanceSaving} onClick={saveAppearance} className="mt-4 h-10 w-full bg-[#ffb000] text-black hover:bg-[#ffc13b]">
                {appearanceSaving ? 'Saving…' : 'Save appearance'}
              </Button>
            </section>

            <section className="rounded-2xl border border-white/10 bg-[#101520] p-5">
              <h2 className="font-semibold">OBS setup</h2>
              <ol className="mt-4 space-y-3 text-sm leading-6 text-slate-400">
                <li><span className="mr-2 font-mono text-[#ffb000]">01</span> Add a Browser Source to your scene.</li>
                <li><span className="mr-2 font-mono text-[#ffb000]">02</span> Use the ticker URL and set the width to your canvas width (1080 for a vertical 1080 × 1920 stream, 1920 for horizontal) and the height to 110. The bar sits at the top of the source and the break tab hangs under it; drag the source wherever you want it on screen. A smaller text size makes it slimmer.</li>
                <li><span className="mr-2 font-mono text-[#ffb000]">03</span> Position it along the bottom edge.</li>
              </ol>
              <div className="mt-5 rounded-lg border border-emerald-400/15 bg-emerald-400/[0.06] px-3 py-2 text-xs leading-5 text-emerald-200/80">The overlay background is transparent. News headlines refresh every 15 minutes; your custom changes reach OBS within 15 seconds.</div>
            </section>
            <section className="rounded-2xl border border-white/10 bg-[#101520] p-5">
              <h2 className="font-semibold">Install on your computer</h2>
              <p className="mt-3 text-sm leading-6 text-slate-400">In Chrome or Edge, open the browser menu and choose <strong className="text-slate-200">Install Live Ticker Control</strong>. On a Mac using Safari, choose <strong className="text-slate-200">File → Add to Dock</strong>.</p>
            </section>
          </aside>
        </section>
      </div>
    </main>
  );
}

// Stream canvas shapes. The preview shows only the middle band of the frame (where the ticker lives)
// so it stays compact. Vertical = phone-style 1080 x 1920 canvas (eBay Live).
const STAGES = {
  vertical: { width: 1080, height: 1920, label: 'Vertical 1080 x 1920' },
  horizontal: { width: 1920, height: 1080, label: 'Horizontal 1920 x 1080' },
} as const;
type StageShape = keyof typeof STAGES;
const VISIBLE_HEIGHT = 360;
/** OBS browser source height: the 60px bar plus the 50px break tab under it. */
const TICKER_SOURCE_HEIGHT = 110;

/** "Break #" tab under the ticker: one dropdown, saved the moment it changes (on stream within 5 s). */
function BreakControl({ adminKey, onError }: { adminKey: string; onError: (message: string) => void }) {
  const [number, setNumber] = useState(0);
  const [state, setState] = useState<'loading' | 'idle' | 'saving' | 'saved'>('loading');

  // Re-checked every 30 s while the page is visible, so the dropdown follows the 9 AM reset (and changes
  // made on another computer). An answer requested before a pick must not undo that pick.
  const picks = useRef(0);
  useEffect(() => {
    const refresh = async () => {
      if (document.hidden) return;
      const asOf = picks.current;
      try {
        const response = await fetch('/api/break', { cache: 'no-store' });
        const data = await response.json() as { number?: number | null };
        if (typeof data.number === 'number' && asOf === picks.current) setNumber(data.number);
      } catch {
        // keep what is showing; the next check catches up
      } finally {
        setState((current) => (current === 'loading' ? 'idle' : current));
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);

  async function choose(next: number) {
    const previous = number;
    picks.current += 1;
    setNumber(next);
    setState('saving');
    try {
      const response = await fetch('/api/break', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey }, body: JSON.stringify({ number: next }) });
      if (!response.ok) throw new Error(await errorFrom(response, 'The break number was not saved.'));
      picks.current += 1;
      setState('saved');
      window.setTimeout(() => setState((current) => (current === 'saved' ? 'idle' : current)), 5500);
    } catch (err) {
      setNumber(previous);
      setState('idle');
      onError(err instanceof Error ? err.message : 'The break number was not saved.');
    }
  }

  return (
    <section className="mb-6 rounded-2xl border border-white/10 bg-[#101520] p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Hash className="size-4 text-[#ffb000]" />
            <h2 className="text-xl font-semibold">Break number</h2>
          </div>
          <p className="mt-1 text-sm text-slate-400">The tab under the ticker. Changes reach the stream within 5 seconds. Goes back to Break One every day at 9 AM Pacific.</p>
          <label htmlFor="break-number" className="mt-4 block text-xs font-medium text-slate-400">
            Show
            <select
              id="break-number"
              value={number}
              disabled={!adminKey || state === 'loading' || state === 'saving'}
              onChange={(event) => void choose(Number(event.target.value))}
              className="mt-1.5 block h-11 w-full max-w-xs rounded-lg border border-white/15 bg-[#151b27] px-2 text-base text-white disabled:opacity-60"
            >
              {BREAK_CHOICES.map((choice) => (
                <option key={choice.number} value={choice.number}>{choice.label}</option>
              ))}
            </select>
          </label>
          <p className="mt-2 h-4 text-xs text-slate-500">
            {!adminKey ? 'Enter your admin key (Custom headlines, below) to change it.' : state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved — on stream within 5 seconds.' : ''}
          </p>
          <p className="mt-3 text-xs leading-5 text-slate-500">
            Shown by the ticker itself, under the bar. Your OBS ticker source needs to be 110 tall (1080 × 110) for it to show.
          </p>
        </div>
        <div className="w-[240px] shrink-0">
          <p className="mb-1.5 text-xs text-slate-500">Preview</p>
          <div className="relative h-[60px] w-[240px] overflow-hidden rounded-lg bg-[radial-gradient(circle_at_35%_25%,#26364c,#0b1018_65%)]">
            {/* ?n= shows the chosen number right away, without waiting for the 5-second check. */}
            <iframe key={number} title="Break tab preview" src={`/break?n=${number}`} width={300} height={50} className="absolute left-0 top-0 origin-top-left border-0" style={{ transform: 'scale(0.8)' }} />
          </div>
          {number === 0 && <p className="mt-1.5 text-xs text-slate-500">Blank: nothing shows.</p>}
        </div>
      </div>
    </section>
  );
}

/** Daily countdown to the 4 PM show: a separate OBS source (/countdown) with an on/off switch and its wording. */
function CountdownControl({ adminKey, onError }: { adminKey: string; onError: (message: string) => void }) {
  const [saved, setSaved] = useState<{ enabled: boolean; text: string } | null>(null);
  const [text, setText] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await fetch('/api/countdown', { cache: 'no-store' });
        const data = await response.json() as { enabled?: boolean | null; text?: string };
        if (typeof data.enabled !== 'boolean') throw new Error('not loaded');
        const wording = data.text ?? DEFAULT_COUNTDOWN_TEXT;
        setSaved({ enabled: data.enabled, text: wording });
        setText(wording);
      } catch {
        onError('The countdown settings could not be loaded. Refresh the page to try again.');
      }
    };
    void load();
  }, [onError]);

  async function save(enabled: boolean, wording: string) {
    setState('saving');
    try {
      const response = await fetch('/api/countdown', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Admin-Key': adminKey }, body: JSON.stringify({ enabled, text: wording }) });
      if (!response.ok) throw new Error(await errorFrom(response, 'The countdown was not saved.'));
      const data = await response.json() as { enabled: boolean; text: string };
      setSaved(data);
      // Flipping the switch must not wipe wording that is still being typed.
      if (wording === text) setText(data.text);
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
  return (
    <section className="mb-6 rounded-2xl border border-white/10 bg-[#101520] p-5 sm:p-7">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Timer className="size-4 text-[#ffb000]" />
            <h2 className="text-xl font-semibold">Show countdown</h2>
            <Switch aria-label="Show the countdown on stream" className="ml-2" checked={saved?.enabled ?? false} disabled={locked} onCheckedChange={(enabled) => { if (saved) void save(enabled, saved.text); }} />
          </div>
          <p className="mt-1 text-sm text-slate-400">Counts down to 4 PM Pacific every day, starting at 9 AM. At 4 PM it says “We&apos;re live!” for 5 minutes, then disappears by itself.</p>
          <form className="mt-4 max-w-md" onSubmit={(event) => { event.preventDefault(); if (saved) void save(saved.enabled, text); }}>
            <label htmlFor="countdown-text" className="block text-xs font-medium text-slate-400">Words above the clock</label>
            <div className="mt-1.5 flex gap-2">
              <Input id="countdown-text" value={text} maxLength={MAX_COUNTDOWN_TEXT} placeholder={DEFAULT_COUNTDOWN_TEXT} disabled={locked} onChange={(event) => setText(event.target.value)} className="h-11 border-white/15 bg-[#151b27] text-white" />
              <Button type="submit" disabled={locked || text === saved?.text} className="h-11 bg-[#ffb000] text-black hover:bg-[#ffc13b]">Save</Button>
            </div>
          </form>
          <p className="mt-2 min-h-4 text-xs text-slate-500">
            {!adminKey ? 'Enter your admin key (Custom headlines, below) to change it.' : state === 'saving' ? 'Saving…' : state === 'saved' ? 'Saved. On stream within 15 seconds.' : ''}
          </p>
          <Button variant="outline" className="mt-3 border-white/15 bg-white/5 text-white hover:bg-white/10" onClick={() => void copyUrl()}>
            {copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy countdown URL'}
          </Button>
          <p className="mt-3 text-xs leading-5 text-slate-500">
            Add it in OBS as its own Browser Source, 600 × 150, and drag it anywhere. To place it when the countdown isn&apos;t showing, add <code>?left=600</code> to the address for a 10-minute test, then take it off again.
          </p>
        </div>
        <div className="w-[240px] shrink-0">
          <p className="mb-1.5 text-xs text-slate-500">Preview</p>
          <div className="relative h-[60px] w-[240px] overflow-hidden rounded-lg bg-[radial-gradient(circle_at_35%_25%,#26364c,#0b1018_65%)]">
            {/* ?left= shows a sample clock at any time of day; reloaded whenever something is saved. */}
            {saved?.enabled && <iframe key={saved.text} title="Countdown preview" src="/countdown?left=1200" width={600} height={150} className="absolute left-0 top-0 origin-top-left border-0" style={{ transform: 'scale(0.4)' }} />}
          </div>
          <p className="mt-1.5 text-xs text-slate-500">{saved && !saved.enabled ? 'Off: nothing shows.' : 'Sample time.'}</p>
        </div>
      </div>
    </section>
  );
}

function PreviewStage({ frameRef, unsaved, feedChanged, adminKey, onError }: { frameRef: RefObject<HTMLIFrameElement | null>; unsaved: boolean; feedChanged: boolean; adminKey: string; onError: (message: string) => void }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0.5);
  const [skip, setSkip] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [shape, setShape] = useState<StageShape>('vertical');
  const stage = STAGES[shape];

  // Remember the chosen shape in this browser (a convenience; the default is vertical).
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('ticker-preview-shape');
      if (saved === 'horizontal' || saved === 'vertical') setShape(saved);
    } catch {
      // storage blocked: keep the default
    }
  }, []);
  function chooseShape(next: StageShape) {
    setShape(next);
    try {
      window.localStorage.setItem('ticker-preview-shape', next);
    } catch {
      // not remembered, still works
    }
  }

  // "Skip ahead": OBS (and this preview) check every 5 seconds and crossfade to the next part.
  async function skipAhead() {
    setSkip('sending');
    try {
      const response = await fetch('/api/advance', { method: 'POST', headers: { 'X-Admin-Key': adminKey } });
      if (!response.ok) throw new Error(await errorFrom(response, 'Skip ahead did not go through.'));
      setSkip('sent');
      window.setTimeout(() => setSkip('idle'), 5500);
    } catch (err) {
      setSkip('idle');
      onError(err instanceof Error ? err.message : 'Skip ahead did not go through.');
    }
  }

  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    // ResizeObserver fires once on observe(), so this also sets the initial scale.
    const observer = new ResizeObserver(() => setScale(box.clientWidth / stage.width));
    observer.observe(box);
    return () => observer.disconnect();
  }, [stage.width]);

  return (
    <section className="mb-6 overflow-hidden rounded-2xl border border-white/10 bg-[#101520]">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
        <div className="flex items-center gap-2">
          <MonitorPlay className="size-4 text-[#ffb000]" />
          <h2 className="font-semibold">Live preview</h2>
          <div className="ml-1 flex rounded-lg border border-white/10 bg-black/30 p-0.5 text-xs" role="group" aria-label="Stream shape">
            {(Object.keys(STAGES) as StageShape[]).map((key) => (
              <button key={key} type="button" aria-pressed={shape === key} onClick={() => chooseShape(key)} className={`rounded-md px-2 py-1 font-medium ${shape === key ? 'bg-white/15 text-white' : 'text-slate-500 hover:text-slate-300'}`}>
                {STAGES[key].label.replace(' x ', ' × ')}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {unsaved ? (
            <span className="rounded-full bg-[#ffb000]/15 px-2.5 py-1 font-semibold text-[#ffc13b]">Unsaved changes — not on stream yet</span>
          ) : (
            <span className="rounded-full bg-emerald-400/10 px-2.5 py-1 font-semibold text-emerald-300">Matches what OBS shows</span>
          )}
          {feedChanged && <span className="rounded-full bg-white/5 px-2.5 py-1 text-slate-400">New feed headlines load after saving</span>}
          <Button
            type="button"
            disabled={!adminKey || skip === 'sending'}
            title={adminKey ? 'End the current segment or promo and crossfade to the next one (on stream within 5 seconds)' : 'Enter your admin key first'}
            onClick={skipAhead}
            className="h-8 bg-[#ffb000] px-3 text-xs font-semibold text-black hover:bg-[#ffc13b]"
          >
            {skip === 'sent' ? <><Check /> Skipping — on stream within 5 sec</> : <><SkipForward /> Skip ahead</>}
          </Button>
        </div>
      </div>
      <div className="bg-black/40">
      <div ref={boxRef} className={`relative mx-auto w-full overflow-hidden bg-[radial-gradient(circle_at_35%_25%,#26364c,#0b1018_65%)] ${shape === 'vertical' ? 'max-w-[720px]' : ''}`} style={{ aspectRatio: `${stage.width} / ${VISIBLE_HEIGHT}` }}>
        <div aria-hidden="true" className="absolute inset-0 bg-[linear-gradient(transparent_49.5%,rgb(255_255_255/4%)_50%,transparent_50.5%),linear-gradient(90deg,transparent_49.5%,rgb(255_255_255/4%)_50%,transparent_50.5%)]" />
        <iframe
          ref={frameRef}
          title="Ticker preview"
          src="/ticker?preview=1"
          width={stage.width}
          height={TICKER_SOURCE_HEIGHT}
          className="absolute left-0 top-0 origin-top-left border-0 bg-transparent"
          // Same size as the OBS source, placed in the middle of the stream frame.
          style={{ transform: `translateY(${((VISIBLE_HEIGHT - TICKER_SOURCE_HEIGHT) / 2) * scale}px) scale(${scale})` }}
        />
      </div>
      </div>
      <p className="px-5 py-3 text-xs text-slate-500">Preview never uses up your “front once” headlines — only the OBS source does.</p>
    </section>
  );
}
