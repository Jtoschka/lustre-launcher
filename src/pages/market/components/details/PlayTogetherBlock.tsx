import { useCallback, useEffect, useState } from 'react';
import { Check, Gamepad2, Loader2, MessageCircle, Send, Users, Zap } from 'lucide-react';
import api from '../../../../api';
import { sendGameInvite } from '../../../../api/gameInvite';
import { createGroup } from '../../../../api/groups';
import { useDialog } from '../../../../components/Dialogs';
import { apiErrorMessage } from '../../../../api/errors';
import { openChatWindow } from '../../../../utils/openChat';
import { proNick } from '../../../../utils/proNick';
import { formatPlaytime } from '../../../../utils/playtime';

// «Играть вместе» (сервер: controllers/play_together.go): кто из друзей сейчас в этой игре, кто
// готов поиграть и у кого она есть. «Готов играть» на час видят друзья с этой игрой; приглашение
// приходит другу в чат карточкой, с которой игру можно сразу поставить; «Собрать компанию» —
// групповой чат с выбранными друзьями, где можно начать общий звонок.

type Friend = {
  id: number; username: string; display_name: string; avatar_url: string; is_pro: boolean; nick_style: string;
  online: boolean; playing: boolean; ready_until?: string; in_library: boolean; playtime_ms: number;
};

export default function PlayTogetherBlock({ gameId, title }: { gameId: number; title: string }) {
  const dlg = useDialog();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [readyUntil, setReadyUntil] = useState<string | null>(null);
  const [busy, setBusy] = useState('');
  const [invited, setInvited] = useState<Set<number>>(new Set());
  const [picked, setPicked] = useState<Set<number>>(new Set());

  const load = useCallback(() => {
    api.get<{ friends: Friend[]; my_ready_until: string | null }>(`/games/${gameId}/together`)
      .then(({ data }) => { setFriends(data.friends || []); setReadyUntil(data.my_ready_until); })
      .catch(() => setFriends([]));
  }, [gameId]);
  useEffect(() => {
    load();
    const t = window.setInterval(load, 60_000);
    return () => window.clearInterval(t);
  }, [load]);

  const toggleReady = async () => {
    setBusy('ready');
    try {
      const { data } = await api.post(`/games/${gameId}/ready`, { on: !readyUntil });
      setReadyUntil(data.ready_until);
    } catch (e) {
      void dlg.alert({ title: 'Играть вместе', message: apiErrorMessage(e, 'Не получилось') });
    } finally {
      setBusy('');
    }
  };

  const invite = async (f: Friend) => {
    setBusy(`inv-${f.id}`);
    try {
      await sendGameInvite(f.id, gameId);
      setInvited((s) => new Set(s).add(f.id));
    } catch (e) {
      void dlg.alert({ title: 'Приглашение не отправлено', message: apiErrorMessage(e, 'Попробуйте позже') });
    } finally {
      setBusy('');
    }
  };

  const gather = async () => {
    if (!picked.size) return;
    setBusy('group');
    try {
      await createGroup({ name: `Играем в ${title}`.slice(0, 60), member_ids: [...picked] });
      for (const id of picked) void sendGameInvite(id, gameId).catch(() => {});
      setPicked(new Set());
      openChatWindow();
      void dlg.alert({ title: 'Компания собрана', message: 'Создан групповой чат, друзьям ушли приглашения. Откройте группу в чате и начните звонок.' });
    } catch (e) {
      void dlg.alert({ title: 'Не удалось собрать компанию', message: apiErrorMessage(e, 'Попробуйте позже') });
    } finally {
      setBusy('');
    }
  };

  if (friends === null) return null;
  const order = (f: Friend) => (f.playing ? 0 : f.ready_until ? 1 : f.online ? 2 : 3);
  const list = [...friends].sort((a, b) => order(a) - order(b) || b.playtime_ms - a.playtime_ms);

  return (
    <section className="tl-panel p-4">
      <h3 className="tl-head mb-3 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.2em] text-white">
        <Users size={14} className="text-accent" /> Играть вместе
      </h3>

      <button
        type="button"
        onClick={() => void toggleReady()}
        disabled={busy === 'ready'}
        className={`tl-btn block w-full justify-center ${readyUntil ? 'solid' : ''} disabled:opacity-50`}
        title="Друзья с этой игрой увидят, что вы ищете компанию (на час)"
      >
        {busy === 'ready' ? <Loader2 size={14} className="animate-spin" /> : <Zap size={14} />}
        {readyUntil ? `Готов играть до ${new Date(readyUntil).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}` : 'Готов играть'}
      </button>

      {!list.length ? (
        <p className="tl-term mt-3 text-[14px] leading-snug tl-muted">
          У друзей этой игры пока нет. Пригласите друга из списка друзей — ему придёт карточка, с которой игру можно сразу поставить.
        </p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2">
          {list.map((f) => {
            const nick = proNick({ is_pro: f.is_pro, nick_style: f.nick_style }, 'text-white');
            const status = f.playing ? 'играет сейчас' : f.ready_until ? 'готов играть' : f.online ? 'в сети' : f.playtime_ms ? `наиграно ${formatPlaytime(f.playtime_ms)}` : 'есть в библиотеке';
            return (
              <li key={f.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  aria-label={`Позвать ${f.display_name || f.username} в компанию`}
                  checked={picked.has(f.id)}
                  onChange={(e) => setPicked((s) => { const n = new Set(s); if (e.target.checked) n.add(f.id); else n.delete(f.id); return n; })}
                />
                <div className="relative shrink-0">
                  <img src={f.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${f.id}`} alt="" className="h-8 w-8 object-cover" />
                  {(f.online || f.playing) && (
                    <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-black ${f.playing ? 'bg-emerald-400' : f.ready_until ? 'bg-amber-300' : 'bg-sky-400'}`} />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-[13px] font-bold ${nick.className}`} style={nick.style}>{f.display_name || f.username}</p>
                  <p className={`truncate text-[12px] ${f.playing ? 'text-emerald-400' : f.ready_until ? 'text-amber-300' : 'tl-muted'}`}>
                    {f.playing && <Gamepad2 size={11} className="mr-1 inline" />}{status}
                  </p>
                </div>
                <button type="button" title="Написать" onClick={() => openChatWindow(f.id)} className="text-[var(--muted)] hover:text-white"><MessageCircle size={15} /></button>
                <button
                  type="button"
                  title={invited.has(f.id) ? 'Приглашение отправлено' : 'Позвать в игру'}
                  disabled={invited.has(f.id) || busy === `inv-${f.id}`}
                  onClick={() => void invite(f)}
                  className="text-[var(--muted)] hover:text-accent disabled:opacity-60"
                >
                  {busy === `inv-${f.id}` ? <Loader2 size={15} className="animate-spin" /> : invited.has(f.id) ? <Check size={15} className="text-emerald-400" /> : <Send size={15} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {picked.size > 0 && (
        <button type="button" onClick={() => void gather()} disabled={busy === 'group'} className="tl-btn solid mt-3 block w-full justify-center disabled:opacity-50">
          {busy === 'group' ? <Loader2 size={14} className="animate-spin" /> : <Users size={14} />} Собрать компанию ({picked.size})
        </button>
      )}
    </section>
  );
}
