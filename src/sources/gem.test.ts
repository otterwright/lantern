import { afterEach, describe, expect, test } from 'vitest';
import { JobShape } from '../core/job';
import type { Job, SourceContext } from '../core/job';
import { GemAdapter, parseGem } from './gem';

// Modelled on api.gem.com/job_board/v0/gem/job_posts/ (2026-12-06), content trimmed.
const JSON_POSTS = [
  {
    absolute_url: 'https://jobs.gem.com/gem/am9icG9zdDoxt66',
    content: '<h2>Role Details</h2><ul><li>Based in <strong>San Francisco</strong></li></ul>',
    created_at: '2026-03-02T22:19:39.236Z',
    employment_type: 'full_time',
    first_published_at: '2026-03-05T00:36:12.573Z',
    id: 'am9icG9zdDoxt66',
    location: { name: 'San Francisco, United States' },
    location_type: 'hybrid',
    title: 'Engineering Manager (AI Products)',
  },
  {
    absolute_url: 'https://jobs.gem.com/gem/remote1',
    content: '',
    id: 'remote1',
    location: { name: '' },
    location_type: 'remote',
    title: 'Support Engineer',
  },
  { absolute_url: '', title: 'No URL' },
];

describe('parseGem', () => {
  test('maps fields from real keys only', () => {
    const jobs = parseGem(JSON_POSTS, 'Gem');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      external_id: 'am9icG9zdDoxt66',
      url: 'https://jobs.gem.com/gem/am9icG9zdDoxt66',
      title: 'Engineering Manager (AI Products)',
      company: 'Gem',
      location: 'San Francisco, United States',
      remote: false,
      jd_text: expect.stringContaining('Based in San Francisco'),
      posted_at: Date.parse('2026-03-05T00:36:12.573Z'),
      employment_type: 'full_time',
    });
    expect(jobs[0].jd_text).not.toContain('<');
    for (const j of jobs) expect(JobShape.safeParse(j).success).toBe(true);
  });

  test('remote from location_type; empty content, missing dates and types stay unset', () => {
    const j = parseGem(JSON_POSTS, 'Gem')[1];
    expect(j.remote).toBe(true);
    expect(j.jd_text).toBeUndefined();
    expect(j.posted_at).toBeNull();
    expect(j.employment_type).toBeUndefined();
    expect(j.salary_min_usd).toBeUndefined();
  });

  test('returns [] for non-array input', () => {
    expect(parseGem({}, 'Gem')).toEqual([]);
  });
});

describe('GemAdapter', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  function makeCtx(identifier: string): SourceContext {
    return { sourceId: 1, config: { identifier, display_name: 'Acme' }, emitProgress: () => {}, abortSignal: new AbortController().signal };
  }

  test('fetches job_posts from api.gem.com only, accepting a leading dash', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(JSON_POSTS), { status: 200 });
    }) as unknown as typeof fetch;
    const jobs: Job[] = [];
    for await (const j of new GemAdapter().fetch(makeCtx('-joinforage'))) jobs.push(j);
    expect(jobs).toHaveLength(2);
    expect(urls).toEqual(['https://api.gem.com/job_board/v0/-joinforage/job_posts/']);
  });

  test('rejects slugs that escape the host or path', async () => {
    globalThis.fetch = (async () => new Response('[]', { status: 200 })) as unknown as typeof fetch;
    for (const slug of ['../admin', 'a/b', 'evil.com', 'a@evil.com', 'a%2fb', '', 'x'.repeat(65)]) {
      await expect((async () => { for await (const _ of new GemAdapter().fetch(makeCtx(slug))) void _; })()).rejects.toThrow(/not a valid slug/);
    }
  });
});
