'use client';

import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Badge, Button, Card, ErrorNote, Field, PageHeader, Select, Spinner, Working } from '@/components/ui';
import { api } from '@/lib/api';

type Task = 'follow_up' | 'extract_po' | 'compliance' | 'translate';
const TASKS: Record<Task, { label: string; hint: string; sample: string }> = {
  follow_up: {
    label: 'Draft a buyer follow-up', hint: 'Paste your notes about the buyer and what is pending.',
    sample: 'Buyer: Gulf Build LLC, Dubai. Met at Cevisama. Sent quote QT/GJ/26-27/014 for 2 x 40HC porcelain GVT 600x600, CIF Jebel Ali, valid till 15 Dec. No reply for 9 days. Samples were couriered on 20 Nov.',
  },
  extract_po: {
    label: 'Read a buyer purchase order', hint: 'Paste the text of the buyer PO or email.',
    sample: 'PURCHASE ORDER No. GB-PO-7781 dated 28/11/2026\nSupplier: Demo Ceramica, Morbi\nItem: Porcelain GVT tiles 600x600 polished - 3,840 SQM @ USD 6.10/SQM\nItem: Skirting 100x600 - 400 PCS @ USD 0.95\nTerms: CIF Jebel Ali, 30% advance TT, balance against BL copy\nShipment: before 31 Jan 2027',
  },
  compliance: {
    label: 'Ask a documentation question', hint: 'Ask about export documents, GST, LUT, RoDTEP or shipping bills.',
    sample: 'We export tiles under LUT to Saudi Arabia by sea. Which documents do we need for the shipping bill, and what does SABER require?',
  },
  translate: {
    label: 'Translate a buyer message', hint: 'Paste a message in any language.',
    sample: 'Buenos días, necesitamos la lista de precios actualizada para porcelanato 60x120 y el plazo de entrega a Valencia.',
  },
};

export default function AssistantPage() {
  const status = useQuery({ queryKey: ['ai-status'], queryFn: () => api<{ enabled: boolean; model: string }>('/v1/ai/status') });
  const [task, setTask] = useState<Task>('follow_up');
  const [text, setText] = useState(TASKS.follow_up.sample);
  const run = useMutation({ mutationFn: () => api<{ text: string; model: string; truncated: boolean }>('/v1/ai/assist', { method: 'POST', json: { task, text } }) });

  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="AI assistant" actions={status.data && (status.data.enabled ? <Badge tone="ok">Connected</Badge> : <Badge tone="warn">Not connected</Badge>)}>
        <p className="mt-0.5 text-[13px] text-muted">Drafts and reads for you. Nothing it writes is sent or saved until you copy it out and check it.</p>
      </PageHeader>
      {status.isPending ? <Spinner /> : status.data && !status.data.enabled && (
        <Card><p className="text-[13px]">The assistant is switched off. An administrator turns it on by setting <code className="font-mono">ANTHROPIC_API_KEY</code> on the API server; <code className="font-mono">AI_ENABLED=false</code> switches it off again.</p></Card>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-2">
        <Card title="Ask">
          <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); run.mutate(); }}>
            <Field label="What do you need?" htmlFor="ai-task">
              <Select id="ai-task" value={task} onChange={(e) => { const t = e.target.value as Task; setTask(t); setText(TASKS[t].sample); run.reset(); }}>
                {(Object.keys(TASKS) as Task[]).map((t) => <option key={t} value={t}>{TASKS[t].label}</option>)}
              </Select>
            </Field>
            <Field label="Material" htmlFor="ai-text" help={TASKS[task].hint}>
              <textarea id="ai-text" className="min-h-56 w-full rounded-md border border-line px-2.5 py-1.5 text-[13px]" value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
            <ErrorNote error={run.error} />
            <Button type="submit" variant="primary" busy={run.isPending} disabled={!status.data?.enabled}>Run</Button>
          </form>
        </Card>
        <Card title="Draft" actions={run.data && <button type="button" className="text-[13px] font-medium text-accent-700 hover:underline" onClick={() => void navigator.clipboard.writeText(run.data.text)}>Copy</button>}>
          {run.isPending ? <Working label="Working" /> : run.data ? (
            <>
              <div className="rounded-md border border-ai-500/30 bg-ai-50 p-3 text-[13px] whitespace-pre-line">{run.data.text}</div>
              <p className="mt-2 text-xs text-muted">AI draft ({run.data.model}){run.data.truncated ? ', cut short' : ''}. Check every figure and name before using it.</p>
            </>
          ) : <p className="text-[13px] text-muted">The draft appears here.</p>}
        </Card>
      </div>
    </div>
  );
}
