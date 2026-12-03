import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import {
  Send, Trash2, Reply, Pencil, Pin, PinOff, SmilePlus, Paperclip, X, FileText, ArrowDown, Loader2, Lock,
} from 'lucide-react';
import { onChatEvent, ALL_REACTIONS, type ChatAttachment } from '../../api/chat';
import {
  getChannelMessages, sendChannelMessage, editChannelMessage, reactChannelMessage, pinChannelMessage,
  deleteChannelMessage, markChannelReadWS, uploadChannelAttachment, mergeChannelMessages, channelAuthorName,
  mentionsUser, CHANNEL_PAGE, type ChannelMessage,
} from '../../api/communityChannels';
import { getCommunityMembers, type CommunityMember } from '../../api/community';
import { clearChannelUnread, getVoiceState, setViewingChannel, type VoiceChannelInfo } from '../../api/voiceChannel';
import { useAuth } from '../../context/AuthContext';
import { canModerate } from '../../utils/roles';
import { RichText } from '../../pages/chat/components/ui';
import UserLink from '../UserLink';
import { useDialog } from '../Dialogs';
import { useVoice } from './useVoice';

const MAX_LENGTH = 4096;
/** Сообщения одного автора подряд в пределах 5 минут — без повторной шапки */
const GROUP_GAP_MS = 5 * 60 * 1000;

interface Props {
  communityId: number;
  channel: VoiceChannelInfo;
  ownerId: number;
  /** panel — узкая колонка у голосового канала, full — текстовый канал целиком */
  variant: 'panel' | 'full';
  /** Перейти к сообщению (из поиска или закрепов); nonce — чтобы повторный переход сработал */
  jump?: { id: number; nonce: number } | null;
  /** Вступить в сообщество (кнопка вместо поля ввода у не участника) */
  onJoin?: () => void;
}

type Pending = { file: File; progress: number; error?: string };

/**
 * Чат канала сообщества. История подгружается вверх по прокрутке; сообщения из WS сливаются
 * с загруженными по ID (ничего не теряется, если пришло во время загрузки). Ответы, правка,
 * реакции, закреп, вложения, упоминания @логин и отметка прочтения.
 */
