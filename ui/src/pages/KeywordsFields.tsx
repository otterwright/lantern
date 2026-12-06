import type { ReactNode } from 'react';
import type { SearchKeywords } from '@/lib/api';
import { Input, Segmented } from '@/components/ui';

/** The Keywords form's text, kept as typed; `toKeywords` turns it into the request. */
export interface KeywordsDraft {
  exclude: string;
  locations: string;
  remote: SearchKeywords['remote'];
  salary: string;
  currency: string;
  seniority: SearchKeywords['seniority'];
  companies: string;
}

export const EMPTY_DRAFT: KeywordsDraft = {
  exclude: '', locations: '', remote: 'include', salary: '', currency: 'USD', seniority: [], companies: '',
};

const LEVELS: SearchKeywords['seniority'] = ['junior', 'mid', 'senior', 'staff', 'principal'];

export const splitTerms = (s: string) => s.split(',').map(t => t.trim()).filter(Boolean);

export function toKeywords(roles: string, d: KeywordsDraft): SearchKeywords {
  const salary = Number(d.salary.replace(/[^\d]/g, ''));
  return {
    roles: splitTerms(roles),
    exclude: splitTerms(d.exclude),
    locations: splitTerms(d.locations),
    remote: d.remote,
    salary_min: salary > 0 ? salary : null,
    salary_currency: /^[A-Za-z]{3}$/.test(d.currency.trim()) ? d.currency.trim().toUpperCase() : 'USD',
    seniority: d.seniority,
    exclude_companies: splitTerms(d.companies),
  };
}

function Field({ label, children, wide }: { label: string; children: ReactNode; wide?: boolean }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6, gridColumn: wide ? '1 / -1' : undefined, minWidth: 0 }}>
      <span style={{ fontSize: '12px', color: 'var(--text-muted)', fontFamily: 'var(--font-ui)' }}>{label}</span>
      {children}
    </label>
  );
}

/** The refinements under the role box. Comma-separated lists; every field but roles is optional. */
export function KeywordsFields({ draft, onChange, disabled }: {
  draft: KeywordsDraft; onChange: (d: KeywordsDraft) => void; disabled?: boolean;
}) {
  const set = <K extends keyof KeywordsDraft>(key: K, value: KeywordsDraft[K]) => onChange({ ...draft, [key]: value });
  const toggleLevel = (level: SearchKeywords['seniority'][number]) =>
    set('seniority', draft.seniority.includes(level) ? draft.seniority.filter(l => l !== level) : [...draft.seniority, level]);

  return (
    <fieldset disabled={disabled} style={{
      border: 0, padding: 0, margin: 'var(--space-lg) 0 0', display: 'grid',
      gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 'var(--space-md) var(--space-lg)',
      animation: 'rise 400ms cubic-bezier(0.22,1,0.36,1) both',
    }}>
      <Field label="Locations">
        <Input value={draft.locations} onChange={e => set('locations', e.target.value)} placeholder="india, berlin" />
      </Field>
      <Field label="Remote">
        <Segmented
          label="Remote"
          value={draft.remote}
          onChange={v => set('remote', v)}
          items={[
            { value: 'include', label: 'Remote too' },
            { value: 'only', label: 'Remote only' },
            { value: 'any', label: 'On site' },
          ]}
        />
      </Field>
      <Field label="Leave out titles with">
        <Input value={draft.exclude} onChange={e => set('exclude', e.target.value)} placeholder="intern, sales" />
      </Field>
      <Field label="Skip companies">
        <Input value={draft.companies} onChange={e => set('companies', e.target.value)} placeholder="acme" />
      </Field>
      <Field label="Minimum salary">
        <div style={{ display: 'flex', gap: 'var(--space-sm)' }}>
          <Input className="tnum" inputMode="numeric" value={draft.salary} onChange={e => set('salary', e.target.value)} placeholder="120,000" style={{ flex: 1, minWidth: 0 }} />
          <Input aria-label="Currency" value={draft.currency} maxLength={3} onChange={e => set('currency', e.target.value.toUpperCase())} style={{ width: 70, textAlign: 'center' }} />
        </div>
      </Field>
      <Field label="Seniority (none picked = any)">
        <div role="group" aria-label="Seniority" style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {LEVELS.map(level => {
            const on = draft.seniority.includes(level);
            return (
              <button
                key={level} type="button" aria-pressed={on} onClick={() => toggleLevel(level)}
                className={`btn btn-sm ${on ? 'btn-default' : 'btn-outline'}`}
                style={{ textTransform: 'capitalize' }}
              >
                {level}
              </button>
            );
          })}
        </div>
      </Field>
    </fieldset>
  );
}
