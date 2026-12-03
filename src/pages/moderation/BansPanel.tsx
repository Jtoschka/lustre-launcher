import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ban, Search, RefreshCw, Undo2, User as UserIcon, Globe } from 'lucide-react';
import { useDialog } from '../../components/Dialogs';
import { Loading } from '../../components/Loading';
import { useAuth } from '../../context/AuthContext';
import {
  BAN_DURATIONS, createBan, getBans, revokeBan, searchBanUsers,
  type BanStatus, type BanUserRow, type UserBan,
} from '../../api/bans';
import { banUntilText } from '../../utils/banState';

const fmt = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const STATUS_TABS: [BanStatus, string][] = [
  ['active', 'Действующие'],
  ['all', 'Все (журнал)'],
  ['revoked', 'Снятые'],
  ['expired', 'Истёкшие'],
];

const ROLE_LABEL: Record<string, string> = { moderator: 'Модератор', manager: 'Менеджер', admin: 'Администратор' };

/** Кого может банить роль (как на сервере): модератор и менеджер — обычных пользователей,
 *  администратор — ещё модераторов и менеджеров; администраторов не банит никто */
function canBan(actorRole: string | undefined, targetRole: string): boolean {
  if (targetRole === 'admin') return false;
  if (targetRole === 'moderator' || targetRole === 'manager') return actorRole === 'admin';
  return true;
}

/** Баны аккаунтов и IP: выдача, список действующих и журнал со снятием */
export default function BansPanel() {
  const [reloadKey, setReloadKey] = useState(0);
  return (
    <div className="flex flex-col gap-5">
      <BanForm onCreated={() => setReloadKey((k) => k + 1)} />
      <BanList reloadKey={reloadKey} />
    </div>
  );
}

