import { z } from 'zod';
import type { NLFilter } from '../llm/schemas';

const Terms = z
  .array(z.string().max(80))
  .max(20)
  .transform((arr) => [...new Set(arr.map((s) => s.trim().toLowerCase()).filter((s) => s.length > 0))]);

/** What the Keywords form sends: the user's own terms, no LLM in between. */
export const KeywordsShape = z.object({
  roles: Terms.refine((r) => r.length > 0, 'Add at least one role keyword'),
  exclude: Terms.default([]),
  locations: Terms.default([]),
  remote: z.enum(['any', 'include', 'only']).default('include'),
  salary_min: z.number().int().positive().nullable().default(null),
  salary_currency: z
    .string()
    .regex(/^[A-Za-z]{3}$/, 'Currency is a 3-letter code')
    .transform((s) => s.toUpperCase())
    .default('USD'),
  seniority: z.array(z.enum(['junior', 'mid', 'senior', 'staff', 'principal'])).default([]),
  exclude_companies: Terms.default([]),
});
export type Keywords = z.infer<typeof KeywordsShape>;

const REMOTE_TERMS = ['remote', 'worldwide', 'anywhere'];

/**
 * Builds the same criteria nl-filter would, from the form. Locations count as the user's own
 * base (always_allow), the way nl-filter reads "remote or in India".
 */
export function keywordsToCriteria(k: Keywords): NLFilter {
  const remoteAllowed = k.remote !== 'any' && k.locations.length > 0 ? REMOTE_TERMS : [];
  return {
    title: { positive: k.roles, negative: k.exclude },
    location: {
      remote_required: k.remote === 'only',
      allowed: [...k.locations, ...remoteAllowed],
      block: [],
      always_allow: k.locations,
    },
    seniority: { allowed: k.seniority },
    experience_years: null,
    salary_min_usd: k.salary_min,
    salary_currency: k.salary_currency,
    exclude_companies: k.exclude_companies,
    employment_types: [],
    visa_sponsorship_required: false,
    skills: { must: [], nice: [] },
    industries: { include: [], exclude: [] },
    company_stage: [],
  };
}

/** One readable line for the run history and the recent-search list. */
export function keywordsSummary(k: Keywords): string {
  const parts = [k.roles.join(', ')];
  if (k.exclude.length) parts.push(`not ${k.exclude.join(', ')}`);
  if (k.remote === 'only') parts.push('remote only');
  if (k.locations.length) parts.push(`in ${k.locations.join(', ')}${k.remote === 'include' ? ' or remote' : ''}`);
  if (k.salary_min) parts.push(`${k.salary_currency} ${k.salary_min.toLocaleString('en-US')}+`);
  if (k.seniority.length) parts.push(k.seniority.join('/'));
  if (k.exclude_companies.length) parts.push(`skip ${k.exclude_companies.join(', ')}`);
  return `Keywords: ${parts.join(' · ')}`.slice(0, 500);
}
