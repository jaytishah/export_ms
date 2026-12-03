'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api } from '@/lib/api';
import { Button, ErrorNote, Field, Input } from '@/components/ui';

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError(null);
        try {
          await api('/v1/auth/login', { method: 'POST', json: { email: f.get('email'), password: f.get('password') } });
          router.replace('/mfa');
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h1 className="font-display text-2xl font-semibold">Sign in</h1>
      <Field label="Work email" htmlFor="email"><Input id="email" name="email" type="email" autoComplete="username" required autoFocus /></Field>
      <Field label="Password" htmlFor="password"><Input id="password" name="password" type="password" autoComplete="current-password" required /></Field>
      <ErrorNote error={error} />
      <Button type="submit" variant="primary" className="w-full" busy={busy}>Sign in</Button>
      <p className="text-center text-[13px] text-muted">
        New exporter? <Link href="/signup" className="text-accent-700 hover:underline">Create a workspace</Link>
      </p>
    </form>
  );
}
