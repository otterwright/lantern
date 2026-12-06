import { expect, test } from 'vitest';
import { NLFilterShape } from '../llm/schemas';
import { KeywordsShape, keywordsSummary, keywordsToCriteria } from './keywords';

test('form keywords become criteria that pass the nl-filter schema', () => {
  const k = KeywordsShape.parse({
    roles: ['Backend Engineer', 'backend engineer'],
    exclude: ['Intern'],
    remote: 'only',
    salary_min: 120000,
    salary_currency: 'eur',
    seniority: ['senior'],
    exclude_companies: ['Acme'],
  });
  const c = keywordsToCriteria(k);
  expect(NLFilterShape.safeParse(c).success).toBe(true);
  expect(c.title).toEqual({ positive: ['backend engineer'], negative: ['intern'] });
  expect(c.location).toEqual({ remote_required: true, allowed: [], block: [], always_allow: [] });
  expect(c.salary_currency).toBe('EUR');
  expect(keywordsSummary(k)).toBe('Keywords: backend engineer · not intern · remote only · EUR 120,000+ · senior · skip acme');
});

test('remote "any" with a location adds no remote terms', () => {
  const c = keywordsToCriteria(KeywordsShape.parse({ roles: ['designer'], locations: ['Berlin'], remote: 'any' }));
  expect(c.location.allowed).toEqual(['berlin']);
  expect(c.location.remote_required).toBe(false);
});
