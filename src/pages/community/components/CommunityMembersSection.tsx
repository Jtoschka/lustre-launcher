import { useCallback, useEffect, useRef, useState } from 'react';
import { Crown, Shield, Search, MoreHorizontal, UserMinus, Ban, ShieldPlus, ShieldMinus, Loader2 } from 'lucide-react';
import {
  getCommunityMembers, addCommunityModerator, removeCommunityModerator, kickCommunityMember, banCommunityMember,
  unbanCommunityMember, getCommunityBans, type CommunityMember, type CommunityBanEntry, type CommunityRole,
} from '../../../api/community';
import { useDialog } from '../../../components/Dialogs';
import UserLink from '../../../components/UserLink';
import { useAuth } from '../../../context/AuthContext';
import { canModerate } from '../../../utils/roles';

const PAGE = 50;

/**
 * Участники сообщества: владелец, модераторы, остальные. Владелец назначает модераторов;
 * владелец и модераторы исключают и банят обычных участников (модератор — не других модераторов).
 */
export default function CommunityMembersSection({ communityId, onChanged }: { communityId: number; onChanged?: () => void }) {
  const { user } = useAuth();
  const dlg = useDialog();
  const [view, setView] = useState<'members' | 'bans'>('members');
  const [q, setQ] = useState('');
  const [members, setMembers] = useState<CommunityMember[]>([]);
  const [total, setTotal] = useState(0);
  const [myRole, setMyRole] = useState<CommunityRole>('');
  const [canManage, setCanManage] = useState(false);
  const [loading, setLoading] = useState(true);
  const [menu, setMenu] = useState<number | null>(null);
  const [bans, setBans] = useState<CommunityBanEntry[] | null>(null);
  const reqId = useRef(0);

  const staff = canModerate(user?.role);
  const isOwner = myRole === 'owner' || staff;

  const load = useCallback(async (offset = 0) => {
    const id = ++reqId.current;
    setLoading(true);
    try {
      const page = await getCommunityMembers(communityId, { q: q.trim() || undefined, limit: PAGE, offset });
      if (id !== reqId.current) return;
      setMembers((prev) => (offset ? [...prev, ...page.members] : page.members));
      setTotal(page.total);
      setMyRole(page.my_role);
      setCanManage(page.can_manage);
    } catch { /* список останется прежним */ }
    finally { if (id === reqId.current) setLoading(false); }
  }, [communityId, q]);

  useEffect(() => {
    const t = setTimeout(() => void load(0), q ? 250 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  const loadBans = useCallback(() => {
    setBans(null);
    getCommunityBans(communityId).then(setBans).catch(() => setBans([]));
  }, [communityId]);
  useEffect(() => { if (view === 'bans') loadBans(); }, [view, loadBans]);

  const fail = (title: string, e: any) => dlg.alert({ title, message: e?.response?.data?.error || 'Ошибка', danger: true });

  /** Может ли текущий пользователь исключать/банить этого участника */
  const canActOn = (m: CommunityMember) => {
    if (!canManage || m.user_id === user?.id || m.role === 'owner') return false;
    if (isOwner) return true;
    return m.role === 'member';
  };

  const run = async (fn: () => Promise<unknown>, title: string) => {
    setMenu(null);
    try { await fn(); await load(0); onChanged?.(); }
    catch (e) { void fail(title, e); }
  };

  const kick = async (m: CommunityMember) => {
    const ok = await dlg.confirm({ title: 'Исключить участника', message: `Исключить ${m.display_name || m.username}? Он сможет вступить снова.`, confirmText: 'Исключить', danger: true });
    if (ok) await run(() => kickCommunityMember(communityId, m.user_id), 'Не удалось исключить');
  };

  const ban = async (m: CommunityMember) => {
    const ok = await dlg.confirm({
      title: 'Забанить участника',
      message: `Забанить ${m.display_name || m.username}? Он будет исключён и не сможет вступить снова, пока бан не снимут.`,
      confirmText: 'Забанить',
      danger: true,
    });
    if (ok) await run(() => banCommunityMember(communityId, m.user_id), 'Не удалось забанить');
  };

  const roleBadge = (role: CommunityMember['role']) => role === 'owner'
    ? <span className="flex items-center gap-1 tl-head text-[9px] uppercase tracking-[0.12em] px-1.5 py-0.5 border border-amber-300/50 text-amber-200/90"><Crown size={10} /> владелец</span>
    : role === 'moderator'
      ? <span className="flex items-center gap-1 tl-head text-[9px] uppercase tracking-[0.12em] px-1.5 py-0.5 border border-[var(--cyan2)]/50 text-[var(--cyan2)]"><Shield size={10} /> модератор</span>
      : null;

  return (
    <div className="tl-panel !p-0">
      <div className="flex items-center gap-3 px-4 py-3 border-b border-[var(--line)]">
        <div className="flex gap-1">
          <button type="button" onClick={() => setView('members')} className={`tl-tab ${view === 'members' ? 'active' : ''}`}>Участники <span className="tl-term text-[14px] opacity-70">({total})</span></button>
          {canManage && <button type="button" onClick={() => setView('bans')} className={`tl-tab ${view === 'bans' ? 'active' : ''}`}>Баны</button>}
        </div>
        <span className="flex-1" />
        {view === 'members' && (
          <label className="flex items-center gap-2 tl-field !py-1 w-[260px]">
            <Search size={14} className="text-pearl/60 shrink-0" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ник или логин" className="bg-transparent outline-none flex-1 min-w-0" />
          </label>
        )}
      </div>

      {view === 'members' && (
        <div className="divide-y divide-[var(--line)]">
          {members.map((m) => (
            <div key={m.user_id} className="relative flex items-center gap-3 px-4 py-2.5">
              <UserLink username={m.username} hoverCard={false}>
                <img src={m.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.user_id}`} alt="" className="w-9 h-9 object-cover border border-[var(--line)]" />
              </UserLink>
              <div className="min-w-0 flex-1">
                <UserLink username={m.username} displayName={m.display_name} avatarUrl={m.avatar_url} className="tl-head text-[11px] text-white truncate block">{m.display_name || m.username}</UserLink>
                <span className="tl-term text-[13px] text-pearl/55">@{m.username}</span>
              </div>
              {roleBadge(m.role)}
              {(canActOn(m) || (isOwner && m.role !== 'owner' && m.user_id !== user?.id)) && (
                <button type="button" onClick={() => setMenu(menu === m.user_id ? null : m.user_id)} aria-label="Действия" className="p-1.5 text-pearl/70 hover:text-white">
                  <MoreHorizontal size={16} />
                </button>
              )}
              {menu === m.user_id && (
                <div className="absolute right-4 top-11 z-20 w-[230px] bg-[#0d0a14] border border-[var(--line)] shadow-[0_8px_28px_rgba(0,0,0,.6)] py-1" onMouseLeave={() => setMenu(null)}>
                  {isOwner && m.role === 'member' && (
                    <MenuBtn onClick={() => void run(() => addCommunityModerator(communityId, m.user_id), 'Не удалось назначить')}><ShieldPlus size={14} /> Сделать модератором</MenuBtn>
                  )}
                  {isOwner && m.role === 'moderator' && (
                    <MenuBtn onClick={() => void run(() => removeCommunityModerator(communityId, m.user_id), 'Не удалось снять')}><ShieldMinus size={14} /> Снять модератора</MenuBtn>
                  )}
                  {canActOn(m) && (
                    <>
                      <MenuBtn onClick={() => void kick(m)}><UserMinus size={14} /> Исключить</MenuBtn>
                      <MenuBtn danger onClick={() => void ban(m)}><Ban size={14} /> Забанить</MenuBtn>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
          {loading && <p className="py-4 text-center"><Loader2 size={15} className="inline animate-spin text-pearl/60" /></p>}
          {!loading && members.length === 0 && <p className="py-6 text-center tl-term text-[15px] tl-muted">Никого не найдено</p>}
          {!loading && members.length < total && (
            <div className="p-3 text-center">
              <button type="button" onClick={() => void load(members.length)} className="tl-btn ghost">Показать ещё</button>
            </div>
          )}
          {myRole === 'moderator' && (
            <div className="px-4 py-3 flex items-center gap-3">
              <span className="tl-term text-[14px] tl-muted flex-1">Вы модератор этого сообщества</span>
              <button type="button" className="tl-btn ghost" onClick={async () => {
                const ok = await dlg.confirm({ title: 'Сложить полномочия', message: 'Перестать быть модератором?', confirmText: 'Да', danger: true });
                if (ok && user) await run(() => removeCommunityModerator(communityId, user.id), 'Не удалось');
              }}><ShieldMinus size={14} /> Сложить полномочия</button>
            </div>
          )}
        </div>
      )}

      {view === 'bans' && (
        <div className="divide-y divide-[var(--line)]">
          {!bans && <p className="py-4 text-center"><Loader2 size={15} className="inline animate-spin text-pearl/60" /></p>}
          {bans && bans.length === 0 && <p className="py-6 text-center tl-term text-[15px] tl-muted">Банов нет</p>}
          {bans?.map((b) => (
            <div key={b.user_id} className="flex items-center gap-3 px-4 py-2.5">
              <img src={b.user?.profile?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${b.user_id}`} alt="" className="w-9 h-9 object-cover border border-[var(--line)]" />
              <div className="min-w-0 flex-1">
                <p className="tl-head text-[11px] text-white truncate">{b.user?.profile?.display_name || b.user?.username || `#${b.user_id}`}</p>
                <p className="tl-term text-[13px] text-pearl/55 truncate">
                  {new Date(b.created_at).toLocaleDateString('ru-RU')} · {b.banned_by?.profile?.display_name || b.banned_by?.username || 'модератор'}
                  {b.reason ? ` · ${b.reason}` : ''}
                </p>
              </div>
              <button type="button" className="tl-btn ghost" onClick={async () => {
                try { await unbanCommunityMember(communityId, b.user_id); loadBans(); }
                catch (e) { void fail('Не удалось снять бан', e); }
              }}>Снять бан</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function MenuBtn({ children, onClick, danger }: { children: React.ReactNode; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick}
      className={`w-full flex items-center gap-2.5 px-3 py-[7px] tl-term text-[15px] hover:bg-[rgb(var(--accent-rgb)/.16)] transition-colors text-left ${danger ? 'text-red-400/90' : 'text-pearl/85 hover:text-white'}`}>
      {children}
    </button>
  );
}
