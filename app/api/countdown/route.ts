import { env } from 'cloudflare:workers';
import { isAdmin, unauthorized } from '@/lib/admin-auth';
import { DEFAULT_COUNTDOWN_TEXT, MAX_COUNTDOWN_TEXT } from '@/lib/countdown';
import { readJsonObject } from '@/lib/request-body';

export const dynamic = 'force-dynamic';

const noStore = { 'Cache-Control': 'no-store' };

type Row = { enabled: number; text: string; accentColor: string; backgroundColor: string; textColor: string };

/** Countdown on/off, wording and colors, plus the server's clock. The /countdown overlay polls this. */
export async function GET() {
  try {
    const row = await env.DB.prepare(
      'SELECT countdown_enabled AS enabled, countdown_text AS text, accent_color AS accentColor, background_color AS backgroundColor, text_color AS textColor FROM ticker_settings WHERE id = 1',
    ).first<Row>();
    return Response.json({ ...row, enabled: row ? row.enabled !== 0 : true, text: row?.text || DEFAULT_COUNTDOWN_TEXT, now: Date.now() }, { headers: noStore });
  } catch {
    // Never an error on air: the overlay keeps showing what it had.
    return Response.json({ enabled: null, now: Date.now() }, { headers: noStore });
  }
}

/** Control panel: turn the countdown on or off and set the line above the clock. */
export async function POST(request: Request) {
  if (!isAdmin(request)) return unauthorized();
  const body = await readJsonObject(request);
  if (typeof body.enabled !== 'boolean' || typeof body.text !== 'string' || body.text.trim().length > MAX_COUNTDOWN_TEXT) {
    return Response.json({ error: `The countdown wording can be up to ${MAX_COUNTDOWN_TEXT} characters.` }, { status: 400, headers: noStore });
  }
  const text = body.text.trim() || DEFAULT_COUNTDOWN_TEXT;
  // Make sure the settings row exists (fresh database), then save.
  await env.DB.prepare('INSERT OR IGNORE INTO ticker_settings (id, updated_at) VALUES (1, ?)').bind(Date.now()).run();
  await env.DB.prepare('UPDATE ticker_settings SET countdown_enabled = ?, countdown_text = ? WHERE id = 1').bind(body.enabled ? 1 : 0, text).run();
  return Response.json({ enabled: body.enabled, text }, { headers: noStore });
}
