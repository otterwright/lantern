import { afterEach, describe, expect, test } from 'vitest';
import { JobShape } from '../core/job';
import type { Job, SourceContext } from '../core/job';
import { ManatalAdapter, parseManatal, parseManatalNext } from './manatal';

// Modelled on core.api.manatal.com/open/v3/career-page/manatal/jobs/ (2026-12-06), trimmed.
const PAGE1 = {
  count: 3,
  next: 'https://core.api.manatal.com/open/v3/career-page/manatal/jobs/?page=2',
  previous: null,
  results: [
    {
      id: 2883259,
      hash: 'L9Y69V66',
      organization_name: 'Marketing',
      position_name: 'AI Content Marketing Internship',
      description: '<p><strong>Intro</strong> to <a href="https://x">Manatal</a></p>',
      location_display: 'Bangkok, Bangkok, Thailand',
      is_remote: null,
      contract_details: 'full_time',
      is_salary_visible: false,
    },
    { id: 2, hash: 'AAA', position_name: 'Remote Dev', description: '', location_display: '', is_remote: true, contract_details: 'weird' },
  ],
};
const PAGE2 = { count: 3, next: null, results: [{ id: 3, hash: 'BBB', position_name: 'Designer', description: '<p>Draw</p>' }] };

describe('parseManatal', () => {
  test('maps fields and builds the careers-page.com URL', () => {
    const jobs = parseManatal(PAGE1, 'Manatal', 'manatal');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      external_id: '2883259',
      url: 'https://www.careers-page.com/manatal/job/L9Y69V66',
      title: 'AI Content Marketing Internship',
      company: 'Manatal',
      location: 'Bangkok, Bangkok, Thailand',
      jd_text: 'Intro to Manatal',
      employment_type: 'full_time',
    });
    expect(jobs[0].remote).toBeUndefined();
    expect(jobs[1]).toMatchObject({ remote: true, employment_type: undefined });
    expect(jobs[1].jd_text).toBeUndefined();
    for (const j of jobs) expect(JobShape.safeParse(j).success).toBe(true);
  });

  test('returns [] for a missing results array', () => {
    expect(parseManatal({}, 'X', 's')).toEqual([]);
  });
});

describe('parseManatalNext', () => {
  test('follows only https next links on the API host', () => {
    expect(parseManatalNext(PAGE1)).toBe(PAGE1.next);
    expect(parseManatalNext({ next: null })).toBeNull();
    expect(parseManatalNext({ next: 'https://evil.com/open/v3/x' })).toBeNull();
    expect(parseManatalNext({ next: 'http://core.api.manatal.com/x' })).toBeNull();
    expect(parseManatalNext({ next: 'https://core.api.manatal.com.evil.com/x' })).toBeNull();
    expect(parseManatalNext({ next: 'not a url' })).toBeNull();
  });
});

describe('ManatalAdapter', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  function makeCtx(identifier: string): SourceContext {
    return { sourceId: 1, config: { identifier, display_name: 'Acme' }, emitProgress: () => {}, abortSignal: new AbortController().signal };
  }

  test('follows next across pages on the API host', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(url.includes('page=2') ? PAGE2 : PAGE1), { status: 200 });
    }) as unknown as typeof fetch;
    const jobs: Job[] = [];
    for await (const j of new ManatalAdapter().fetch(makeCtx('manatal'))) jobs.push(j);
    expect(jobs.map(j => j.title)).toEqual(['AI Content Marketing Internship', 'Remote Dev', 'Designer']);
    expect(urls).toEqual([
      'https://core.api.manatal.com/open/v3/career-page/manatal/jobs/',
      'https://core.api.manatal.com/open/v3/career-page/manatal/jobs/?page=2',
    ]);
  });

  test('stops at the page cap when next never ends', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(JSON.stringify({ ...PAGE1, next: 'https://core.api.manatal.com/open/v3/career-page/manatal/jobs/?page=2' }), { status: 200 });
    }) as unknown as typeof fetch;
    for await (const _ of new ManatalAdapter().fetch(makeCtx('manatal'))) void _;
    expect(calls).toBe(30);
  });

  test('does not follow an off-host next link', async () => {
    let calls = 0;
    globalThis.fetch = (async () => {
      calls++;
      return new Response(JSON.stringify({ ...PAGE1, next: 'https://evil.com/steal' }), { status: 200 });
    }) as unknown as typeof fetch;
    for await (const _ of new ManatalAdapter().fetch(makeCtx('manatal'))) void _;
    expect(calls).toBe(1);
  });

  test('rejects slugs that escape the host', async () => {
    globalThis.fetch = (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    for (const slug of ['../admin', 'a/b', 'a..b', 'a@evil.com', '-x']) {
      await expect((async () => { for await (const _ of new ManatalAdapter().fetch(makeCtx(slug))) void _; })()).rejects.toThrow(/not a valid slug/);
    }
  });
});
