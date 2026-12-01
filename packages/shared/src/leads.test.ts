import { describe, expect, it } from 'vitest';
import { LeadRuleSchema, nextAssignee, ruleMatches, scoreIncoming } from './leads';

const lead = { source: 'indiamart' as const, grade: 'A', country: 'ae', message: 'Importer, need CIF price', productInterest: 'GVT tiles', company: 'Gulf Build' };

describe('lead automation rules', () => {
  it('matches when every set condition holds; empty conditions match all', () => {
    expect(ruleMatches({ sources: [], grades: [], countries: [] }, lead)).toBe(true);
    expect(ruleMatches({ sources: ['indiamart'], grades: ['A', 'B'], countries: ['AE'], keyword: 'gvt' }, lead)).toBe(true);
    expect(ruleMatches({ sources: ['website'], grades: [], countries: [] }, lead)).toBe(false);
    expect(ruleMatches({ sources: [], grades: ['C'], countries: [] }, lead)).toBe(false);
    expect(ruleMatches({ sources: [], grades: [], countries: ['US'] }, lead)).toBe(false);
    expect(ruleMatches({ sources: [], grades: [], countries: [], keyword: 'marble' }, lead)).toBe(false);
  });

  it('shares leads in turn and requires an action', () => {
    expect([0, 1, 2, 3].map((n) => nextAssignee(['a', 'b', 'c'], n))).toEqual(['a', 'b', 'c', 'a']);
    expect(nextAssignee([], 5)).toBeNull();
    expect(LeadRuleSchema.safeParse({ name: 'Nothing', actions: {} }).success).toBe(false);
    expect(LeadRuleSchema.parse({ name: 'Tag GCC', conditions: { countries: ['ae', 'sa'] }, actions: { addTags: ['gcc'] } }).conditions.countries).toEqual(['AE', 'SA']);
  });

  it('scores a price-asking importer as high intent', () => {
    const s = scoreIncoming({ source: 'indiamart', email: 'omar@gulfbuild.example', phone: '+971', company: 'Gulf Build', message: 'Importer. Send CIF price and samples', productInterest: 'GVT' });
    expect(s.intent).toBeGreaterThanOrEqual(65);
  });
});
