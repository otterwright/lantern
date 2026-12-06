import type { Job, SourceAdapter, SourceContext } from '../core/job';
import { EMPLOYMENT_TYPES, type EmploymentType } from '../core/employment-type';
import { assertValidSlug, fetchJson } from '../core/fetch';
import { annualizePay } from '../core/salary';
import { htmlToText } from './aggregator-util';

function mapEmploymentType(raw: unknown): EmploymentType | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase().replace(/[^a-z]+/g, '_');
  if (v === 'intern') return 'internship';
  return (EMPLOYMENT_TYPES as readonly string[]).includes(v) ? (v as EmploymentType) : undefined;
}

function num(v: unknown): number | null {
  const n = typeof v === 'string' ? Number(v) : v;
  return typeof n === 'number' && Number.isFinite(n) ? n : null;
}

/**
 * Parse Pinpoint's `/postings.json` (`{data:[…]}`). The description is split over
 * several HTML fields; salary is used only when the posting marks it visible.
 */
export function parsePinpoint(json: unknown, company: string): Job[] {
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const jobs: Job[] = [];
  for (const p of data) {
    const post = (p ?? {}) as Record<string, unknown>;
    const url = typeof post['url'] === 'string' ? post['url'] : '';
    const title = typeof post['title'] === 'string' ? post['title'] : '';
    if (!url || !title) continue;

    const loc = post['location'] as Record<string, unknown> | null | undefined;
    const location = loc
      ? [...new Set([loc['city'], loc['province'], loc['name']].filter((x): x is string => typeof x === 'string' && !!x))].join(', ')
      : '';
    const workplace = typeof post['workplace_type'] === 'string' ? post['workplace_type'] : undefined;

    const jd = htmlToText(
      ['description', 'key_responsibilities', 'skills_knowledge_expertise', 'benefits']
        .map(k => post[k])
        .filter((v): v is string => typeof v === 'string' && !!v)
        .join('\n\n'),
    );

    let salary: { min: number | null; max: number | null } | null = null;
    const currency = typeof post['compensation_currency'] === 'string' ? post['compensation_currency'].toUpperCase() : null;
    if (post['compensation_visible'] === true) {
      salary = annualizePay(num(post['compensation_minimum']), num(post['compensation_maximum']), post['compensation_frequency'], currency);
    }

    jobs.push({
      external_id: post['id'] != null ? String(post['id']) : undefined,
      url,
      title,
      company,
      location,
      remote: workplace ? workplace === 'remote' : undefined,
      jd_text: jd || undefined,
      employment_type: mapEmploymentType(post['employment_type']),
      ...(salary ? { salary_min_usd: salary.min, salary_max_usd: salary.max, salary_currency: currency } : {}),
    });
  }
  return jobs;
}

export class PinpointAdapter implements SourceAdapter {
  type = 'pinpoint' as const;

  async *fetch(ctx: SourceContext): AsyncIterable<Job> {
    const { identifier, display_name } = ctx.config as { identifier: string; display_name: string };
    assertValidSlug(identifier, 'Pinpoint tenant slug');
    const host = `${identifier}.pinpointhq.com`;
    ctx.emitProgress(`Fetching ${display_name} (Pinpoint)…`);

    const json = await fetchJson(`https://${host}/postings.json`, { allowedHosts: [host], retries: 2, signal: ctx.abortSignal });
    const jobs = parsePinpoint(json, display_name);
    ctx.emitProgress(`${display_name}: ${jobs.length} jobs`, jobs.length);
    for (const job of jobs) yield job;
  }
}
