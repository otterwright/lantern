import { afterEach, describe, expect, test } from 'vitest';
import { JobShape } from '../core/job';
import type { Job, SourceContext } from '../core/job';
import { HomerunAdapter, parseHomerunAtom } from './homerun';

// Modelled on feed.homerun.co/jobs (2026-12-06), descriptions trimmed.
const ATOM = `<?xml version="1.0" encoding="UTF-8" ?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title type="text">Homerun</title>
  <link rel="alternate" type="text/html" href="https://feed.homerun.co/jobs_atom_x.xml" ></link>
  <entry>
    <title type="text">Sales Executive - Amsterdam</title>
    <link rel="alternate" type="text/html" href="https://jobs.homerun.co/sales-executive-amsterdam"></link>
    <id>job_QDap43MpzbNWsiVtxmUF</id>
    <summary type="html"><![CDATA[We&#039;re looking for a Sales Executive at Homerun.]]></summary>
    <content type="html"><![CDATA[We&#039;re looking for a Sales Executive at Homerun.]]></content>
    <description type="html"><![CDATA[<h2>About us</h2><p>Own the <strong>sales cycle</strong></p>]]></description>
    <location><name>Amsterdam</name></location>
    <type><name>Full-time</name></type>
    <salary_indication>€35000.00 to €40000.00 per year</salary_indication>
    <updated>2026-11-04 09:26:36</updated>
  </entry>
  <entry>
    <title type="text">Open application</title>
    <link rel="alternate" type="text/html" href="https://jobs.homerun.co/open"></link>
    <id>job_open</id>
    <summary type="html"><![CDATA[Blurb only.]]></summary>
    <content type="html"><![CDATA[Blurb only.]]></content>
    <location><name>Amsterdam</name></location>
    <type><name>Full-time / Part-time</name></type>
    <salary_indication>N/A</salary_indication>
  </entry>
  <entry>
    <title type="text">No link</title>
    <id>job_nolink</id>
  </entry>
</feed>`;

describe('parseHomerunAtom', () => {
  test('maps the description element, not the one-line summary', () => {
    const jobs = parseHomerunAtom(ATOM, 'Homerun');
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      external_id: 'job_QDap43MpzbNWsiVtxmUF',
      url: 'https://jobs.homerun.co/sales-executive-amsterdam',
      title: 'Sales Executive - Amsterdam',
      company: 'Homerun',
      location: 'Amsterdam',
      employment_type: 'full_time',
      salary_min_usd: 35000,
      salary_max_usd: 40000,
      salary_currency: 'EUR',
      posted_at: null,
    });
    expect(jobs[0].jd_text).toContain('Own the sales cycle');
    expect(jobs[0].jd_text).not.toContain('<');
    expect(jobs[0].jd_text).not.toContain("looking for");
    for (const j of jobs) expect(JobShape.safeParse(j).success).toBe(true);
  });

  test('ambiguous type and N/A salary stay unset; falls back to content for jd_text', () => {
    const j = parseHomerunAtom(ATOM, 'Homerun')[1];
    expect(j.employment_type).toBeUndefined();
    expect(j.salary_min_usd).toBeUndefined();
    expect(j.jd_text).toBe('Blurb only.');
  });

  test('returns [] for empty or non-XML input', () => {
    expect(parseHomerunAtom('', 'X')).toEqual([]);
    expect(parseHomerunAtom('not xml', 'X')).toEqual([]);
  });
});

describe('HomerunAdapter', () => {
  const realFetch = globalThis.fetch;
  afterEach(() => {
    globalThis.fetch = realFetch;
  });
  function makeCtx(identifier: string): SourceContext {
    return { sourceId: 1, config: { identifier, display_name: 'Acme' }, emitProgress: () => {}, abortSignal: new AbortController().signal };
  }

  test('fetches the feed from feed.homerun.co only', async () => {
    const urls: string[] = [];
    globalThis.fetch = (async (url: string) => {
      urls.push(url);
      return new Response(ATOM, { status: 200 });
    }) as unknown as typeof fetch;
    const jobs: Job[] = [];
    for await (const j of new HomerunAdapter().fetch(makeCtx('jobs'))) jobs.push(j);
    expect(jobs).toHaveLength(2);
    expect(urls).toEqual(['https://feed.homerun.co/jobs']);
  });

  test('rejects slugs that escape the host', async () => {
    globalThis.fetch = (async () => new Response(ATOM, { status: 200 })) as unknown as typeof fetch;
    for (const slug of ['../admin', 'a/b', 'a..b', 'a@evil.com', '-x']) {
      await expect((async () => { for await (const _ of new HomerunAdapter().fetch(makeCtx(slug))) void _; })()).rejects.toThrow(/not a valid slug/);
    }
  });
});
