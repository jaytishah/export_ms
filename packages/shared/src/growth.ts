/** Growth engine helpers (Stage 6): contact hygiene, lead scoring, templates and send-time planning. */

const EMAIL_IN_TEXT = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,24}/g;
/** Practical address check (not full RFC 5322): one @, sane local part, dotted domain with a 2–24 letter TLD. */
const EMAIL = /^[A-Za-z0-9](?:[A-Za-z0-9._%+-]{0,62}[A-Za-z0-9_%+-])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;

/** Mailboxes that reach a role, not a person: fine for enquiries, poor for personal outreach. */
const ROLE = new Set(['info', 'sales', 'admin', 'contact', 'enquiry', 'enquiries', 'inquiry', 'support', 'office', 'export', 'exports', 'purchase', 'import', 'marketing', 'hello', 'mail']);
const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'yopmail.com', 'trashmail.com']);
const FREE = new Set(['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'live.com', 'aol.com', 'icloud.com', 'rediffmail.com', 'yandex.com', 'mail.ru', 'qq.com', '163.com']);

export type EmailVerdict = 'ok' | 'role' | 'free' | 'disposable' | 'invalid';

/** Classifies one address by syntax and domain (7.3.4). Mailbox existence needs an SMTP check, out of scope here. */
export function checkEmail(raw: string): { email: string; verdict: EmailVerdict } {
  const email = raw.trim().replace(/^mailto:/i, '').toLowerCase();
  if (!EMAIL.test(email) || email.includes('..')) return { email, verdict: 'invalid' };
  const [local, domain] = email.split('@') as [string, string];
  if (DISPOSABLE.has(domain)) return { email, verdict: 'disposable' };
  if (ROLE.has(local.split('+')[0]!)) return { email, verdict: 'role' };
  if (FREE.has(domain)) return { email, verdict: 'free' };
  return { email, verdict: 'ok' };
}

/**
 * Pulls candidate addresses out of pasted text (signatures, trade-fair lists, web pages) (7.3.5), lower-cased and
 * de-duplicated in first-seen order, with trailing punctuation removed. Common "name [at] domain [dot] com"
 * obfuscation is undone first.
 */
export function extractEmails(text: string): string[] {
  const plain = text
    .replace(/\s*[[(]\s*at\s*[\])]\s*/gi, '@')
    .replace(/\s*[[(]\s*dot\s*[\])]\s*/gi, '.');
  const seen = new Set<string>();
  for (const m of plain.match(EMAIL_IN_TEXT) ?? []) seen.add(m.replace(/\.+$/, '').toLowerCase());
  return [...seen];
}

/**
 * Prepares a campaign audience (7.3.3, 7.3.6): checks each address, drops invalid and disposable ones,
 * removes duplicates (Gmail dots and +tags count as the same mailbox) and anyone on the suppression list.
 */
export function cleanAudience(emails: string[], suppressed: string[] = []) {
  const canonical = (e: string) => {
    const [local, domain] = e.split('@') as [string, string];
    const base = local.split('+')[0]!;
    return `${domain === 'gmail.com' || domain === 'googlemail.com' ? base.replace(/\./g, '') : base}@${domain === 'googlemail.com' ? 'gmail.com' : domain}`;
  };
  const blocked = new Set(suppressed.map((e) => canonical(e.trim().toLowerCase())));
  const seen = new Set<string>();
  const keep: { email: string; verdict: EmailVerdict }[] = [];
  const dropped: { email: string; reason: 'invalid' | 'disposable' | 'duplicate' | 'suppressed' }[] = [];
  for (const raw of emails) {
    const c = checkEmail(raw);
    if (c.verdict === 'invalid' || c.verdict === 'disposable') { dropped.push({ email: c.email, reason: c.verdict }); continue; }
    const key = canonical(c.email);
    if (blocked.has(key)) { dropped.push({ email: c.email, reason: 'suppressed' }); continue; }
    if (seen.has(key)) { dropped.push({ email: c.email, reason: 'duplicate' }); continue; }
    seen.add(key);
    keep.push(c);
  }
  return { keep, dropped };
}

export interface LeadSignals {
  /** Buyer's market is one we already ship to. */
  activeMarket: boolean;
  /** Enquiry names products (or HS codes) we make. */
  productMatch: 'exact' | 'related' | 'none';
  buyerType: 'importer' | 'distributor' | 'retailer' | 'project' | 'trader' | 'unknown';
  /** Stated annual volume in our base unit, if any. */
  volume?: number; minOrder?: number;
  emailVerdict: EmailVerdict;
  hasWebsite: boolean; hasPhone: boolean;
  /** Days since the last reply from the buyer, if they ever replied. */
  lastReplyDays?: number;
  quoteRequested: boolean; sampleRequested: boolean;
}

/**
 * Fit (does this buyer suit us?) and intent (are they buying now?) scores, 0–100 each (1.1.6), with the reasons,
 * and a grade combining the two. Weights are deliberately simple and readable so sales can argue with them.
 */
export function scoreLead(s: LeadSignals) {
  const fit: [number, string][] = [];
  if (s.productMatch === 'exact') fit.push([35, 'Asks for products we make']); else if (s.productMatch === 'related') fit.push([15, 'Asks for related products']);
  if (s.activeMarket) fit.push([15, 'Market we already ship to']);
  const typePts = { importer: 20, distributor: 20, project: 15, retailer: 10, trader: 5, unknown: 0 }[s.buyerType];
  if (typePts) fit.push([typePts, `Buyer type: ${s.buyerType}`]);
  if (s.volume !== undefined && s.minOrder !== undefined && s.volume >= s.minOrder) fit.push([15, 'Volume meets our minimum order']);
  if (s.hasWebsite) fit.push([10, 'Has a company website']);
  if (s.emailVerdict === 'ok') fit.push([5, 'Company email address']);

  const intent: [number, string][] = [];
  if (s.quoteRequested) intent.push([40, 'Asked for a quote']);
  if (s.sampleRequested) intent.push([25, 'Asked for samples']);
  if (s.lastReplyDays !== undefined) intent.push(s.lastReplyDays <= 7 ? [25, 'Replied this week'] : s.lastReplyDays <= 30 ? [10, 'Replied this month'] : [0, '']);
  if (s.hasPhone) intent.push([10, 'Gave a phone number']);
  const penalties: string[] = [];
  let fitPenalty = 0;
  if (s.emailVerdict === 'invalid' || s.emailVerdict === 'disposable') { fitPenalty = 30; penalties.push(`Email is ${s.emailVerdict}`); }

  const sum = (xs: [number, string][]) => Math.min(100, xs.reduce((a, [p]) => a + p, 0));
  const fitScore = Math.max(0, sum(fit) - fitPenalty);
  const intentScore = sum(intent);
  const grade = fitScore >= 60 && intentScore >= 50 ? 'A' : fitScore >= 60 || intentScore >= 50 ? 'B' : fitScore >= 30 ? 'C' : 'D';
  return {
    fit: fitScore, intent: intentScore, grade: grade as 'A' | 'B' | 'C' | 'D',
    reasons: [...fit, ...intent].filter(([p, r]) => p > 0 && r).map(([, r]) => r), penalties,
  };
}

/**
 * Renders `{{field}}` and `{{field|fallback}}` merge tags (7.4.1). Missing fields without a fallback are listed,
 * so a campaign cannot go out with a blank "Dear ," line. Values are HTML-escaped when `html` is set.
 */
export function renderTemplate(template: string, data: Record<string, string | undefined>, html = false) {
  const missing = new Set<string>();
  const esc = (v: string) => (html ? v.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!) : v);
  const text = template.replace(/\{\{\s*([a-zA-Z_][\w.]*)\s*(?:\|\s*([^}]*?)\s*)?\}\}/g, (_, key: string, fallback?: string) => {
    const v = data[key]?.trim();
    if (v) return esc(v);
    if (fallback !== undefined) return esc(fallback);
    missing.add(key);
    return '';
  });
  return { text, missing: [...missing] };
}

