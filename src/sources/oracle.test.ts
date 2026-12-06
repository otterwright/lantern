import { afterEach, describe, expect, test } from 'vitest';
import type { Job, SourceContext } from '../core/job';
import { OracleAdapter, parseOracle, parseOracleDetail, parseOracleTotal, resolveOracleHost } from './oracle';

// Shape captured live (eeho.fa.us2.oraclecloud.com, site CX_1, 2026-12-06).
const PAGE = {
  items: [
    {
      TotalJobsCount: 3112,
      requisitionList: [
        { Id: '333288', Title: 'Senior Data Center Engineer', PostedDate: '2026-12-04', PrimaryLocation: 'NM, United States', WorkplaceType: '' },
        { Id: '333289', Title: 'Cloud Engineer (Remote)', PostedDate: 'garbage', PrimaryLocation: 'Austin, TX, United States' },
        { Id: '', Title: 'No id' },
        { Id: '1', Title: '' },
        { Id: '../x', Title: 'Bad id' },
      ],
    },
  ],
};

describe('resolveOracleHost', () => {
  test('builds an oraclecloud.com host from the prefix', () => {
    expect(resolveOracleHost('eeho.fa.us2')).toBe('eeho.fa.us2.oraclecloud.com');
  });
  test.each(['evil.com/x', 'a.b@evil', 'eeho.fa.us2.evil.com', 'eeho.fa.us2/..', 'evil.com', '', 'a.fa.us2:8080', 'a.fa.us2#'])(
    'rejects escaping prefix %j',
    prefix => {
      expect(() => resolveOracleHost(prefix)).toThrow();
    },
  );
});

describe('parseOracle', () => {
  const jobs = parseOracle(PAGE, 'eeho.fa.us2.oraclecloud.com', 'CX_1', 'Oracle');

  test('maps fields and builds the candidate-experience URL', () => {
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      external_id: '333288',
      title: 'Senior Data Center Engineer',
      url: 'https://eeho.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/job/333288',
      company: 'Oracle',
      location: 'NM, United States',
      posted_at: Date.parse('2026-12-04'),
    });
    expect(jobs[0].remote).toBeUndefined();
    expect(jobs[1].remote).toBe(true);
    expect(jobs[1].posted_at).toBeNull();
  });

  test('omits jd_text and salary, drops rows without a safe id or title', () => {
    expect(jobs[0].jd_text).toBeUndefined();
    expect(jobs[0].salary_min_usd).toBeUndefined();
  });

  test('tolerates malformed payloads', () => {
    expect(parseOracle(null, 'h', 's', 'c')).toEqual([]);
    expect(parseOracle({ items: [{}] }, 'h', 's', 'c')).toEqual([]);
    expect(parseOracleTotal(PAGE)).toBe(3112);
    expect(parseOracleTotal({})).toBeNull();
  });
});

describe('parseOracleDetail', () => {
  test('joins description, responsibilities and qualifications as text', () => {
    const out = parseOracleDetail({
      items: [{ ExternalDescriptionStr: '<p>About <b>us</b></p>', ExternalResponsibilitiesStr: '<p>Build things</p>', ExternalQualificationsStr: null }],
    });
    expect(out?.jd_text).toContain('About us');
    expect(out?.jd_text).toContain('Build things');
    expect(out?.jd_text).not.toContain('<');
  });
  test('returns null for an unknown id (items: []) or empty body', () => {
    expect(parseOracleDetail({ items: [] })).toBeNull();
    expect(parseOracleDetail(null)).toBeNull();
    expect(parseOracleDetail({ items: [{ ExternalDescriptionStr: '' }] })).toBeNull();
  });
});

describe('OracleAdapter', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });

  function makeCtx(overrides: Record<string, unknown> = {}): SourceContext {
    return {
      sourceId: 1,
      config: { identifier: 'eeho.fa.us2', display_name: 'Oracle', site: 'CX_1', ...overrides },
      emitProgress: () => {},
      abortSignal: new AbortController().signal,
    };
  }

  function makePage(count: number, startAt: number, totalCount = 60) {
    return {
      items: [{
        TotalJobsCount: totalCount,
        requisitionList: Array.from({ length: count }, (_, i) => ({ Id: String(startAt + i + 1), Title: `Job ${startAt + i}` })),
      }],
    };
  }

  test('pages with offset until a short page, on the exact host', async () => {
    const urls: string[] = [];
    const pages = [makePage(25, 0), makePage(25, 25), makePage(5, 50)];
    globalThis.fetch = (async (input: unknown) => {
      urls.push(String(input));
      return new Response(JSON.stringify(pages[urls.length - 1]), { status: 200 });
    }) as unknown as typeof fetch;

    const jobs: Job[] = [];
    for await (const job of new OracleAdapter().fetch(makeCtx())) jobs.push(job);
    expect(jobs).toHaveLength(55);
    expect(urls).toHaveLength(3);
    expect(urls[1]).toContain('https://eeho.fa.us2.oraclecloud.com/hcmRestApi/');
    expect(urls[1]).toContain('finder=findReqs;siteNumber=CX_1,limit=25,offset=25');
  });

  test('stops at the reported total even when the last page is full', async () => {
    let call = 0;
    globalThis.fetch = (async () => {
      call++;
      return new Response(JSON.stringify(makePage(25, (call - 1) * 25, 50)), { status: 200 });
    }) as unknown as typeof fetch;
    const jobs: Job[] = [];
    for await (const job of new OracleAdapter().fetch(makeCtx())) jobs.push(job);
    expect(jobs).toHaveLength(50);
    expect(call).toBe(2);
  });

  test('refuses a host prefix that tries to escape before any request', async () => {
    let called = false;
    globalThis.fetch = (async () => {
      called = true;
      return new Response('{}');
    }) as unknown as typeof fetch;
    for (const identifier of ['evil.com/x', 'a.b@evil']) {
      await expect(async () => {
        for await (const _ of new OracleAdapter().fetch(makeCtx({ identifier }))) void _;
      }).rejects.toThrow();
    }
    expect(called).toBe(false);
  });

  test('enrich fills jd_text from the detail endpoint; an empty body gives null', async () => {
    const urls: string[] = [];
    let body = '{"items":[{"ExternalDescriptionStr":"<p>Hello role</p>"}]}';
    globalThis.fetch = (async (input: unknown) => {
      urls.push(String(input));
      return new Response(body, { status: 200 });
    }) as unknown as typeof fetch;
    const job: Job = { external_id: '333288', url: 'https://x/y', title: 'T', company: 'Oracle' };
    expect(await new OracleAdapter().enrich(job, makeCtx())).toEqual({ jd_text: 'Hello role' });
    expect(urls[0]).toContain('recruitingCEJobRequisitionDetails');
    expect(urls[0]).toContain('Id=%22333288%22,siteNumber=CX_1');
    body = '';
    expect(await new OracleAdapter().enrich(job, makeCtx())).toBeNull();
  });
});
