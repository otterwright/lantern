import type { Job, SourceAdapter, SourceContext } from '../core/job';
import { EMPLOYMENT_TYPES, type EmploymentType } from '../core/employment-type';
import { fetchJson } from '../core/fetch';
import { htmlToText, toMillis } from './aggregator-util';

const HOST = 'api.gem.com';

// Gem vanity slugs may start with '-' (e.g. "-joinforage"), which assertValidSlug rejects.
// No dots or slashes, so the value cannot leave the fixed path segment.
const GEM_SLUG_RX = /^[a-z0-9_-]{1,64}$/i;

export function assertGemSlug(slug: unknown): string {
  if (typeof slug !== 'string' || !GEM_SLUG_RX.test(slug)) {
    throw new Error(`Gem board slug "${String(slug)}" is not a valid slug — must be alphanumerics, dashes or underscores; 1-64 chars.`);
  }
  return slug;
}

function mapEmploymentType(raw: unknown): EmploymentType | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase().replace(/[^a-z]+/g, '_');
  if (v === 'intern') return 'internship';
  return (EMPLOYMENT_TYPES as readonly string[]).includes(v) ? (v as EmploymentType) : undefined;
}

/**
 * Parse Gem's public job-board API (`/job_board/v0/<slug>/job_posts/`): a JSON
 * array whose entries carry the HTML description in `content`. `location_type`
 * is the only remote signal; absent means unknown.
 */
export function parseGem(json: unknown, company: string): Job[] {
  if (!Array.isArray(json)) return [];
  const jobs: Job[] = [];
  for (const p of json) {
    const post = (p ?? {}) as Record<string, unknown>;
    const url = typeof post['absolute_url'] === 'string' ? post['absolute_url'] : '';
    const title = typeof post['title'] === 'string' ? post['title'] : '';
    if (!url || !title) continue;

    const loc = post['location'] as { name?: unknown } | undefined;
    const locationType = typeof post['location_type'] === 'string' ? post['location_type'] : undefined;
    const jd = htmlToText(typeof post['content'] === 'string' ? post['content'] : '');
    const posted = toMillis(post['first_published_at']);

    jobs.push({
      external_id: post['id'] != null ? String(post['id']) : undefined,
      url,
      title,
      company,
      location: typeof loc?.name === 'string' ? loc.name : '',
      remote: locationType ? locationType === 'remote' : undefined,
      jd_text: jd || undefined,
      posted_at: posted,
      employment_type: mapEmploymentType(post['employment_type']),
    });
  }
  return jobs;
}

export class GemAdapter implements SourceAdapter {
  type = 'gem' as const;

  async *fetch(ctx: SourceContext): AsyncIterable<Job> {
    const { identifier, display_name } = ctx.config as { identifier: string; display_name: string };
    assertGemSlug(identifier);
    ctx.emitProgress(`Fetching ${display_name} (Gem)…`);

    const json = await fetchJson(`https://${HOST}/job_board/v0/${identifier}/job_posts/`, {
      allowedHosts: [HOST],
      retries: 2,
      signal: ctx.abortSignal,
    });
    const jobs = parseGem(json, display_name);
    ctx.emitProgress(`${display_name}: ${jobs.length} jobs`, jobs.length);
    for (const job of jobs) yield job;
  }
}
