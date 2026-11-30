'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { api } from '@/lib/api';
import { Button, ErrorNote, Field, Input } from '@/components/ui';

function Accept() {
  const router = useRouter();
  const token = useSearchParams().get('token') ?? '';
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
          await api('/v1/auth/accept-invite', { method: 'POST', json: { token, name: f.get('name'), password: f.get('password') } });
          router.replace('/mfa');
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h1 className="font-display text-2xl font-semibold">Join your team</h1>
      <Field label="Your name" htmlFor="name"><Input id="name" name="name" required autoFocus /></Field>
      <Field label="Choose a password" htmlFor="password" help="At least 10 characters">
        <Input id="password" name="password" type="password" minLength={10} autoComplete="new-password" required />
      </Field>
      <ErrorNote error={error} />
      <Button type="submit" variant="primary" className="w-full" busy={busy} disabled={!token}>Set password and continue</Button>
    </form>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense>
      <Accept />
    </Suspense>
  );
}
