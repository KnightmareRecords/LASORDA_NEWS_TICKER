import { env } from 'cloudflare:workers';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { joinFeedList, MAX_FEEDS, parseFeedList } from '@/lib/feeds';
import { POSITIONS } from '@/lib/countdown-layout';
import { BAR_HEIGHT, BAR_WIDTH, TEXT_SIZE } from '@/lib/ticker-size';
import { readJsonObject } from '@/lib/request-body';

export const dynamic = 'force-dynamic';

const defaults = {
  accentColor: '#ffb000',
  backgroundColor: '#0a0e16',
  textColor: '#ffffff',
  fontFamily: 'Geist',
  fontSize: 25,
  scrollSpeed: 90,
  barHeight: 0,
  barWidth: 0,
  barPosition: 'top',
  feedUrl: 'https://www.espn.com/espn/rss/news',
  feedLabel: 'SPORTS',
  aiSummaries: true,
  segmentSeconds: 180,
  promoSeconds: 10,
  scoresEnabled: true,
};
const inRange = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && value >= min && value <= max;

const fonts = ['Geist', 'Arial', 'Impact', 'Georgia', 'Courier New'];
const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
const isSafeFeedUrl = (value: unknown): value is string => {
  if (typeof value !== 'string' || value.length > 2000) return false;
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol)) return false;
    const host = url.hostname.toLowerCase();
    return !(
      host === 'localhost' ||
      host === '::1' ||
      host.endsWith('.local') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    );
  } catch {
    return false;
  }
};

async function read() {
  const row = await env.DB.prepare(
    'SELECT accent_color AS accentColor, background_color AS backgroundColor, text_color AS textColor, font_family AS fontFamily, font_size AS fontSize, scroll_speed AS scrollSpeed, bar_height AS barHeight, bar_width AS barWidth, bar_position AS barPosition, feed_url AS feedUrl, feed_label AS feedLabel, ai_summaries AS aiSummaries, segment_seconds AS segmentSeconds, promo_seconds AS promoSeconds, scores_enabled AS scoresEnabled FROM ticker_settings WHERE id = 1',
  ).first<Record<string, unknown>>();
  return row ? { ...row, aiSummaries: row.aiSummaries !== 0, scoresEnabled: row.scoresEnabled !== 0 } : defaults;
}

export async function GET() {
  return Response.json(await read(), { headers: { 'Cache-Control': 'no-store' } });
}

/** Ticker size changes in this request. Missing or invalid ones are left out, so they keep their saved value. */
function sizeChanges(body: Record<string, unknown>) {
  const changes: [column: string, value: string | number][] = [];
  for (const [key, column, range] of [['barHeight', 'bar_height', BAR_HEIGHT], ['barWidth', 'bar_width', BAR_WIDTH]] as const) {
    const value = body[key];
    if (value === 0 || inRange(value, range.min, range.max)) changes.push([column, Math.round(value)]);
  }
  const position = POSITIONS.find((name) => name === body.barPosition);
  if (position) changes.push(['bar_position', position]);
  return changes;
}

export async function PATCH(request: Request) {
  if (!isAdmin(request)) return unauthorized();
  const body = await readJsonObject(request);
  // feedUrl holds one or more feed addresses, one per line (lib/feeds.ts).
  const feedUrls = typeof body.feedUrl === 'string' ? parseFeedList(body.feedUrl) : [];
  const isSafe = (url: string): boolean => isSafeFeedUrl(url);
  const badFeed = feedUrls.find((url) => !isSafe(url));
  if (feedUrls.length === 0 || badFeed) {
    return Response.json({ error: badFeed ? `This isn't a valid public RSS or Atom address: ${badFeed.slice(0, 80)}` : 'Add at least one RSS or Atom feed address.' }, { status: 400 });
  }
  if (typeof body.feedUrl === 'string' && body.feedUrl.split(/[\r\n]+/).filter((line) => line.trim()).length > MAX_FEEDS) {
    return Response.json({ error: `Use at most ${MAX_FEEDS} feeds.` }, { status: 400 });
  }
  const settings = {
    accentColor: isHex(body.accentColor) ? body.accentColor : defaults.accentColor,
    backgroundColor: isHex(body.backgroundColor) ? body.backgroundColor : defaults.backgroundColor,
    textColor: isHex(body.textColor) ? body.textColor : defaults.textColor,
    fontFamily: typeof body.fontFamily === 'string' && fonts.includes(body.fontFamily) ? body.fontFamily : defaults.fontFamily,
    fontSize: typeof body.fontSize === 'number' && body.fontSize >= TEXT_SIZE.min && body.fontSize <= TEXT_SIZE.max ? Math.round(body.fontSize) : defaults.fontSize,
    scrollSpeed: typeof body.scrollSpeed === 'number' && body.scrollSpeed >= 30 && body.scrollSpeed <= 180 ? Math.round(body.scrollSpeed) : defaults.scrollSpeed,
    feedUrl: joinFeedList(feedUrls),
    feedLabel: typeof body.feedLabel === 'string' && body.feedLabel.trim() ? body.feedLabel.trim().slice(0, 18).toUpperCase() : defaults.feedLabel,
    aiSummaries: typeof body.aiSummaries === 'boolean' ? body.aiSummaries : defaults.aiSummaries,
    segmentSeconds: inRange(body.segmentSeconds, 30, 900) ? Math.round(body.segmentSeconds) : defaults.segmentSeconds,
    promoSeconds: inRange(body.promoSeconds, 3, 60) ? Math.round(body.promoSeconds) : defaults.promoSeconds,
    scoresEnabled: typeof body.scoresEnabled === 'boolean' ? body.scoresEnabled : defaults.scoresEnabled,
  };
  await env.DB.prepare(
    `INSERT INTO ticker_settings (id, accent_color, background_color, text_color, font_family, font_size, scroll_speed, feed_url, feed_label, ai_summaries, segment_seconds, promo_seconds, scores_enabled, updated_at)
     VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET accent_color = excluded.accent_color, background_color = excluded.background_color,
       text_color = excluded.text_color, font_family = excluded.font_family, font_size = excluded.font_size,
       scroll_speed = excluded.scroll_speed, feed_url = excluded.feed_url, feed_label = excluded.feed_label, ai_summaries = excluded.ai_summaries,
       segment_seconds = excluded.segment_seconds, promo_seconds = excluded.promo_seconds, scores_enabled = excluded.scores_enabled, updated_at = excluded.updated_at`,
  ).bind(settings.accentColor, settings.backgroundColor, settings.textColor, settings.fontFamily, settings.fontSize, settings.scrollSpeed, settings.feedUrl, settings.feedLabel, settings.aiSummaries ? 1 : 0, settings.segmentSeconds, settings.promoSeconds, settings.scoresEnabled ? 1 : 0, Date.now()).run();
  const size = sizeChanges(body);
  if (size.length) {
    await env.DB.prepare(`UPDATE ticker_settings SET ${size.map(([column]) => `${column} = ?`).join(', ')} WHERE id = 1`).bind(...size.map(([, value]) => value)).run();
  }
  return Response.json(await read());
}
