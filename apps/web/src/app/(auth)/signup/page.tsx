'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { Button, ErrorNote, Field, Input } from '@/components/ui';

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const fields = error instanceof ApiError ? error.fields ?? {} : {};
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.currentTarget));
        setBusy(true);
        setError(null);
        try {
          await api('/v1/auth/signup', { method: 'POST', json: f });
          router.replace('/mfa');
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h1 className="font-display text-2xl font-semibold">Create your workspace</h1>
      <Field label="Company name" htmlFor="companyName" error={fields.companyName}><Input id="companyName" name="companyName" required autoFocus /></Field>
      <Field label="Your name" htmlFor="name" error={fields.name}><Input id="name" name="name" autoComplete="name" required /></Field>
      <Field label="Work email" htmlFor="email" error={fields.email}><Input id="email" name="email" type="email" autoComplete="email" required /></Field>
      <Field label="Password" htmlFor="password" error={fields.password} help="At least 10 characters">
        <Input id="password" name="password" type="password" autoComplete="new-password" minLength={10} required />
      </Field>
      <ErrorNote error={error} />
      <Button type="submit" variant="primary" className="w-full" busy={busy}>Create workspace</Button>
      <p className="text-center text-[13px] text-muted">
        Already have an account? <Link href="/login" className="text-accent-700 hover:underline">Sign in</Link>
      </p>
    </form>
  );
}
