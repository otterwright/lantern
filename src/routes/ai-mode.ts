import { Hono } from 'hono';
import { z } from 'zod';
import { db } from '../db/client';
import { llm } from '../llm';
import { zodErrorBody } from '../server/errors';

export const aiModeSettings = new Hono();

// Whether searches use Claude. auto = on when the `claude` CLI answers --version.
// Off means keyword search only: no nl-filter, no L2, results ranked locally.
export const AiModeSchema = z.object({ mode: z.enum(['auto', 'on', 'off']) });
export type AiMode = z.infer<typeof AiModeSchema>;

const DEFAULT_AI_MODE: AiMode = { mode: 'auto' };

export function readAiMode(): AiMode {
  const row = db
    .query<{ value_json: string }, []>("SELECT value_json FROM settings WHERE key = 'ai_mode'")
    .get();
  if (!row) return DEFAULT_AI_MODE;
  const parsed = AiModeSchema.safeParse(JSON.parse(row.value_json));
  return parsed.success ? parsed.data : DEFAULT_AI_MODE;
}

async function claudeAvailable(): Promise<boolean> {
  return (await llm.healthcheck()).ok;
}

/** Whether this search may call the LLM. `on` trusts the user even if the CLI check fails. */
export async function aiEnabled(): Promise<boolean> {
  const { mode } = readAiMode();
  if (mode === 'off') return false;
  if (mode === 'on') return true;
  return claudeAvailable();
}

aiModeSettings.get('/', async (c) => {
  const settings = readAiMode();
  const available = await claudeAvailable();
  const enabled = settings.mode === 'on' || (settings.mode === 'auto' && available);
  return c.json({ settings, available, enabled });
});

aiModeSettings.put('/', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = AiModeSchema.safeParse(body);
  if (!parsed.success) return c.json(zodErrorBody(parsed.error), 400);
  db.run(
    `INSERT INTO settings (key, value_json, updated_at) VALUES ('ai_mode', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
    [JSON.stringify(parsed.data), Date.now()],
  );
  return c.json({ ok: true, settings: parsed.data });
});
