import { env } from 'cloudflare:workers';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { DEFAULT_COUNTDOWN_TEXT, DEFAULT_START_MINUTES, MAX_COUNTDOWN_TEXT, type CountdownColors } from '@/lib/countdown';
import { HEIGHT_RANGE, POSITIONS, WIDTH_RANGE, type CountdownPosition } from '@/lib/countdown-layout';
import { readJsonObject } from '@/lib/request-body';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };
const defaultColors: CountdownColors = { accentColor: '#ffb000', backgroundColor: '#0a0e16', textColor: '#ffffff' };
const isHex = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);

const isPosition = (value: unknown): value is CountdownPosition => (POSITIONS as readonly unknown[]).includes(value);

type Row = CountdownColors & { enabled: number; text: string; startMinutes: number; opacity: number; width: number; height: number; position: string; ownColors: string | null };

/** Saved colors, or null when the countdown follows the ticker's colors. */
function parseColors(value: unknown): CountdownColors | null {
  try {
    const data = (typeof value === 'string' ? JSON.parse(value) : value) as Partial<CountdownColors> | null;
    if (!data || !isHex(data.accentColor) || !isHex(data.backgroundColor) || !isHex(data.textColor)) return null;
    return { accentColor: data.accentColor, backgroundColor: data.backgroundColor, textColor: data.textColor };
  } catch {
    return null;
  }
}

async function read() {
  const row = await env.DB.prepare(
    'SELECT countdown_enabled AS enabled, countdown_text AS text, countdown_start_minutes AS startMinutes, countdown_colors AS ownColors, countdown_opacity AS opacity, countdown_width AS width, countdown_height AS height, countdown_position AS position, accent_color AS accentColor, background_color AS backgroundColor, text_color AS textColor FROM ticker_settings WHERE id = 1',
  ).first<Row>();
  const tickerColors = row ? { accentColor: row.accentColor, backgroundColor: row.backgroundColor, textColor: row.textColor } : defaultColors;
  const ownColors = parseColors(row?.ownColors);
  return {
    enabled: row ? row.enabled !== 0 : true,
    text: row?.text || DEFAULT_COUNTDOWN_TEXT,
    startMinutes: row?.startMinutes ?? DEFAULT_START_MINUTES,
    opacity: row?.opacity ?? 100,
    width: row?.width ?? WIDTH_RANGE.default,
    height: row?.height ?? HEIGHT_RANGE.default,
    position: isPosition(row?.position) ? row.position : 'middle',
    // The colors to draw with, then what they are made of (for the control panel).
    ...(ownColors ?? tickerColors),
    ownColors,
    tickerColors,
    now: Date.now(),
  };
}

/** Countdown settings plus the server's clock. The /countdown overlay polls this. */
export async function GET() {
  try {
    return Response.json(await read(), { headers: noStore });
  } catch {
    // Never an error on air: the overlay keeps showing what it had.
    return Response.json({ enabled: null, now: Date.now() }, { headers: noStore });
  }
}

/** Control panel: change any of on/off, wording, start time, colors, background opacity, size and position. Anything left out stays as it was. */
export async function POST(request: Request) {
  if (!isAdmin(request)) return unauthorized();
  const body = await readJsonObject(request);
  const changes: [column: string, value: string | number | null][] = [];
  const reject = (error: string) => Response.json({ error }, { status: 400, headers: noStore });

  if (body.enabled !== undefined) {
    if (typeof body.enabled !== 'boolean') return reject('The countdown can only be on or off.');
    changes.push(['countdown_enabled', body.enabled ? 1 : 0]);
  }
  if (body.text !== undefined) {
    if (typeof body.text !== 'string' || body.text.trim().length > MAX_COUNTDOWN_TEXT) return reject(`The countdown wording can be up to ${MAX_COUNTDOWN_TEXT} characters.`);
    changes.push(['countdown_text', body.text.trim() || DEFAULT_COUNTDOWN_TEXT]);
  }
  if (body.startMinutes !== undefined) {
    const minutes = body.startMinutes;
    if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 0 || minutes >= 1440) return reject('Pick a valid start time.');
    changes.push(['countdown_start_minutes', minutes]);
  }
  if (body.ownColors !== undefined) {
    const colors = parseColors(body.ownColors);
    if (body.ownColors !== null && !colors) return reject('Pick valid countdown colors.');
    changes.push(['countdown_colors', colors && JSON.stringify(colors)]);
  }
  if (body.opacity !== undefined) {
    const opacity = body.opacity;
    if (typeof opacity !== 'number' || !Number.isInteger(opacity) || opacity < 0 || opacity > 100) return reject('Background opacity must be 0–100%.');
    changes.push(['countdown_opacity', opacity]);
  }
  for (const [key, column, range] of [['width', 'countdown_width', WIDTH_RANGE], ['height', 'countdown_height', HEIGHT_RANGE]] as const) {
    const size = body[key];
    if (size === undefined) continue;
    if (typeof size !== 'number' || !Number.isInteger(size) || size < range.min || size > range.max) return reject(`The countdown ${key} must be ${range.min}–${range.max}.`);
    changes.push([column, size]);
  }
  if (body.position !== undefined) {
    if (!isPosition(body.position)) return reject('The countdown can sit at the top, middle or bottom.');
    changes.push(['countdown_position', body.position]);
  }
  if (!changes.length) return reject('Nothing to change.');

  // Make sure the settings row exists (fresh database), then save.
  await env.DB.prepare('INSERT OR IGNORE INTO ticker_settings (id, updated_at) VALUES (1, ?)').bind(Date.now()).run();
  await env.DB.prepare(`UPDATE ticker_settings SET ${changes.map(([column]) => `${column} = ?`).join(', ')} WHERE id = 1`).bind(...changes.map(([, value]) => value)).run();
  return Response.json(await read(), { headers: noStore });
}
