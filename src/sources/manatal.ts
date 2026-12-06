import type { Job, SourceAdapter, SourceContext } from '../core/job';
import { EMPLOYMENT_TYPES, type EmploymentType } from '../core/employment-type';
import { assertValidSlug, fetchJson } from '../core/fetch';
import { htmlToText } from './aggregator-util';

const HOST = 'core.api.manatal.com';
const MAX_PAGES = 30; // LIMIT: 10 jobs a page, so 300 jobs per board; raise if a board exceeds that.

function mapEmploymentType(raw: unknown): EmploymentType | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase().replace(/[^a-z]+/g, '_');
  if (v === 'intern') return 'internship';
  return (EMPLOYMENT_TYPES as readonly string[]).includes(v) ? (v as EmploymentType) : undefined;
}

/**
 * Parse one page of Manatal's career-page API (`{count,next,results:[…]}`). The
 * public posting lives on careers-page.com, built from the slug and the job hash.
 */
export function parseManatal(json: unknown, company: string, slug: string): Job[] {
  const results = (json as { results?: unknown })?.results;
  if (!Array.isArray(results)) return [];
  const jobs: Job[] = [];
  for (const r of results) {
    const job = (r ?? {}) as Record<string, unknown>;
    const hash = typeof job['hash'] === 'string' ? job['hash'] : '';
    const title = typeof job['position_name'] === 'string' ? job['position_name'] : '';
    if (!hash || !title) continue;

    const jd = htmlToText(typeof job['description'] === 'string' ? job['description'] : '');
    jobs.push({
      external_id: job['id'] != null ? String(job['id']) : hash,
      url: `https://www.careers-page.com/${encodeURIComponent(slug)}/job/${encodeURIComponent(hash)}`,
      title,
      company,
      location: typeof job['location_display'] === 'string' ? job['location_display'] : '',
      remote: typeof job['is_remote'] === 'boolean' ? job['is_remote'] : undefined,
      jd_text: jd || undefined,
      employment_type: mapEmploymentType(job['contract_details']),
    });
  }
  return jobs;
}

/** The `next` page URL, only when it is https on the Manatal API host; otherwise null. */
export function parseManatalNext(json: unknown): string | null {
  const next = (json as { next?: unknown })?.next;
  if (typeof next !== 'string' || !next) return null;
  try {
    const u = new URL(next);
    return u.protocol === 'https:' && u.hostname === HOST ? u.href : null;
  } catch {
    return null;
  }
}

export class ManatalAdapter implements SourceAdapter {
  type = 'manatal' as const;

  async *fetch(ctx: SourceContext): AsyncIterable<Job> {
    const { identifier, display_name } = ctx.config as { identifier: string; display_name: string };
    assertValidSlug(identifier, 'Manatal career page slug');
    ctx.emitProgress(`Fetching ${display_name} (Manatal)…`);

    let url: string | null = `https://${HOST}/open/v3/career-page/${identifier}/jobs/`;
    let total = 0;
    for (let page = 0; url && page < MAX_PAGES; page++) {
      const json: unknown = await fetchJson(url, { allowedHosts: [HOST], retries: 2, signal: ctx.abortSignal });
      const jobs = parseManatal(json, display_name, identifier);
      total += jobs.length;
      for (const job of jobs) yield job;
      url = parseManatalNext(json);
    }
    ctx.emitProgress(`${display_name}: ${total} jobs`, total);
  }
}
