import { load as cheerioLoad } from 'cheerio';
import type { Job, SourceAdapter, SourceContext } from '../core/job';
import { assertValidSlug, fetchText } from '../core/fetch';
import { htmlToText } from './aggregator-util';

const HOST = 'feed.homerun.co';

const SYMBOL_CURRENCY: Record<string, string> = { '€': 'EUR', '£': 'GBP' };
// "€35000.00 to €40000.00 per year" / "€75000.00 per year"; "N/A" or a bare "$" yields no salary.
const SALARY_RX = /^([€£])\s?(\d+(?:\.\d+)?)(?:\s+to\s+[€£]\s?(\d+(?:\.\d+)?))?\s+per\s+year$/i;

function parseSalary(text: string): { min: number; max: number; currency: string } | null {
  const m = SALARY_RX.exec(text.trim());
  if (!m) return null;
  const min = Math.round(Number(m[2]));
  const max = Math.round(Number(m[3] ?? m[2]));
  return min > 0 && max >= min ? { min, max, currency: SYMBOL_CURRENCY[m[1]] } : null;
}

/**
 * Parse Homerun's Atom feed. The full HTML description is in `<description>`;
 * `<summary>`/`<content>` are a one-line blurb, so they are only a fallback.
 * `<updated>` is a last-edit time, not a posting date, so posted_at stays null.
 * The `<type>` name is mapped only when it is a single unambiguous commitment.
 */
export function parseHomerunAtom(xml: string, company: string): Job[] {
  if (typeof xml !== 'string' || !xml.trim()) return [];
  const $ = cheerioLoad(xml, { xmlMode: true });
  const jobs: Job[] = [];
  $('entry').each((_i, el) => {
    const e = $(el);
    const title = e.children('title').first().text().trim();
    const url = e.children('link').first().attr('href')?.trim() ?? '';
    if (!title || !url) return;

    const description = e.children('description').first().text();
    const jd = htmlToText(description || e.children('content').first().text());
    const typeName = e.children('type').first().children('name').first().text().trim().toLowerCase();
    const employment_type =
      typeName === 'full-time' ? 'full_time' : typeName === 'part-time' ? 'part_time' : undefined;
    const salary = parseSalary(e.children('salary_indication').first().text());

    jobs.push({
      external_id: e.children('id').first().text().trim() || undefined,
      url,
      title,
      company,
      location: e.children('location').first().children('name').first().text().trim(),
      jd_text: jd || undefined,
      posted_at: null,
      employment_type,
      ...(salary ? { salary_min_usd: salary.min, salary_max_usd: salary.max, salary_currency: salary.currency } : {}),
    });
  });
  return jobs;
}

export class HomerunAdapter implements SourceAdapter {
  type = 'homerun' as const;

  async *fetch(ctx: SourceContext): AsyncIterable<Job> {
    const { identifier, display_name } = ctx.config as { identifier: string; display_name: string };
    assertValidSlug(identifier, 'Homerun company slug');
    ctx.emitProgress(`Fetching ${display_name} (Homerun)…`);

    const xml = await fetchText(`https://${HOST}/${identifier}`, { allowedHosts: [HOST], retries: 2, signal: ctx.abortSignal });
    const jobs = parseHomerunAtom(xml, display_name);
    ctx.emitProgress(`${display_name}: ${jobs.length} jobs`, jobs.length);
    for (const job of jobs) yield job;
  }
}
