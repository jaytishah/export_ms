import { describe, expect, it } from 'vitest';
import { checkEmail, cleanAudience, extractEmails, nextSendTime, renderTemplate, scoreLead } from './growth';

describe('contact hygiene', () => {
  it('classifies addresses', () => {
    expect(checkEmail(' Mailto:Ahmed@GulfTiles.ae ')).toEqual({ email: 'ahmed@gulftiles.ae', verdict: 'ok' });
    expect(checkEmail('sales@gulftiles.ae').verdict).toBe('role');
    expect(checkEmail('buyer@gmail.com').verdict).toBe('free');
    expect(checkEmail('x@mailinator.com').verdict).toBe('disposable');
    for (const bad of ['no-at-sign', 'a@b', 'a..b@c.com', '@c.com', 'a@-c.com']) expect(checkEmail(bad).verdict).toBe('invalid');
  });

  it('extracts addresses from messy text, undoing [at]/[dot]', () => {
    const text = 'Contact Ravi: ravi.k@tiles.co.in, or SALES@Tiles.co.in. Also omar [at] gulfbuild [dot] ae; ravi.k@tiles.co.in again.';
    expect(extractEmails(text)).toEqual(['ravi.k@tiles.co.in', 'sales@tiles.co.in', 'omar@gulfbuild.ae']);
  });

  it('deduplicates Gmail variants and honours suppressions', () => {
    const r = cleanAudience(['john.doe@gmail.com', 'JohnDoe+fair@gmail.com', 'bad@', 'stop@buyer.com', 'temp@yopmail.com', 'ok@buyer.com'], ['Stop@buyer.com']);
    expect(r.keep.map((k) => k.email)).toEqual(['john.doe@gmail.com', 'ok@buyer.com']);
    expect(r.dropped.map((d) => d.reason)).toEqual(['duplicate', 'invalid', 'suppressed', 'disposable']);
  });
});

describe('lead scoring', () => {
  it('grades a hot importer A and a cold, unverifiable contact D', () => {
    const hot = scoreLead({ activeMarket: true, productMatch: 'exact', buyerType: 'importer', volume: 5000, minOrder: 1000, emailVerdict: 'ok', hasWebsite: true, hasPhone: true, lastReplyDays: 2, quoteRequested: true, sampleRequested: false });
    expect(hot).toMatchObject({ fit: 100, grade: 'A' });
    expect(hot.intent).toBe(75);
    expect(hot.reasons).toContain('Asked for a quote');
    const cold = scoreLead({ activeMarket: false, productMatch: 'none', buyerType: 'unknown', emailVerdict: 'disposable', hasWebsite: false, hasPhone: false, quoteRequested: false, sampleRequested: false });
    expect(cold).toMatchObject({ fit: 0, intent: 0, grade: 'D', penalties: ['Email is disposable'] });
  });
});

describe('templates', () => {
  it('fills merge tags, uses fallbacks and reports what is missing', () => {
    expect(renderTemplate('Dear {{first_name|Sir or Madam}}, re {{product}} for {{company}}.', { product: 'GVT tiles', company: '' }))
      .toEqual({ text: 'Dear Sir or Madam, re GVT tiles for .', missing: ['company'] });
    expect(renderTemplate('<p>{{name}}</p>', { name: '<b>Ali & Co</b>' }, true).text).toBe('<p>&lt;b&gt;Ali &amp; Co&lt;/b&gt;</p>');
  });
});

describe('send-time planning', () => {
  it('waits for working hours in the recipient time zone', () => {
    // Monday 1 Dec 2026, 03:00 UTC = 07:00 in Dubai (UTC+4): wait until 10:00 Dubai = 06:00 UTC
    expect(nextSendTime(new Date('2026-11-30T03:00:00Z'), 'Asia/Dubai').toISOString()).toBe('2026-11-30T06:00:00.000Z');
    // Friday 18:00 in New York (EST, UTC−5) → Monday 10:00 New York = 15:00 UTC
    expect(nextSendTime(new Date('2026-12-04T23:00:00Z'), 'America/New_York').toISOString()).toBe('2026-12-07T15:00:00.000Z');
    // Already inside the window: send now
    const inside = new Date('2026-12-02T08:30:00Z'); // 12:30 Dubai, Wednesday
    expect(nextSendTime(inside, 'Asia/Dubai').getTime()).toBe(inside.getTime());
    // Gulf week Sunday–Thursday: Friday 1 pm Riyadh → Sunday 10:00 Riyadh (UTC+3) = 07:00 UTC
    expect(nextSendTime(new Date('2026-12-04T10:00:00Z'), 'Asia/Riyadh', { workDays: [0, 1, 2, 3, 4] }).toISOString()).toBe('2026-12-06T07:00:00.000Z');
  });
});
