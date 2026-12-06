import { beforeEach, expect, test } from 'vitest';
import { req, resetDb } from '../test-harness';

beforeEach(() => resetDb());

test('AI mode defaults to auto, saves a valid mode and refuses others', async () => {
  const first = await (await req('/api/settings/ai-mode')).json();
  expect(first).toEqual({ settings: { mode: 'auto' }, available: true, enabled: true });

  const bad = await req('/api/settings/ai-mode', { method: 'PUT', body: JSON.stringify({ mode: 'maybe' }) });
  expect(bad.status).toBe(400);

  const put = await req('/api/settings/ai-mode', { method: 'PUT', body: JSON.stringify({ mode: 'off' }) });
  expect(put.status).toBe(200);
  const after = await (await req('/api/settings/ai-mode')).json();
  expect(after.enabled).toBe(false);
});

test('with AI off, health does not count the LLM check as failing', async () => {
  await req('/api/settings/ai-mode', { method: 'PUT', body: JSON.stringify({ mode: 'off' }) });
  const res = await req('/api/health');
  expect(res.status).toBe(200);
  expect((await res.json()).checks.llm.detail).toMatch(/AI off/);
});
