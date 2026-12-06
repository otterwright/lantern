import { beforeEach, expect, test } from 'vitest';
import { memDb, scan, bus, insertSource, insertJob, resetDb, seedEmbeddingsOff } from '../test-harness';

beforeEach(() => {
  resetDb();
  seedEmbeddingsOff();
});

test('runLocalRankPass scores the run survivors, finishes the run, then emits a local l2_done', async () => {
  const runId = memDb.query<{ id: number }, []>(`INSERT INTO runs (started_at) VALUES (1) RETURNING id`).get()!.id;
  const src = insertSource();
  const best = insertJob(src, { l1_pass: 1, last_run_id: runId });
  const other = insertJob(src, { l1_pass: 1, last_run_id: runId });
  const failed = insertJob(src, { l1_pass: 0, last_run_id: runId, rank_score: 0.9 });

  const events: { type: string; data?: { local?: boolean } }[] = [];
  const off = bus.subscribe(runId, (e: { type: string; data?: { local?: boolean } }) => {
    if (e.type === 'l2_done') {
      const run = memDb.query('SELECT finished_at FROM runs WHERE id = ?').get(runId) as { finished_at: number | null };
      expect(run.finished_at).not.toBeNull();
    }
    events.push(e);
  });

  await scan.runLocalRankPass(runId, 'title:\n  positive: [engineer]\n', async (jobs: { id: number }[], _q: string, opts: { scores?: Map<number, number> } = {}) => {
    opts.scores?.set(best, 0.8);
    opts.scores?.set(other, 0.3);
    return jobs;
  });
  off?.();

  const score = (id: number) => (memDb.query('SELECT rank_score FROM jobs WHERE id = ?').get(id) as { rank_score: number | null }).rank_score;
  expect(score(best)).toBe(0.8);
  expect(score(other)).toBe(0.3);
  expect(score(failed)).toBeNull();
  expect(events.find(e => e.type === 'l2_done')?.data?.local).toBe(true);
});
