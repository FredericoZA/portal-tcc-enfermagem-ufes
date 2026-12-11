import { useEffect, useState, type FormEvent } from 'react';
import { Link2 } from 'lucide-react';
import { apiClient } from '../services/apiClient';
import { PortalModalShell } from './PortalModalShell';

export function LinkEmailsDialog({ onClose, onLinked }: { onClose: () => void; onLinked: () => Promise<void> }) {
  const [profile, setProfile] = useState<Awaited<ReturnType<typeof apiClient.getLinkedEmails>>>();
  const [email, setEmail] = useState('');
  const [pending, setPending] = useState<{ email: string; challengeId: string }>();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    apiClient.getLinkedEmails().then(result => { if (active) setProfile(result); })
      .catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [attempt]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      if (pending) {
        const result = await apiClient.confirmLinkedEmail(pending.email, code, pending.challengeId);
        setProfile({ ...result, canLink: true });
        setMessage(`${pending.email} vinculado. Os TCCs dos endereços vinculados já aparecem na mesma lista.`);
        setPending(undefined);
        setEmail('');
        setCode('');
        await onLinked().catch(() => {
          setMessage('E-mail vinculado. Recarregue Meus TCCs para atualizar a lista.');
        });
      } else {
        const target = email.trim().toLowerCase();
        const result = await apiClient.requestLinkedEmailCode(target);
        setPending({ email: target, challengeId: result.challengeId });
        setCode('');
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Não foi possível concluir a operação.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <PortalModalShell open title="Vincular e-mails" icon={Link2} maxWidthClass="max-w-lg"
      onClose={() => { if (!busy) onClose(); }} closeOnEscape={!busy}
      footer={<button type="button" className="portal-action" disabled={busy} onClick={onClose}>Fechar</button>}>
      {!profile && !error && <p role="status" className="text-sm">Carregando e-mails…</p>}
      {profile && <div className="space-y-4">
        <div>
          <p className="text-sm font-semibold">E-mail atual</p>
          <p className="break-all text-sm">{profile.email}</p>
        </div>
        {profile.emails.length > 1 && <div>
          <p className="text-sm font-semibold">E-mails vinculados</p>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
            {profile.emails.filter(address => address !== profile.email).map(address => <li key={address} className="break-all">{address}</li>)}
          </ul>
        </div>}
        {profile.canLink && <form onSubmit={submit} className="space-y-3">
          {pending ? <>
            <p className="break-words text-sm">Digite o código enviado para <strong>{pending.email}</strong>.</p>
            <label className="block text-sm font-semibold">Código de confirmação
              <input className="portal-input mt-1 block w-full" inputMode="numeric" autoComplete="one-time-code"
                pattern="[0-9]{6}" maxLength={6} required value={code} disabled={busy} onChange={event => setCode(event.target.value)} />
            </label>
          </> : <label className="block text-sm font-semibold">E-mail a vincular
            <input className="portal-input mt-1 block w-full" type="email" autoComplete="email" maxLength={254}
              required value={email} disabled={busy} onChange={event => setEmail(event.target.value)} />
            <span className="mt-1 block text-xs font-normal text-slate-600">Use seu e-mail institucional da UFES quando possível.</span>
          </label>}
          <div className="flex flex-wrap gap-2">
            <button type="submit" className="portal-action portal-action-primary" disabled={busy}>
              {busy ? 'Aguarde…' : pending ? 'Confirmar vínculo' : 'Enviar código'}
            </button>
            {pending && <button type="button" className="portal-action" disabled={busy} onClick={() => { setPending(undefined); setError(''); }}>Trocar e-mail ou pedir outro código</button>}
          </div>
        </form>}
        {!profile.canLink && <p className="text-sm">{profile.unavailableReason ?? 'Solicite ao Master a vinculação de endereços para esta conta.'}</p>}
      </div>}
      {message && <p role="status" className="mt-3 text-sm text-emerald-800">{message}</p>}
      {error && <p role="alert" className="mt-3 text-sm text-rose-800">{error}</p>}
      {!profile && error && <button className="portal-action mt-2" type="button" onClick={() => { setError(''); setAttempt(value => value + 1); }}>Tentar novamente</button>}
    </PortalModalShell>
  );
}
