'use client';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiError, api } from '@/lib/api';
import { useMe } from '@/lib/providers';
import { Button, ErrorNote, Field, Input, Spinner } from '@/components/ui';

/** Second sign-in step: verify an existing authenticator, or enrol one when the role requires it. */
export default function MfaPage() {
  const router = useRouter();
  const qc = useQueryClient();
  const me = useMe();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [enrol, setEnrol] = useState<{ qr: string; secret: string } | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [useRecovery, setUseRecovery] = useState(false);

  useEffect(() => {
    if (me.error instanceof ApiError && me.error.status === 401) router.replace('/login');
    if (me.data?.mfa === 'ok' && !recovery) router.replace('/');
    if (me.data?.mfa === 'enrol' && !enrol) {
      api<{ qr: string; secret: string }>('/v1/auth/mfa/enrol/start', { method: 'POST' }).then(setEnrol, setError);
    }
  }, [me.data, me.error, router, enrol, recovery]);

  const done = async () => {
    await qc.invalidateQueries({ queryKey: ['me'] });
    router.replace('/');
  };

  if (recovery) {
    return (
      <div className="space-y-4">
        <h1 className="font-display text-2xl font-semibold">Save your recovery codes</h1>
        <p className="text-[13px] text-muted">Each code works once if you lose your phone. Store them somewhere safe. They are not shown again.</p>
        <ul className="grid grid-cols-2 gap-2 rounded-md border border-line bg-white p-3 font-mono text-[13px]">
          {recovery.map((c) => <li key={c}>{c}</li>)}
        </ul>
        <Button variant="primary" className="w-full" onClick={done}>I have saved them</Button>
      </div>
    );
  }
  if (!me.data || (me.data.mfa === 'enrol' && !enrol && !error)) return <Spinner />;

  const verify = me.data.mfa === 'verify';
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const v = String(new FormData(e.currentTarget).get('code') ?? '').trim();
        setBusy(true);
        setError(null);
        try {
          if (verify) {
            await api('/v1/auth/mfa/verify', { method: 'POST', json: useRecovery ? { recoveryCode: v } : { code: v } });
            await done();
          } else {
            const r = await api<{ recoveryCodes: string[] }>('/v1/auth/mfa/enrol/confirm', { method: 'POST', json: { code: v } });
            setRecovery(r.recoveryCodes);
          }
        } catch (err) {
          setError(err);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h1 className="font-display text-2xl font-semibold">{verify ? 'Two-factor sign-in' : 'Set up two-factor sign-in'}</h1>
      {!verify && enrol && (
        <div className="space-y-2 text-[13px] text-muted">
          <p>Your role requires an authenticator app. Scan this code with Google Authenticator, Microsoft Authenticator or a similar app.</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={enrol.qr} alt="QR code for your authenticator app" className="mx-auto size-44 rounded border border-line bg-white p-2" />
          <p>
            Cannot scan it? Enter this key: <code className="font-mono break-all text-ink">{enrol.secret}</code>
          </p>
        </div>
      )}
      <Field label={useRecovery ? 'Recovery code' : 'Six-digit code from your app'} htmlFor="code">
        <Input id="code" name="code" autoComplete="one-time-code" inputMode={useRecovery ? 'text' : 'numeric'} className="font-mono tracking-widest" required autoFocus />
      </Field>
      <ErrorNote error={error} />
      <Button type="submit" variant="primary" className="w-full" busy={busy}>{verify ? 'Verify' : 'Confirm and continue'}</Button>
      {verify && (
        <button type="button" className="w-full text-center text-[13px] text-accent-700 hover:underline" onClick={() => setUseRecovery((x) => !x)}>
          {useRecovery ? 'Use the authenticator code' : 'Use a recovery code instead'}
        </button>
      )}
      <button
        type="button"
        className="w-full text-center text-[13px] text-muted hover:underline"
        onClick={async () => {
          await api('/v1/auth/logout', { method: 'POST' });
          router.replace('/login');
        }}
      >
        Sign out
      </button>
    </form>
  );
}
