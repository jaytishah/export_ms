'use client';

import { useState } from 'react';
import { cleanAudience, extractEmails, nextSendTime, renderTemplate, scoreLead, type EmailVerdict, type LeadSignals } from '@jahaaz/shared';
import { Badge, Card, DocField, Field, Input, PageHeader, Select } from '@/components/ui';

const VERDICT: Record<EmailVerdict, { label: string; tone: 'ok' | 'accent' | 'neutral' | 'warn' }> = {
  ok: { label: 'Company', tone: 'ok' }, role: { label: 'Role inbox', tone: 'accent' }, free: { label: 'Free mail', tone: 'neutral' },
  disposable: { label: 'Disposable', tone: 'warn' }, invalid: { label: 'Invalid', tone: 'warn' },
};
const area = 'min-h-32 w-full rounded-md border border-line px-2.5 py-1.5 text-[13px]';

function AudienceCard() {
  const [text, setText] = useState('Ravi Kumar <ravi.k@tilesbuyer.co.in>, purchase@gulfbuild.ae\nomar [at] gulfbuild [dot] ae; john.doe@gmail.com, JohnDoe+expo@gmail.com\nfake@mailinator.com, broken@');
  const [suppressed, setSuppressed] = useState('john.doe@gmail.com');
  const found = extractEmails(text);
  const r = cleanAudience(found, suppressed.split(/[\s,;]+/).filter(Boolean));
  const csv = ['email,type', ...r.keep.map((k) => `${k.email},${VERDICT[k.verdict].label}`)].join('\n');
  return (
    <Card title="Clean an audience" className="lg:col-span-2">
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3">
          <Field label="Paste anything with email addresses" help="Signatures, fair lists, web pages. [at] and [dot] are undone.">
            <textarea className={area} value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <Field label="Do not contact (unsubscribed, bounced, asked to stop)"><textarea className="min-h-16 w-full rounded-md border border-line px-2.5 py-1.5 text-[13px]" value={suppressed} onChange={(e) => setSuppressed(e.target.value)} /></Field>
        </div>
        <div className="min-w-0 space-y-3 text-[13px]">
          <p><b>{r.keep.length}</b> ready to use · {r.dropped.length} removed · {found.length} found</p>
          <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-md border border-line">
            {r.keep.map((k) => <li key={k.email} className="flex items-center justify-between gap-2 px-3 py-1.5"><span className="truncate font-mono">{k.email}</span><Badge tone={VERDICT[k.verdict].tone}>{VERDICT[k.verdict].label}</Badge></li>)}
          </ul>
          {r.dropped.length > 0 && <p className="text-xs text-muted">Removed: {r.dropped.map((d) => `${d.email || '(blank)'} (${d.reason})`).join(', ')}</p>}
          <button type="button" className="font-medium text-accent-700 hover:underline" onClick={() => void navigator.clipboard.writeText(csv)}>Copy as CSV</button>
        </div>
      </div>
      <p className="mt-2 text-xs text-muted">Checks syntax and domain type only. Add contacts to campaigns only with consent or a legitimate business reason, and honour every opt-out.</p>
    </Card>
  );
}

function TemplateCard() {
  const [subject, setSubject] = useState('{{product}} for {{company}}: prices for {{month|this month}}');
  const [body, setBody] = useState('Dear {{first_name|Sir or Madam}},\n\nThank you for visiting our stand at {{event}}. Please find our {{product}} price list attached.\n\nRegards,\n{{sender}}');
  const [data, setData] = useState('first_name=Omar\ncompany=Gulf Build LLC\nproduct=Porcelain GVT tiles 600×600\nsender=Demo Ceramica');
  const values = Object.fromEntries(data.split('\n').map((l) => l.split('=')).filter((p) => p.length >= 2).map(([k, ...v]) => [k!.trim(), v.join('=').trim()]));
  const s = renderTemplate(subject, values);
  const b = renderTemplate(body, values);
  const missing = [...new Set([...s.missing, ...b.missing])];
  return (
    <Card title="Preview an email template" actions={missing.length ? <Badge tone="warn">Missing: {missing.join(', ')}</Badge> : <Badge tone="ok">Ready to send</Badge>}>
      <div className="space-y-3">
        <Field label="Subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
        <Field label="Body" help="{{field}} or {{field|fallback}}"><textarea className={area} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
        <Field label="One buyer's details (field=value per line)"><textarea className="min-h-20 w-full rounded-md border border-line px-2.5 py-1.5 font-mono text-[12px]" value={data} onChange={(e) => setData(e.target.value)} /></Field>
        <div className="rounded-md bg-paper p-3 text-[13px]">
          <p className="font-semibold">{s.text}</p>
          <p className="mt-2 whitespace-pre-line">{b.text}</p>
        </div>
      </div>
    </Card>
  );
}