export function ChannelChat({ communityId, channel, ownerId, variant, jump, onJoin }: Props) {
  const { user } = useAuth();
  const dlg = useDialog();
  const v = useVoice();
  const com = v.communities[communityId];
  const canWrite = !!com?.canJoin && (!channel.read_only || !!com?.canManage);
  const canManage = !!com?.canManage;
  const canDeleteAny = canManage || canModerate(user?.role);

  const [messages, setMessages] = useState<ChannelMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  /** Показан кусок истории не у конца (переход к старому сообщению): новые не дописываются */
  const [detached, setDetached] = useState(false);
  const [hasNewer, setHasNewer] = useState(false);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChannelMessage | null>(null);
  const [editing, setEditing] = useState<ChannelMessage | null>(null);
  const [pending, setPending] = useState<Pending[]>([]);
  const [picker, setPicker] = useState<number | null>(null);
  const [flash, setFlash] = useState<number | null>(null);
  const [viewer, setViewer] = useState<string | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const [dividerAfter, setDividerAfter] = useState(0);
  const [mention, setMention] = useState<{ q: string; list: CommunityMember[]; idx: number; loaded: boolean } | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stick = useRef(true);
  const lastRead = useRef(0);
  const restoreScroll = useRef<number | null>(null);
  const detachedRef = useRef(false);
  detachedRef.current = detached;

  // --- загрузка ---

  const loadLatest = useCallback(async () => {
    const list = await getChannelMessages(channel.id);
    setMessages((prev) => mergeChannelMessages(detachedRef.current ? [] : prev, list));
    setHasOlder(list.length >= CHANNEL_PAGE);
    setDetached(false);
    setHasNewer(false);
    stick.current = true;
  }, [channel.id]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setMessages([]);
    setError('');
    setReplyTo(null);
    setEditing(null);
    setDetached(false);
    stick.current = true;
    lastRead.current = 0;
    // где остановились: всё новее — под разделителем «Новые сообщения»
    setDividerAfter(getVoiceState().communities[communityId]?.unread[channel.id]?.lastReadId ?? 0);
    setViewingChannel(channel.id);

    // подписка до загрузки: пришедшее во время запроса сольётся, а не потеряется
    const off = onChatEvent((d: any) => {
      if (d.type === '__open') { if (alive && !detachedRef.current) void loadLatest().catch(() => {}); return; }
      if (d.channel_id !== channel.id) return;
      switch (d.type) {
        case 'voice.chat':
          if (!detachedRef.current) setMessages((prev) => mergeChannelMessages(prev, [d.message]));
          else setHasNewer(true);
          break;
        case 'channel.message.updated':
          setMessages((prev) => (prev.some((m) => m.ID === d.message.ID) ? mergeChannelMessages(prev, [d.message]) : prev));
          break;
        case 'channel.reactions':
          setMessages((prev) => prev.map((m) => (m.ID === d.message_id ? { ...m, reactions: d.reactions || [] } : m)));
          break;
        case 'voice.chat.deleted':
          setMessages((prev) => prev.filter((m) => m.ID !== d.message_id));
          break;
        case 'chat.rate_limited':
          setError(d.error || 'Слишком часто — подождите немного');
          break;
      }
    });

    loadLatest()
      .catch((e: any) => { if (alive) setError(e?.response?.data?.error || 'Не удалось загрузить сообщения'); })
      .finally(() => { if (alive) setLoading(false); });

    return () => { alive = false; off(); setViewingChannel(null); };
  }, [channel.id, communityId, loadLatest]);

  const loadOlder = async () => {
    if (loadingOlder || !hasOlder || !messages.length) return;
    setLoadingOlder(true);
    const box = listRef.current;
    restoreScroll.current = box ? box.scrollHeight - box.scrollTop : null;
    try {
      const list = await getChannelMessages(channel.id, { beforeId: messages[0].ID });
      setMessages((prev) => mergeChannelMessages(prev, list));
      setHasOlder(list.length >= CHANNEL_PAGE);
    } catch {
      restoreScroll.current = null;
    } finally {
      setLoadingOlder(false);
    }
  };

  const loadNewer = async () => {
    if (!detached || !messages.length) return;
    const list = await getChannelMessages(channel.id, { afterId: messages[messages.length - 1].ID });
    setMessages((prev) => mergeChannelMessages(prev, list));
    if (list.length < CHANNEL_PAGE) { setDetached(false); setHasNewer(false); }
  };

  // переход к сообщению: если его нет среди загруженных — грузим кусок вокруг
  useEffect(() => {
    if (!jump) return;
    const target = jump.id;
    const show = () => {
      setFlash(target);
      requestAnimationFrame(() => document.getElementById(`chmsg-${target}`)?.scrollIntoView({ block: 'center' }));
      setTimeout(() => setFlash((f) => (f === target ? null : f)), 2000);
    };
    if (messages.some((m) => m.ID === target)) { stick.current = false; show(); return; }
    let alive = true;
    void Promise.all([
      getChannelMessages(channel.id, { beforeId: target + 1, limit: 25 }),
      getChannelMessages(channel.id, { afterId: target, limit: 25 }),
    ]).then(([before, after]) => {
      if (!alive) return;
      stick.current = false;
      setMessages(mergeChannelMessages([], [...before, ...after]));
      setHasOlder(before.length >= 25);
      const isTail = after.length < 25;
      setDetached(!isTail);
      setHasNewer(!isTail);
      show();
    }).catch(() => setError('Не удалось открыть сообщение'));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [jump?.nonce]);

  // прокрутка: к низу при новых сообщениях; на месте при подгрузке старых
  useLayoutEffect(() => {
    const box = listRef.current;
    if (!box) return;
    if (restoreScroll.current != null) {
      box.scrollTop = box.scrollHeight - restoreScroll.current;
      restoreScroll.current = null;
    } else if (stick.current) {
      box.scrollTop = box.scrollHeight;
    }
  }, [messages]);

  // --- прочтение ---

  const markRead = useCallback(() => {
    if (!com?.canJoin || detached || !stick.current || !document.hasFocus()) return;
    const last = messages[messages.length - 1];
    if (!last || last.ID <= lastRead.current) return;
    lastRead.current = last.ID;
    markChannelReadWS(channel.id, last.ID);
    clearChannelUnread(communityId, channel.id, last.ID);
  }, [com?.canJoin, detached, messages, channel.id, communityId]);

  useEffect(() => { markRead(); }, [markRead]);
  useEffect(() => {
    window.addEventListener('focus', markRead);
    return () => window.removeEventListener('focus', markRead);
  }, [markRead]);

  const onScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const b = e.currentTarget;
    const bottom = b.scrollHeight - b.scrollTop - b.clientHeight < 60;
    stick.current = bottom;
    setAtBottom(bottom);
    if (b.scrollTop < 80) void loadOlder();
    if (bottom) {
      if (detached) void loadNewer();
      else markRead();
    }
  };

  // --- отправка ---

  const sendFiles = async (files: File[], caption: string) => {
    const items = files.map((file) => ({ file, progress: 0 }));
    setPending((p) => [...p, ...items]);
    let first = true;
    for (const item of items) {
      try {
        const att: ChatAttachment = await uploadChannelAttachment(item.file, channel.id, (pr) =>
          setPending((p) => p.map((x) => (x.file === item.file ? { ...x, progress: pr } : x))));
        sendChannelMessage(channel.id, first ? caption : '', { attachment: att, replyToId: first ? replyTo?.ID : undefined });
        first = false;
        setPending((p) => p.filter((x) => x.file !== item.file));
      } catch (e: any) {
        const msg = e?.response?.data?.error || 'Не удалось загрузить файл';
        setPending((p) => p.map((x) => (x.file === item.file ? { ...x, error: msg } : x)));
        setTimeout(() => setPending((p) => p.filter((x) => x.file !== item.file)), 5000);
      }
    }
  };

  const submit = () => {
    const content = text.trim();
    if (editing) {
      if (content && content !== editing.content) editChannelMessage(editing.ID, content);
      setEditing(null);
      setText('');
      return;
    }
    if (!content) return;
    if (!sendChannelMessage(channel.id, content, { replyToId: replyTo?.ID })) {
      setError('Нет соединения с сервером');
      return;
    }
    setText('');
    setReplyTo(null);
    setError('');
    stick.current = true;
    if (detached) void loadLatest();
  };

  const onFiles = (list: FileList | File[] | null) => {
    const files = Array.from(list || []);
    if (!files.length || !canWrite) return;
    const caption = text.trim();
    setText('');
    setReplyTo(null);
    stick.current = true;
    void sendFiles(files, caption);
  };

  const remove = async (m: ChannelMessage) => {
    const ok = await dlg.confirm({ title: 'Удалить сообщение', message: 'Сообщение удалится у всех.', confirmText: 'Удалить', danger: true });
    if (!ok) return;
    deleteChannelMessage(m.ID).catch((e: any) => setError(e?.response?.data?.error || 'Не удалось удалить сообщение'));
  };

  const startEdit = (m: ChannelMessage) => {
    setReplyTo(null);
    setEditing(m);
    setText(m.content);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  // --- упоминания: подсказка логинов участников ---

  useEffect(() => {
    if (!mention || mention.loaded) return;
    const q = mention.q;
    let alive = true;
    const t = setTimeout(() => {
      getCommunityMembers(communityId, { q, limit: 6 })
        .then((r) => r.members.filter((x) => x.user_id !== user?.id))
        .catch(() => [] as CommunityMember[])
        .then((list) => { if (alive) setMention((cur) => (cur && cur.q === q ? { ...cur, list, idx: 0, loaded: true } : cur)); });
    }, 180);
    return () => { alive = false; clearTimeout(t); };
  }, [mention, communityId, user?.id]);

  const onTextChange = (value: string, caret: number) => {
    setText(value);
    const m = /(?:^|\s)@([A-Za-z0-9_.-]{0,32})$/.exec(value.slice(0, caret));
    setMention(m ? (cur) => (cur && cur.q === m[1] ? cur : { q: m[1], list: [], idx: 0, loaded: false }) : null);
  };

  const pickMention = (u: CommunityMember) => {
    const el = inputRef.current;
    const caret = el?.selectionStart ?? text.length;
    const before = text.slice(0, caret).replace(/@([A-Za-z0-9_.-]{0,32})$/, `@${u.username} `);
    setText(before + text.slice(caret));
    setMention(null);
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(before.length, before.length); });
  };

  // --- рендер ---

  const wide = variant === 'full';
  const lastReadAtOpen = dividerAfter;
  const firstUnread = lastReadAtOpen > 0 ? messages.find((m) => m.ID > lastReadAtOpen && m.author_id !== user?.id)?.ID : undefined;

  const rows: ReactNode[] = [];
  let prev: ChannelMessage | null = null;
  for (const m of messages) {
    const d = new Date(m.CreatedAt);
    const newDay = !prev || new Date(prev.CreatedAt).toDateString() !== d.toDateString();
    if (newDay) {
      rows.push(
        <div key={`d-${m.ID}`} className="flex items-center gap-3 py-1">
          <span className="h-px flex-1 bg-[var(--line)]" />
          <span className="tl-term text-[13px] text-pearl/55">{d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: d.getFullYear() !== new Date().getFullYear() ? 'numeric' : undefined })}</span>
          <span className="h-px flex-1 bg-[var(--line)]" />
        </div>,
      );
    }
    if (m.ID === firstUnread) {
      rows.push(
        <div key={`u-${m.ID}`} className="flex items-center gap-3 py-1">
          <span className="h-px flex-1 bg-[#ff5b8a]/70" />
          <span className="tl-head text-[9px] uppercase tracking-[0.16em] text-[#ff5b8a]">Новые сообщения</span>
          <span className="h-px flex-1 bg-[#ff5b8a]/70" />
        </div>,
      );
    }
    const grouped = !!prev && !newDay && prev.author_id === m.author_id && !m.reply_to
      && d.getTime() - new Date(prev.CreatedAt).getTime() < GROUP_GAP_MS && m.ID !== firstUnread;
    rows.push(
      <MessageRow
        key={m.ID}
        m={m}
        grouped={grouped}
        wide={wide}
        mine={m.author_id === user?.id}
        isOwner={m.author_id === ownerId}
        mentionsMe={mentionsUser(m.content, user?.username)}
        flash={flash === m.ID}
        canReact={!!com?.canJoin}
        canReply={canWrite}
        canPin={canManage}
        canDelete={m.author_id === user?.id || canDeleteAny}
        pickerOpen={picker === m.ID}
        onPicker={(open) => setPicker(open ? m.ID : null)}
        onReact={(e) => { reactChannelMessage(m.ID, e); setPicker(null); }}
        onReply={() => { setEditing(null); setReplyTo(m); requestAnimationFrame(() => inputRef.current?.focus()); }}
        onEdit={() => startEdit(m)}
        onPin={() => pinChannelMessage(m.ID, !m.pinned_at)}
        onDelete={() => void remove(m)}
        onJumpReply={(id) => {
          if (messages.some((x) => x.ID === id)) {
            stick.current = false;
            setFlash(id);
            document.getElementById(`chmsg-${id}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
            setTimeout(() => setFlash((f) => (f === id ? null : f)), 1800);
          }
        }}
        onOpenImage={setViewer}
        myId={user?.id}
      />,
    );
    prev = m;
  }

  return (
    <div
      className="relative flex flex-col min-h-0 h-full"
      onDragOver={(e) => { if (canWrite && e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={(e) => { if (!canWrite) return; e.preventDefault(); onFiles(e.dataTransfer.files); }}
    >
      <div ref={listRef} onScroll={onScroll} className={`flex-1 min-h-0 overflow-y-auto custom-scrollbar ${wide ? 'px-5' : 'px-3'} py-2`}>
        {loadingOlder && <p className="py-2 text-center"><Loader2 size={14} className="inline animate-spin text-pearl/60" /></p>}
        {!loading && !hasOlder && messages.length > 0 && (
          <p className="tl-term text-[14px] tl-muted text-center py-3">
            {channel.kind === 'text' ? `Начало канала #${channel.name}` : 'Начало чата канала'}
          </p>
        )}
        {loading && <p className="tl-term text-[15px] tl-muted text-center py-6">Загрузка…</p>}
        {!loading && messages.length === 0 && (
          <p className="tl-term text-[15px] tl-muted text-center py-6">Сообщений пока нет{canWrite ? ' — напишите первым' : ''}</p>
        )}
        {rows}
      </div>

      {(detached || (!atBottom && messages.length > 0)) && (
        <button
          type="button"
          onClick={() => {
            if (detached) { void loadLatest(); return; }
            stick.current = true;
            const box = listRef.current;
            if (box) box.scrollTop = box.scrollHeight;
          }}
          className="absolute right-4 bottom-[76px] z-10 flex items-center gap-1.5 px-2.5 h-7 bg-[#0d0a14] border border-[var(--line-2)] tl-term text-[14px] text-pearl/85 hover:text-white"
        >
          <ArrowDown size={13} /> {hasNewer || detached ? 'К новым сообщениям' : 'Вниз'}
        </button>
      )}

      {pending.length > 0 && (
        <div className="px-3 py-1.5 border-t border-[var(--line)] space-y-1">
          {pending.map((p, i) => (
            <div key={i} className="flex items-center gap-2 tl-term text-[14px] text-pearl/75">
              <Paperclip size={12} className="shrink-0" />
              <span className="truncate flex-1">{p.file.name}</span>
              <span className={p.error ? 'text-[#ff5b8a]' : 'tl-num text-[10px]'}>{p.error || `${p.progress}%`}</span>
            </div>
          ))}
        </div>
      )}

      {error && (
        <p className="flex items-center gap-2 px-3 py-1.5 tl-term text-[14px] text-[#ff5b8a] border-t border-[var(--line)]">
          <span className="flex-1">{error}</span>
          <button type="button" onClick={() => setError('')} aria-label="Скрыть"><X size={12} /></button>
        </p>
      )}

      {(replyTo || editing) && (
        <div className="flex items-center gap-2 px-3 py-1.5 border-t border-[var(--line)] bg-white/[0.02]">
          {editing ? <Pencil size={13} className="text-accent shrink-0" /> : <Reply size={13} className="text-accent shrink-0" />}
          <span className="tl-term text-[14px] text-pearl/75 truncate flex-1">
            {editing ? 'Редактирование' : `Ответ ${channelAuthorName(replyTo!)}`}: {(editing || replyTo)!.content || 'вложение'}
          </span>
          <button type="button" onClick={() => { setReplyTo(null); if (editing) { setEditing(null); setText(''); } }} aria-label="Отменить" className="text-pearl/70 hover:text-white">
            <X size={13} />
          </button>
        </div>
      )}

      {mention && mention.list.length > 0 && (
        <div className="mx-2 mb-1 border border-[var(--line-2)] bg-[#0d0a14]">
          {mention.list.map((u, i) => (
            <button
              key={u.user_id}
              type="button"
              onMouseDown={(e) => { e.preventDefault(); pickMention(u); }}
              className={`w-full flex items-center gap-2 px-2 h-8 text-left ${i === mention.idx ? 'bg-[rgb(var(--accent-rgb)/.16)]' : 'hover:bg-white/[0.04]'}`}
            >
              <img src={u.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${u.user_id}`} alt="" className="w-5 h-5 object-cover" />
              <span className="tl-term text-[15px] text-white truncate">{u.display_name || u.username}</span>
              <span className="tl-term text-[13px] text-pearl/55 truncate">@{u.username}</span>
            </button>
          ))}
        </div>
      )}

      {canWrite ? (
        <div className="flex items-end gap-2 p-2 border-t border-[var(--line)] shrink-0">
          <button type="button" onClick={() => fileRef.current?.click()} disabled={!!editing} title="Прикрепить файл" aria-label="Прикрепить файл" className="tl-btn ghost !px-2 shrink-0 disabled:opacity-40">
            <Paperclip size={14} />
          </button>
          <input ref={fileRef} type="file" multiple hidden onChange={(e) => { onFiles(e.target.files); e.target.value = ''; }} />
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => onTextChange(e.target.value, e.target.selectionStart ?? e.target.value.length)}
            onPaste={(e) => { if (e.clipboardData.files.length && !editing) { e.preventDefault(); onFiles(e.clipboardData.files); } }}
            onKeyDown={(e) => {
              if (mention && mention.list.length) {
                if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                  e.preventDefault();
                  const n = mention.list.length;
                  setMention({ ...mention, idx: (mention.idx + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
                  return;
                }
                if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(mention.list[mention.idx]); return; }
                if (e.key === 'Escape') { setMention(null); return; }
              }
              if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); return; }
              if (e.key === 'Escape' && (editing || replyTo)) { setReplyTo(null); if (editing) { setEditing(null); setText(''); } return; }
              // стрелка вверх в пустом поле — править своё последнее сообщение
              if (e.key === 'ArrowUp' && !text) {
                const mine = [...messages].reverse().find((m) => m.author_id === user?.id);
                if (mine) { e.preventDefault(); startEdit(mine); }
              }
            }}
            rows={1}
            maxLength={MAX_LENGTH}
            placeholder={channel.kind === 'text' ? `Написать в #${channel.name}` : 'Написать в канал…'}
            aria-label="Сообщение в канал"
            className="tl-field resize-none flex-1 min-w-0 max-h-32"
          />
          <button type="button" onClick={submit} disabled={!text.trim()} title="Отправить" aria-label="Отправить" className="tl-btn solid !px-2.5 shrink-0">
            <Send size={14} />
          </button>
        </div>
      ) : (
        <div className="flex items-center justify-center gap-2 p-3 border-t border-[var(--line)] tl-term text-[14px] tl-muted shrink-0">
          {com?.canJoin ? (
            <><Lock size={13} /> В этом канале пишут только владелец и модераторы</>
          ) : onJoin ? (
            <>Вступите в сообщество, чтобы писать <button type="button" onClick={onJoin} className="tl-btn solid !h-7 !px-2.5">Вступить</button></>
          ) : 'Вступите в сообщество, чтобы писать'}
        </div>
      )}

      {viewer && (
        <div className="fixed inset-0 z-[120] bg-black/85 flex items-center justify-center p-8" onClick={() => setViewer(null)}>
          <img src={viewer} alt="" className="max-w-full max-h-full object-contain" />
          <button type="button" aria-label="Закрыть" className="absolute top-4 right-4 text-white/80 hover:text-white"><X size={22} /></button>
        </div>
      )}
    </div>
  );
}

function formatSize(n?: number) {
  if (!n) return '';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} КБ`;
  return `${(n / 1024 / 1024).toFixed(1)} МБ`;
}

/** Текст с подсветкой упоминаний @логин */
function MessageText({ text }: { text: string }) {
  const parts = text.split(/((?:^|(?<=\s))@[A-Za-z0-9_.-]{3,32})/g);
  return (
    <>
      {parts.map((p, i) => (p.startsWith('@') && /^@[A-Za-z0-9_.-]{3,32}$/.test(p)
        ? <span key={i} className="px-0.5 bg-[rgb(var(--accent-rgb)/.18)] text-accent">{p}</span>
        : <RichText key={i} text={p} />))}
    </>
  );
}

function MessageRow({
  m, grouped, wide, mine, isOwner, mentionsMe, flash, canReact, canReply, canPin, canDelete, pickerOpen, myId,
  onPicker, onReact, onReply, onEdit, onPin, onDelete, onJumpReply, onOpenImage,
}: {
  m: ChannelMessage; grouped: boolean; wide: boolean; mine: boolean; isOwner: boolean; mentionsMe: boolean; flash: boolean;
  canReact: boolean; canReply: boolean; canPin: boolean; canDelete: boolean; pickerOpen: boolean; myId?: number;
  onPicker: (open: boolean) => void; onReact: (emoji: string) => void; onReply: () => void; onEdit: () => void;
  onPin: () => void; onDelete: () => void; onJumpReply: (id: number) => void; onOpenImage: (url: string) => void;
}) {
  const name = channelAuthorName(m);
  const time = new Date(m.CreatedAt);
  const avatar = m.author?.profile?.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.author_id}`;
  const act = 'p-1 text-pearl/70 hover:text-accent';
  return (
    <div
      id={`chmsg-${m.ID}`}
      className={`group/msg relative flex gap-2.5 min-w-0 ${grouped ? 'mt-0.5' : 'mt-3'} px-1 -mx-1 transition-colors ${
        flash ? 'bg-[rgb(var(--accent-rgb)/.16)]' : mentionsMe ? 'bg-amber-400/[0.07] border-l-2 border-amber-300/70' : 'hover:bg-white/[0.025]'
      }`}
    >
      <div className={`${wide ? 'w-9' : 'w-7'} shrink-0`}>
        {!grouped && (
          <UserLink username={m.author?.username} hoverCard={false}>
            <img src={avatar} alt="" className={`${wide ? 'w-9 h-9' : 'w-7 h-7'} object-cover border border-[var(--line)]`} />
          </UserLink>
        )}
      </div>
      <div className="min-w-0 flex-1">
        {!grouped && (
          <div className="flex items-baseline gap-2">
            <UserLink username={m.author?.username} displayName={m.author?.profile?.display_name} avatarUrl={m.author?.profile?.avatar_url} className={`tl-head ${wide ? 'text-[11px]' : 'text-[10px]'} text-white truncate`}>{name}</UserLink>
            {isOwner && <span className="tl-head text-[8px] uppercase tracking-[0.12em] px-1 border border-amber-300/50 text-amber-200/90">владелец</span>}
            <span className="tl-term text-[13px] text-pearl/60 shrink-0" title={time.toLocaleString('ru-RU')}>
              {time.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
            </span>
          </div>
        )}
        {m.reply_to && (
          <button
            type="button"
            onClick={() => onJumpReply(m.reply_to!.id)}
            className="flex items-center gap-1.5 max-w-full mb-0.5 pl-2 border-l-2 border-[var(--line-2)] text-left tl-term text-[13px] text-pearl/60 hover:text-pearl"
          >
            <Reply size={11} className="shrink-0" />
            {m.reply_to.deleted ? <i>Сообщение удалено</i> : (
              <span className="truncate"><b className="text-pearl/80 font-normal">{m.reply_to.author_name}</b>: {m.reply_to.content || 'вложение'}</span>
            )}
          </button>
        )}
        {m.content && (
          <div className={`tl-term ${wide ? 'text-[16px]' : 'text-[15px]'} leading-snug text-pearl/90 whitespace-pre-wrap break-words`}>
            <MessageText text={m.content} />
            {m.edited_at && <span className="ml-1.5 tl-term text-[12px] text-pearl/45" title={new Date(m.edited_at).toLocaleString('ru-RU')}>(изм.)</span>}
          </div>
        )}
        {m.attachment_url && m.attachment_kind === 'image' && (
          <button type="button" onClick={() => onOpenImage(m.attachment_url!)} className="block mt-1">
            <img src={m.attachment_url} alt={m.attachment_name || ''} className={`${wide ? 'max-h-80 max-w-[420px]' : 'max-h-48 max-w-full'} object-contain border border-[var(--line)]`} />
          </button>
        )}
        {m.attachment_url && m.attachment_kind === 'video' && (
          <video src={m.attachment_url} controls preload="metadata" className={`mt-1 ${wide ? 'max-h-80 max-w-[480px]' : 'max-h-48 max-w-full'} border border-[var(--line)]`} />
        )}
        {m.attachment_url && m.attachment_kind === 'file' && (
          <a href={m.attachment_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-2 px-2.5 py-1.5 border border-[var(--line)] hover:border-[var(--line-2)] max-w-full">
            <FileText size={16} className="text-accent shrink-0" />
            <span className="tl-term text-[15px] text-pearl/90 truncate">{m.attachment_name || 'Файл'}</span>
            <span className="tl-term text-[13px] text-pearl/55 shrink-0">{formatSize(m.attachment_size)}</span>
          </a>
        )}
        {!m.content && m.edited_at && <span className="tl-term text-[12px] text-pearl/45">(изм.)</span>}
        {m.pinned_at && (
          <span className="inline-flex items-center gap-1 mt-0.5 tl-term text-[12px] text-amber-200/80"><Pin size={10} /> закреплено</span>
        )}
        {!!m.reactions?.length && (
          <div className="flex flex-wrap gap-1 mt-1">
            {m.reactions.map((r) => {
              const mineR = !!myId && r.user_ids.includes(myId);
              return (
                <button
                  key={r.emoji}
                  type="button"
                  disabled={!canReact}
                  onClick={() => onReact(r.emoji)}
                  className={`flex items-center gap-1 px-1.5 h-6 border text-[13px] ${mineR ? 'border-accent bg-[rgb(var(--accent-rgb)/.14)]' : 'border-[var(--line)] hover:border-[var(--line-2)]'}`}
                >
                  <span>{r.emoji}</span><span className="tl-num text-[10px] text-pearl/80">{r.count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      <div className={`absolute right-1 -top-3 ${pickerOpen ? 'flex' : 'hidden group-hover/msg:flex'} items-center bg-[#0d0a14] border border-[var(--line)] shadow-[0_4px_14px_rgba(0,0,0,.5)]`}>
        {canReact && <button type="button" className={act} title="Реакция" aria-label="Реакция" onClick={() => onPicker(!pickerOpen)}><SmilePlus size={13} /></button>}
        {canReply && <button type="button" className={act} title="Ответить" aria-label="Ответить" onClick={onReply}><Reply size={13} /></button>}
        {mine && <button type="button" className={act} title="Изменить" aria-label="Изменить" onClick={onEdit}><Pencil size={13} /></button>}
        {canPin && (
          <button type="button" className={act} title={m.pinned_at ? 'Открепить' : 'Закрепить'} aria-label={m.pinned_at ? 'Открепить' : 'Закрепить'} onClick={onPin}>
            {m.pinned_at ? <PinOff size={13} /> : <Pin size={13} />}
          </button>
        )}
        {canDelete && <button type="button" className={`${act} hover:!text-[#ff5b8a]`} title="Удалить" aria-label="Удалить" onClick={onDelete}><Trash2 size={13} /></button>}
      </div>
      {pickerOpen && (
        <div className="absolute right-1 top-5 z-20 grid grid-cols-8 gap-0.5 p-1.5 bg-[#0d0a14] border border-[var(--line-2)] shadow-[0_8px_28px_rgba(0,0,0,.6)]" onMouseLeave={() => onPicker(false)}>
          {ALL_REACTIONS.map((e) => (
            <button key={e} type="button" onClick={() => onReact(e)} className="w-7 h-7 text-[16px] hover:bg-white/[0.08]">{e}</button>
          ))}
        </div>
      )}
    </div>
  );
}
