import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { IconCircleCheck, IconGift, IconKey, IconLoader2, IconAlertTriangle } from '@tabler/icons-react';
import { useAuth } from '../../context/AuthContext';
import { redeemProPromo } from '../../api/subscriptions';
import { savePendingRedeem } from '../../utils/pendingRedeem';

/**
 * Активация покупки и ключа. Сюда GGSEL после оплаты возвращает покупателя с кодом покупки
 * (?uniquecode=…); ключ с Playerok или промокод можно ввести вручную. Без входа код
 * запоминается и активируется сразу после входа или регистрации.
 */
export default function RedeemPage() {
  const navigate = useNavigate();
  const { user, isLoading, updateProfile } = useAuth() as any;
  const [params] = useSearchParams();
  const fromUrl = (params.get('uniquecode') || params.get('code') || '').trim();
  const [code, setCode] = useState(fromUrl);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const autoTried = useRef(false);

  const redeem = async (value: string) => {
    const c = value.trim();
    if (!c) return;
    if (!user) {
      savePendingRedeem(c);
      navigate('/login');
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const res = await redeemProPromo(c);
      if (res.profile && updateProfile) updateProfile(res.profile);
      setResult({ ok: true, text: res.message || 'Готово' });
      setCode('');
    } catch (e: any) {
      setResult({ ok: false, text: e?.response?.data?.error || 'Не удалось активировать код' });
    } finally {
      setBusy(false);
    }
  };

  // код из ссылки GGSEL — активируем сразу (один раз), гостю — после входа
  useEffect(() => {
    if (isLoading || !fromUrl || autoTried.current) return;
    autoTried.current = true;
    if (!user) savePendingRedeem(fromUrl);
    else void redeem(fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoading, user, fromUrl]);

  return (
    <div className="mx-auto max-w-xl px-6 py-12 text-left animate-in fade-in duration-500">
      <div className="tl-panel relative overflow-hidden p-8">
        <div aria-hidden className="pointer-events-none absolute inset-0 opacity-60" style={{ backgroundImage: 'radial-gradient(420px 180px at 85% 0%, rgb(var(--accent-rgb)/.22), transparent 70%)' }} />
        <div className="relative">
          <p className="tl-head mb-3 text-[10px] font-bold uppercase tracking-[.3em] text-accent">// Активация</p>
          <h1 className="tl-pixel flex items-center gap-3 text-[24px] leading-tight text-white">
            <IconGift size={26} className="text-accent" /> Активировать покупку
          </h1>
          <p className="tl-term mt-3 text-[16px] leading-relaxed text-[var(--muted)]">
            Введите ключ (LST-XXXX-XXXX-XXXX), код покупки GGSEL или промокод. Подписка Lustre Pro или монеты
            появятся на аккаунте сразу.
          </p>

          {!user && !isLoading && (
            <p className="tl-term mt-4 border border-[var(--line-2)] bg-[rgb(var(--accent-rgb)/.06)] px-4 py-3 text-[15px] text-pearl/85">
              {fromUrl
                ? 'Войдите или зарегистрируйтесь — покупка активируется на вашем аккаунте сразу после входа.'
                : 'Чтобы активировать код, войдите в аккаунт.'}
            </p>
          )}

          <form
            className="mt-6 flex flex-col gap-3 sm:flex-row"
            onSubmit={(e) => { e.preventDefault(); void redeem(code); }}
          >
            <div className="tl-prefix flex-1">
              <span className="at"><IconKey size={15} /></span>
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="LST-XXXX-XXXX-XXXX"
                aria-label="Ключ, код покупки или промокод"
                autoComplete="off"
                spellCheck={false}
                className="tl-field font-mono"
              />
            </div>
            <button type="submit" disabled={busy || !code.trim()} className="tl-btn solid justify-center">
              {busy ? <IconLoader2 size={14} className="animate-spin" /> : <IconCircleCheck size={14} />}
              {user ? 'Активировать' : 'Войти и активировать'}
            </button>
          </form>

          {result && (
            <div className={`tl-term mt-5 flex items-start gap-2 border px-4 py-3 text-[15px] ${result.ok ? 'border-[rgba(52,211,153,.5)] bg-[rgba(52,211,153,.08)] text-[var(--green2)]' : 'border-[rgba(255,91,138,.5)] bg-[rgba(255,0,60,.08)] text-[#ff8fae]'}`} role="status">
              {result.ok ? <IconCircleCheck size={17} className="mt-0.5 shrink-0" /> : <IconAlertTriangle size={17} className="mt-0.5 shrink-0" />}
              <span>{result.text}</span>
            </div>
          )}
          {result?.ok && (
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => navigate('/subscriptions')} className="tl-btn ghost">Lustre Pro</button>
              <button type="button" onClick={() => navigate('/shop/history')} className="tl-btn ghost">История монет</button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
