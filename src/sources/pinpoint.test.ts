import { afterEach, describe, expect, test } from 'vitest';
import { JobShape } from '../core/job';
import type { Job, SourceContext } from '../core/job';
import { PinpointAdapter, parsePinpoint } from './pinpoint';

// Modelled on workwithus.pinpointhq.com/postings.json (2026-12-06), trimmed.
const JSON_DOC = {
  data: [
    {
      id: '604756',
      title: 'Senior Product Marketing Manager',
      url: 'https://workwithus.pinpointhq.com/en/postings/207471c2',
      description: '<div><!--block-->Hi <b>there</b></div>',
      key_responsibilities: '<ul><li>Own positioning</li></ul>',
      skills_knowledge_expertise: null,
      benefits: '<div>Unlimited holidays</div>',
      employment_type: 'full_time',
      workplace_type: 'remote',
      compensation_visible: false,
      compensation_minimum: null,
      compensation_maximum: null,
      compensation_currency: null,
      compensation_frequency: null,
      location: { city: 'London', name: 'United Kingdom', province: 'London' },
    },
    {
      id: '2',
      title: 'Analyst',
      url: 'https://workwithus.pinpointhq.com/en/postings/b',
      workplace_type: 'hybrid',
      compensation_visible: true,
      compensation_minimum: 50000,
      compensation_maximum: 60000,
      compensation_currency: 'GBP',
      compensation_frequency: 'yearly',
      location: null,
    },
    { id: '3', title: '', url: 'x' },
  ],
};

describe('parsePinpoint', () => {
  test('maps fields and joins the HTML sections into jd_text', () => {
    const jobs = parsePinpoint(JSON_DOC, 'Pinpoint');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      external_id: '604756',
      url: 'https://workwithus.pinpointhq.com/en/postings/207471c2',
      title: 'Senior Product Marketing Manager',
      company: 'Pinpoint',
      location: 'London, United Kingdom',
      remote: true,
      employment_type: 'full_time',
    });
    expect(jobs[0].jd_text).toContain('Hi there');
    expect(jobs[0].jd_text).toContain('Own positioning');
    expect(jobs[0].jd_text).not.toContain('<');
    expect(jobs[0].salary_min_usd).toBeUndefined();
    for (const j of jobs) expect(JobShape.safeParse(j).success).toBe(true);
  });

  test('salary only when visible; null location gives empty string; hybrid is not remote', () => {
    const j = parsePinpoint(JSON_DOC, 'Pinpoint')[1];
    expect(j).toMatchObject({ salary_min_usd: 50000, salary_max_usd: 60000, salary_currency: 'GBP', location: '', remote: false });
    expect(j.jd_text).toBeUndefined();
  });

  test('returns [] for a missing data array', () => {
    expect(parsePinpoint({}, 'X')).toEqual([]);
    expect(parsePinpoint(null, 'X')).toEqual([]);
  });
});

describe('PinpointAdapter', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  function makeCtx(identifier: string): SourceContext {
    return { sourceId: 1, config: { identifier, display_name: 'Acme' }, emitProgress: () => {}, abortSignal: new AbortController().signal };
  }

  test('fetches postings.json from the tenant host only', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      urls.push(url);
      return new Response(JSON.stringify(JSON_DOC), { status: 200 });
    }) as unknown as typeof fetch;
    const jobs: Job[] = [];
    for await (const j of new PinpointAdapter().fetch(makeCtx('workwithus'))) jobs.push(j);
    expect(jobs).toHaveLength(2);
    expect(urls).toEqual(['https://workwithus.pinpointhq.com/postings.json']);
  });

  test('rejects slugs that escape the host', async () => {
    globalThis.fetch = (async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    for (const slug of ['../admin', 'evil.com/x', 'a..b', 'a@evil.com', '-x']) {
      await expect((async () => { for await (const _ of new PinpointAdapter().fetch(makeCtx(slug))) void _; })()).rejects.toThrow(/not a valid slug/);
    }
  });
});