function BanForm({ onCreated }: { onCreated: () => void }) {
  const dlg = useDialog();
  const { user: me } = useAuth();
  const [kind, setKind] = useState<'account' | 'ip'>('account');
  const [query, setQuery] = useState('');
  const [found, setFound] = useState<BanUserRow[] | null>(null);
  const [target, setTarget] = useState<BanUserRow | null>(null);
  const [ip, setIp] = useState('');
  const [reason, setReason] = useState('');
  const [duration, setDuration] = useState(24);
  const [alsoIP, setAlsoIP] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const searchSeq = useRef(0);

  // Поиск пользователя с небольшой задержкой после ввода
  useEffect(() => {
    if (kind !== 'account') return;
    const q = query.trim();
    if (!q) { setFound(null); return; }
    const seq = ++searchSeq.current;
    const t = window.setTimeout(() => {
      searchBanUsers(q)
        .then((rows) => { if (seq === searchSeq.current) setFound(rows); })
        .catch(() => { if (seq === searchSeq.current) setFound([]); });
    }, 300);
    return () => window.clearTimeout(t);
  }, [query, kind]);

  const reasonOk = reason.trim().length >= 3;
  const ready = reasonOk && !busy && (kind === 'account' ? !!target : ip.trim() !== '');

  const submit = async () => {
    if (!ready) return;
    const what = kind === 'account'
      ? `аккаунт ${target?.display_name || target?.username} (@${target?.username})${alsoIP ? ' и его последний IP' : ''}`
      : `IP ${ip.trim()}`;
    const term = duration === 0 ? 'навсегда' : `на ${BAN_DURATIONS.find(([h]) => h === duration)?.[1] || `${duration} ч`}`;
    const ok = await dlg.confirm({
      title: 'Выдать бан',
      message: `Забанить ${what} ${term}? Все сессии будут сразу завершены, бан попадёт в журнал.`,
      confirmText: 'Забанить',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      await createBan(kind === 'account'
        ? { kind, user_id: target!.id, reason: reason.trim(), duration_hours: duration, also_ip: alsoIP }
        : { kind, ip: ip.trim(), reason: reason.trim(), duration_hours: duration });
      setTarget(null); setQuery(''); setFound(null); setIp(''); setReason(''); setAlsoIP(false);
      onCreated();
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Не удалось выдать бан');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="tl-panel p-5 flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-[16px] font-semibold text-white flex items-center gap-2"><Ban size={16} /> Выдать бан</h3>
        <div className="tl-tabs">
          <button className={`tl-tab ${kind === 'account' ? 'active' : ''}`} onClick={() => setKind('account')}><UserIcon size={13} /> Аккаунт</button>
          <button className={`tl-tab ${kind === 'ip' ? 'active' : ''}`} onClick={() => setKind('ip')}><Globe size={13} /> IP-адрес</button>
        </div>
      </div>

      {kind === 'account' ? (
        target ? (
          <div className="flex items-center gap-3">
            <UserRow row={target} />
            <button className="tl-btn ghost ml-auto" onClick={() => { setTarget(null); setAlsoIP(false); }}>Другой пользователь</button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
              <input className="tl-field w-full !pl-9" placeholder="Логин, имя или #id пользователя" value={query} onChange={(e) => setQuery(e.target.value)} />
            </div>
            {found && found.length === 0 && <p className="text-[14px] text-[var(--muted)]">Никого не нашли.</p>}
            {found && found.length > 0 && (
              <div className="flex flex-col divide-y divide-[var(--line)] border border-[var(--line)] max-h-[260px] overflow-y-auto">
                {found.map((u) => {
                  const allowed = canBan(me?.role, u.role) && u.id !== me?.id;
                  return (
                    <button
                      key={u.id}
                      className="flex items-center gap-3 p-2 text-left hover:bg-white/5 disabled:opacity-50 disabled:cursor-not-allowed"
                      disabled={!allowed}
                      title={allowed ? '' : 'Этого пользователя забанить нельзя'}
                      onClick={() => setTarget(u)}
                    >
                      <UserRow row={u} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )
      ) : (
        <div className="flex flex-col gap-1">
          <input className="tl-field font-mono" placeholder="203.0.113.7 или 203.0.113.0/24" value={ip} onChange={(e) => setIp(e.target.value)} />
          <p className="text-[13px] text-[var(--muted)]">Можно указать один адрес или диапазон: IPv4 не шире /16, IPv6 не шире /48. На модераторов и администраторов бан по IP не действует.</p>
        </div>
      )}

      <div className="flex flex-col gap-1">
        <label className="text-[13px] text-[var(--muted)]">Причина (её увидит забаненный)</label>
        <textarea className="tl-field min-h-[70px]" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Например: спам в комментариях" />
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <label className="flex items-center gap-2 text-[14px] text-[var(--muted)]">
          Срок
          <select className="tl-select" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
            {BAN_DURATIONS.map(([h, label]) => <option key={h} value={h}>{label}</option>)}
          </select>
        </label>
        {kind === 'account' && (
          <label className={`flex items-center gap-2 text-[14px] ${target?.has_last_ip ? 'text-pearl/85' : 'text-[var(--muted)] opacity-60'}`}>
            <input type="checkbox" checked={alsoIP} disabled={!target?.has_last_ip} onChange={(e) => setAlsoIP(e.target.checked)} />
            Также забанить последний IP аккаунта
          </label>
        )}
        <button className="tl-btn danger ml-auto" onClick={() => void submit()} disabled={!ready}>
          <Ban size={13} /> {busy ? 'Баним…' : 'Забанить'}
        </button>
      </div>
      {error && <p className="text-[14px] text-red-300">{error}</p>}
    </section>
  );
}

function UserRow({ row }: { row: BanUserRow }) {
  const avatar = row.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${row.username}`;
  return (
    <div className="flex items-center gap-3 min-w-0">
      <img src={avatar} alt="" className="w-8 h-8 object-cover border border-[var(--line)] bg-black shrink-0" />
      <div className="min-w-0">
        <div className="text-[14px] text-white truncate">{row.display_name || row.username} <span className="text-[var(--muted)]">@{row.username} · #{row.id}</span></div>
        <div className="flex flex-wrap gap-2 mt-0.5">
          {ROLE_LABEL[row.role] && <span className="tl-chip">{ROLE_LABEL[row.role]}</span>}
          {row.ban_id && <span className="tl-chip text-red-300">Забанен {banUntilText({ permanent: !row.ban_expires_at, expires_at: row.ban_expires_at })}</span>}
        </div>
      </div>
    </div>
  );
}

const PAGE = 50;

function BanList({ reloadKey }: { reloadKey: number }) {
  const dlg = useDialog();
  const { user: me } = useAuth();
  const [status, setStatus] = useState<BanStatus>('active');
  const [kind, setKind] = useState<'' | 'account' | 'ip'>('');
  const [q, setQ] = useState('');
  const [appliedQ, setAppliedQ] = useState('');
  const [items, setItems] = useState<UserBan[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (offset = 0) => {
    setLoading(true);
    setError('');
    try {
      const page = await getBans({ status, kind, q: appliedQ, offset, limit: PAGE });
      setItems((prev) => (offset ? [...prev, ...page.items] : page.items));
      setTotal(page.total);
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Не удалось загрузить баны');
    } finally {
      setLoading(false);
    }
  }, [status, kind, appliedQ]);

  useEffect(() => { void load(); }, [load, reloadKey]);

  const revoke = async (b: UserBan) => {
    const ok = await dlg.confirm({
      title: 'Снять бан',
      message: b.kind === 'ip' ? `Снять бан с ${b.cidr}?` : `Снять бан с аккаунта ${b.user?.username ? '@' + b.user.username : '#' + b.user_id}? Пользователю нужно будет войти заново.`,
      confirmText: 'Снять бан',
    });
    if (!ok) return;
    try {
      const updated = await revokeBan(b.id);
      setItems((prev) => (status === 'active' ? prev.filter((x) => x.id !== b.id) : prev.map((x) => (x.id === b.id && updated ? updated : x))));
      if (status === 'active') setTotal((t) => Math.max(0, t - 1));
    } catch (e: any) {
      dlg.alert({ title: 'Не удалось снять бан', message: e?.response?.data?.error || 'Попробуйте ещё раз', danger: true });
    }
  };

  return (
    <section className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <div className="tl-tabs flex-wrap">
          {STATUS_TABS.map(([id, label]) => (
            <button key={id} className={`tl-tab ${status === id ? 'active' : ''}`} onClick={() => setStatus(id)}>{label}</button>
          ))}
        </div>
        <select className="tl-select" value={kind} onChange={(e) => setKind(e.target.value as any)}>
          <option value="">Аккаунты и IP</option>
          <option value="account">Только аккаунты</option>
          <option value="ip">Только IP</option>
        </select>
        <form className="flex items-center gap-2 ml-auto" onSubmit={(e) => { e.preventDefault(); setAppliedQ(q.trim()); }}>
          <input className="tl-field dense" placeholder="Пользователь или IP" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="tl-btn ghost" type="submit"><Search size={13} /></button>
        </form>
        <button className="tl-btn ghost" onClick={() => void load()} disabled={loading}><RefreshCw size={13} /> Обновить</button>
      </div>

      {error && <p className="tl-term text-[16px] text-red-300">{error}</p>}
      {loading && items.length === 0 ? <Loading label="Баны" /> : !error && items.length === 0 ? (
        <div className="tl-panel p-[22px] tl-term text-[17px] text-[var(--muted)]">Банов нет.</div>
      ) : (
        <div className="tl-panel divide-y divide-[var(--line)]">
          {items.map((b) => {
            const targetRole = b.user?.role || 'user';
            const canRevoke = b.active && (b.kind === 'ip' || targetRole === 'user' || me?.role === 'admin');
            return (
              <div key={b.id} className="p-4 flex gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="tl-chip">{b.kind === 'ip' ? 'IP' : 'Аккаунт'}</span>
                    {b.kind === 'ip' ? (
                      <span className="font-mono text-[15px] text-white">{b.cidr}</span>
                    ) : null}
                    {b.user && (
                      <Link to={`/profile/${b.user.username}`} className="text-[15px] font-semibold text-white hover:text-[var(--pink)]">
                        {b.user.profile?.display_name || b.user.username} <span className="text-[var(--muted)] font-normal">@{b.user.username}</span>
                      </Link>
                    )}
                    {!b.user && b.user_id && <span className="text-[14px] text-[var(--muted)]">аккаунт #{b.user_id} (удалён)</span>}
                    <span className={`text-[13px] ${b.active ? 'text-red-300' : 'text-[var(--muted)]'}`}>
                      {b.revoked_at ? 'снят' : b.active ? banUntilText({ permanent: !b.expires_at, expires_at: b.expires_at }) : 'истёк'}
                    </span>
                  </div>
                  <p className="text-[14px] text-pearl/85 mt-1.5 whitespace-pre-wrap tl-wrap">{b.reason}</p>
                  <div className="text-[13px] text-[var(--muted)] mt-1.5">
                    {fmt(b.created_at)} · выдал {b.banned_by?.username ? `@${b.banned_by.username}` : `#${b.banned_by_id}`}
                    {b.revoked_at && <> · снял {b.revoked_by?.username ? `@${b.revoked_by.username}` : `#${b.revoked_by_id}`} {fmt(b.revoked_at)}{b.revoke_reason ? `: ${b.revoke_reason}` : ''}</>}
                  </div>
                </div>
                {canRevoke && (
                  <button className="tl-btn ghost self-start shrink-0" onClick={() => void revoke(b)}>
                    <Undo2 size={13} /> Снять
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
      {items.length < total && (
        <button className="tl-btn self-center" onClick={() => void load(items.length)} disabled={loading}>
          {loading ? 'Загружаем…' : 'Показать ещё'}
        </button>
      )}
    </section>
  );
}