/** Offset in minutes of `timeZone` from UTC at `at`, using the platform's time-zone database. */
function offsetMinutes(at: Date, timeZone: string): number {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  const asUtc = Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!, +parts.hour!, +parts.minute!, +parts.second!);
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/**
 * Next moment at or after `from` that falls inside the recipient's working window in their own time zone
 * (1.4.4): Monday–Friday by default (Sunday–Thursday for much of the Gulf is a parameter), between `startHour`
 * and `endHour` local time. Returns a UTC instant.
 */
export function nextSendTime(from: Date, timeZone: string, opts: { startHour?: number; endHour?: number; workDays?: number[] } = {}): Date {
  const { startHour = 10, endHour = 17, workDays = [1, 2, 3, 4, 5] } = opts;
  let t = new Date(from.getTime());
  for (let i = 0; i < 14 * 24; i++) {
    const local = new Date(t.getTime() + offsetMinutes(t, timeZone) * 60_000);
    const day = local.getUTCDay(), hour = local.getUTCHours();
    if (workDays.includes(day) && hour >= startHour && hour < endHour) return t;
    // Jump to the next local start-of-window (or next hour boundary while counting forward).
    const minutes = local.getUTCMinutes(), seconds = local.getUTCSeconds();
    const step = workDays.includes(day) && hour < startHour ? (startHour - hour) * 60 - minutes : 60 - minutes;
    t = new Date(t.getTime() + step * 60_000 - seconds * 1000 - local.getUTCMilliseconds());
  }
  return t;
}
