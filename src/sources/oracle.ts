import type { Job, SourceAdapter, SourceContext } from '../core/job';
import { fetchJson } from '../core/fetch';
import { htmlToText } from './aggregator-util';
import { GATED_USER_AGENT } from './gated-util';

// Oracle Recruiting Cloud's keyless candidate-experience REST API. `identifier`
// is the tenant host prefix (`eeho.fa.us2`); the site number (`CX_1`) comes from
// config_json. Per-company board — ignores the keyword.
const HOST_PREFIX_RX = /^[a-z0-9][a-z0-9-]{0,30}\.fa\.[a-z0-9]{2,8}(?:\.[a-z0-9]{2,8})?$/;
const SITE_RX = /^[A-Za-z0-9_-]{1,80}$/;
const REQ_ID_RX = /^[A-Za-z0-9_-]{1,40}$/;
const PAGE_SIZE = 25;
const MAX_PAGES = 40; // ≤1000 postings per tenant — safety cap
const REST = '/hcmRestApi/resources/latest';
const REQUEST_HEADERS = { 'User-Agent': GATED_USER_AGENT, Accept: 'application/json' };

interface OracleConfig {
  identifier: string;
  display_name: string;
  site: string;
}

export function resolveOracleHost(identifier: string): string {
  const prefix = (identifier ?? '').toLowerCase();
  if (!HOST_PREFIX_RX.test(prefix)) {
    throw new Error(`Oracle tenant "${identifier}" must look like "abcd.fa.us2"`);
  }
  return `${prefix}.oraclecloud.com`;
}

export function assertOracleSite(site: unknown): string {
  if (typeof site !== 'string' || !SITE_RX.test(site)) {
    throw new Error(`Oracle site "${String(site)}" must be alphanumerics, dashes, or underscores`);
  }
  return site;
}

export function oracleJobUrl(host: string, site: string, id: string): string {
  return `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${id}`;
}

function parsePostedDate(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const ms = Date.parse(value);
  return Number.isNaN(ms) ? null : ms;
}

/** Jobs from one `findReqs` page (`items[0].requisitionList`). The listing has only a short
 *  teaser and no structured salary, so jd_text is omitted and filled by enrich(). */
export function parseOracle(json: unknown, host: string, site: string, company: string): Job[] {
  const requisitions = parseOracleRequisitions(json);
  const jobs: Job[] = [];
  for (const it of requisitions) {
    const j = it as Record<string, unknown>;
    const id = typeof j['Id'] === 'string' ? j['Id'] : typeof j['Id'] === 'number' ? String(j['Id']) : '';
    const title = typeof j['Title'] === 'string' ? j['Title'].trim() : '';
    if (!REQ_ID_RX.test(id) || !title) continue;
    const location = typeof j['PrimaryLocation'] === 'string' ? j['PrimaryLocation'].trim() : '';
    const workplace = typeof j['WorkplaceType'] === 'string' ? j['WorkplaceType'] : '';
    jobs.push({
      external_id: id,
      title,
      url: oracleJobUrl(host, site, id),
      company,
      location,
      remote: /remote/i.test(`${title} ${location} ${workplace}`) ? true : undefined,
      posted_at: parsePostedDate(j['PostedDate']),
    });
  }
  return jobs;
}

function parseOracleRequisitions(json: unknown): unknown[] {
  const first = (json as { items?: unknown[] } | null)?.items?.[0] as { requisitionList?: unknown } | undefined;
  return Array.isArray(first?.requisitionList) ? first.requisitionList : [];
}

export function parseOracleTotal(json: unknown): number | null {
  const first = (json as { items?: unknown[] } | null)?.items?.[0] as { TotalJobsCount?: unknown } | undefined;
  return typeof first?.TotalJobsCount === 'number' ? first.TotalJobsCount : null;
}

/** Description from a `recruitingCEJobRequisitionDetails` payload. An unknown id returns 200 with
 *  `items: []`, so an empty result is null rather than an error. */
export function parseOracleDetail(json: unknown): Partial<Job> | null {
  const item = (json as { items?: unknown[] } | null)?.items?.[0] as Record<string, unknown> | undefined;
  if (!item) return null;
  const parts = ['ExternalDescriptionStr', 'ExternalResponsibilitiesStr', 'ExternalQualificationsStr']
    .map(k => (typeof item[k] === 'string' ? htmlToText(item[k] as string) : ''))
    .filter(Boolean);
  const jd = parts.join('\n\n');
  return jd ? { jd_text: jd } : null;
}

export class OracleAdapter implements SourceAdapter {
  type = 'oracle' as const;

  async *fetch(ctx: SourceContext): AsyncIterable<Job> {
    const cfg = ctx.config as unknown as OracleConfig;
    const host = resolveOracleHost(cfg.identifier);
    const site = assertOracleSite(cfg.site);
    ctx.emitProgress(`Fetching ${cfg.display_name} (Oracle)…`);

    let total = 0;
    let reportedTotal: number | null = null;
    for (let page = 0; page < MAX_PAGES && !ctx.abortSignal.aborted; page++) {
      const offset = page * PAGE_SIZE;
      const url =
        `https://${host}${REST}/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList` +
        `&finder=findReqs;siteNumber=${site},limit=${PAGE_SIZE},offset=${offset}`;
      const json = await fetchJson(url, {
        allowedHosts: [host],
        headers: REQUEST_HEADERS,
        retries: 1,
        signal: ctx.abortSignal,
      });
      if (page === 0) reportedTotal = parseOracleTotal(json);
      const rawLength = parseOracleRequisitions(json).length;
      const jobs = parseOracle(json, host, site, cfg.display_name);
      for (const job of jobs) yield job;
      total += jobs.length;
      if (rawLength < PAGE_SIZE || (reportedTotal !== null && offset + PAGE_SIZE >= reportedTotal)) break;
    }

    ctx.emitProgress(`${cfg.display_name}: ${total} jobs`, total);
  }

  /** Fetches the JD for one job kept past L1; any failure leaves the job without a JD. */
  async enrich(job: Job, ctx: SourceContext): Promise<Partial<Job> | null> {
    const cfg = ctx.config as unknown as OracleConfig;
    try {
      const host = resolveOracleHost(cfg.identifier);
      const site = assertOracleSite(cfg.site);
      const id = job.external_id ?? '';
      if (!REQ_ID_RX.test(id)) return null;
      const url =
        `https://${host}${REST}/recruitingCEJobRequisitionDetails?onlyData=true` +
        `&finder=ById;Id=%22${id}%22,siteNumber=${site}`;
      return parseOracleDetail(
        await fetchJson(url, { allowedHosts: [host], headers: REQUEST_HEADERS, retries: 1, signal: ctx.abortSignal }),
      );
    } catch (err) {
      ctx.emitProgress(`Oracle: JD enrich failed for ${job.external_id ?? job.url} (${err instanceof Error ? err.message : String(err)})`);
      return null;
    }
  }
}