const ZONES = ['Asia/Dubai', 'Asia/Riyadh', 'Europe/London', 'Europe/Berlin', 'America/New_York', 'America/Los_Angeles', 'Australia/Sydney', 'Africa/Lagos', 'Asia/Singapore'];

function SendTimeCard() {
  const [zone, setZone] = useState('Asia/Dubai');
  const [gulfWeek, setGulfWeek] = useState(false);
  const [start, setStart] = useState('10');
  const [end, setEnd] = useState('17');
  const at = nextSendTime(new Date(), zone, { startHour: Number(start) || 10, endHour: Number(end) || 17, workDays: gulfWeek ? [0, 1, 2, 3, 4] : [1, 2, 3, 4, 5] });
  const fmt = (tz: string) => at.toLocaleString('en-IN', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <Card title="When to send">
      <div className="grid grid-cols-2 gap-3">
        <Field label="Buyer's time zone"><Select value={zone} onChange={(e) => setZone(e.target.value)}>{ZONES.map((z) => <option key={z}>{z}</option>)}</Select></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-[13px]"><input type="checkbox" checked={gulfWeek} onChange={(e) => setGulfWeek(e.target.checked)} /> Sunday to Thursday week</label>
        <Field label="Window starts (hour)"><Input inputMode="numeric" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Window ends (hour)"><Input inputMode="numeric" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-md bg-paper p-3">
        <DocField label="Buyer's local time" value={<b>{fmt(zone)}</b>} /><DocField label="Your time (IST)" value={fmt('Asia/Kolkata')} />
      </div>
    </Card>
  );
}

function LeadCard() {
  const [s, setS] = useState<LeadSignals>({
    activeMarket: true, productMatch: 'exact', buyerType: 'distributor', emailVerdict: 'ok', hasWebsite: true, hasPhone: false,
    quoteRequested: true, sampleRequested: false, lastReplyDays: 10,
  });
  const r = scoreLead(s);
  const flag = (k: keyof LeadSignals, label: string) => (
    <label className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={!!s[k]} onChange={(e) => setS({ ...s, [k]: e.target.checked })} /> {label}</label>
  );
  return (
    <Card title="Score a lead" actions={<Badge tone={r.grade === 'A' ? 'ok' : r.grade === 'B' ? 'accent' : r.grade === 'C' ? 'neutral' : 'warn'}>Grade {r.grade}</Badge>}>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Product match"><Select value={s.productMatch} onChange={(e) => setS({ ...s, productMatch: e.target.value as LeadSignals['productMatch'] })}><option value="exact">Exact</option><option value="related">Related</option><option value="none">None</option></Select></Field>
        <Field label="Buyer type"><Select value={s.buyerType} onChange={(e) => setS({ ...s, buyerType: e.target.value as LeadSignals['buyerType'] })}>{['importer', 'distributor', 'project', 'retailer', 'trader', 'unknown'].map((t) => <option key={t}>{t}</option>)}</Select></Field>
        <Field label="Email type"><Select value={s.emailVerdict} onChange={(e) => setS({ ...s, emailVerdict: e.target.value as EmailVerdict })}>{(Object.keys(VERDICT) as EmailVerdict[]).map((v) => <option key={v} value={v}>{VERDICT[v].label}</option>)}</Select></Field>
        <Field label="Days since their last reply" help="Blank if never"><Input inputMode="numeric" value={s.lastReplyDays ?? ''} onChange={(e) => setS({ ...s, lastReplyDays: e.target.value === '' ? undefined : Number(e.target.value) })} /></Field>
        {flag('activeMarket', 'Market we ship to')}{flag('hasWebsite', 'Has a website')}{flag('hasPhone', 'Gave a phone')}{flag('quoteRequested', 'Asked for a quote')}{flag('sampleRequested', 'Asked for samples')}
      </div>
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-md bg-paper p-3">
        <DocField label="Fit" value={<b>{r.fit} / 100</b>} /><DocField label="Intent" value={<b>{r.intent} / 100</b>} />
      </div>
      <p className="mt-2 text-xs text-muted">{[...r.reasons, ...r.penalties].join(' · ')}</p>
    </Card>
  );
}

export default function CampaignsPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Campaigns"><p className="mt-0.5 text-[13px] text-muted">Prepare outreach: clean the audience, check the template, pick the send time and rank leads. Sending connects in a later release.</p></PageHeader>
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <AudienceCard /><TemplateCard /><SendTimeCard /><LeadCard />
      </div>
    </div>
  );
}
