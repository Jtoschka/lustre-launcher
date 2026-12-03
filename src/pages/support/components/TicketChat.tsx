import { useState, type ReactNode, type RefObject } from 'react';
import {
  IconCheck, IconChevronLeft, IconHeadset, IconLoader2, IconPencil, IconTrash, IconX,
} from '@tabler/icons-react';
import { SupportComposer } from './SupportComposer';
import type { SupportMessage, SupportTicket } from '../../../api/support';
import { ticketStatusStyles, CATEGORY_LABEL, MessageAvatar } from '../ui';
import { MessageContent } from './MessageContent';
import UserLink from '../../../components/UserLink';

interface TicketChatProps {
  ticket: SupportTicket | null;
  loading: boolean;
  isStaff: boolean;
  currentUserId?: number;
  backLabel: string;
  onBack: () => void;
  draft: string;
  onDraftChange: (v: string) => void;
  /** Отправка: метки вложений дописываются к тексту; true — отправлено */
  onSend: (tokens: string[]) => Promise<boolean> | void;
  busy: boolean;
  onClose?: () => void;
  statusActions?: ReactNode;
  bottomRef: RefObject<HTMLDivElement | null>;
  /** Поддержка правит свой ответ; true — сохранено */
  onEditMessage?: (id: number, content: string) => Promise<boolean>;
  /** Поддержка удаляет свой ответ */
  onDeleteMessage?: (id: number) => void;
}

/** Хронология (created_at, id) — не полагаемся на порядок из ответа сервера. */
function sortedMessages(list?: SupportMessage[]): SupportMessage[] {
  return [...(list || [])].sort((a, b) => {
    const t = new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
    return t !== 0 ? t : a.id - b.id;
  });
}

const HINT = 'Enter — отправить · Shift+Enter — новая строка · картинки до 5 МБ, файлы до 10 МБ';

const fmtTime = (iso: string) => new Date(iso).toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

function MessageRow({ m, isStaff, canManage, onEdit, onDelete }: {
  m: SupportMessage;
  isStaff: boolean;
  canManage: boolean;
  onEdit?: (id: number, content: string) => Promise<boolean>;
  onDelete?: (id: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(m.content);
  const [saving, setSaving] = useState(false);
  const mine = isStaff ? m.is_staff : !m.is_staff;
  const authorName = m.author?.profile?.display_name || m.author?.username || (m.is_staff ? 'Поддержка' : (isStaff ? 'Пользователь' : 'Вы'));

  const startEdit = () => { setText(m.content); setEditing(true); };
  const save = async () => {
    const next = text.trim();
    if (!onEdit || !next || saving) return;
    if (next === m.content.trim()) { setEditing(false); return; }
    setSaving(true);
    const ok = await onEdit(m.id, next);
    setSaving(false);
    if (ok) setEditing(false);
  };

  return (
    <div className={`group/msg flex gap-3 ${mine ? 'flex-row-reverse' : ''}`}>
      {m.is_staff ? (
        <MessageAvatar isStaff />
      ) : (
        <UserLink username={m.author?.username} hoverCard={false} className="shrink-0">
          <MessageAvatar author={m.author} isStaff={false} />
        </UserLink>
      )}
      <div className={`max-w-[75%] flex flex-col ${mine ? 'items-end text-right' : ''} ${editing ? 'w-[75%]' : ''}`}>
        <div className="flex items-center gap-2 mb-1" style={{ flexDirection: mine ? 'row-reverse' : 'row' }}>
          <span className={`tl-head text-[10px] font-bold uppercase tracking-[0.14em] ${m.is_staff ? 'text-violet' : 'text-[var(--muted)]'}`}>
            {m.is_staff ? 'Поддержка' : <UserLink username={m.author?.username} displayName={m.author?.profile?.display_name} avatarUrl={m.author?.profile?.avatar_url} className="hover:text-white">{authorName}</UserLink>}
          </span>
          <span className="tl-term text-[14px] text-[var(--muted-2)]">
            {fmtTime(m.created_at)}
            {m.edited_at && <span title={`Изменено ${fmtTime(m.edited_at)}`}> · изменено</span>}
          </span>
          {canManage && !editing && (
            <span className="flex items-center gap-1 opacity-0 group-hover/msg:opacity-100 focus-within:opacity-100 transition-opacity">
              <button type="button" onClick={startEdit} title="Изменить" aria-label="Изменить сообщение" className="p-1 text-[var(--muted)] hover:text-white">
                <IconPencil size={13} />
              </button>
              <button type="button" onClick={() => onDelete?.(m.id)} title="Удалить" aria-label="Удалить сообщение" className="p-1 text-[var(--muted)] hover:text-red-400">
                <IconTrash size={13} />
              </button>
            </span>
          )}
        </div>
        {editing ? (
          <div className="w-full text-left">
            <textarea
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void save(); }
                if (e.key === 'Escape') { e.preventDefault(); setEditing(false); }
              }}
              rows={Math.min(8, Math.max(2, text.split('\n').length))}
              className="w-full tl-field resize-none"
            />
            <div className="flex items-center justify-end gap-2 mt-2">
              <span className="tl-head text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--muted-2)] mr-auto">Enter — сохранить · Esc — отмена</span>
              <button type="button" onClick={() => setEditing(false)} className="tl-btn ghost" disabled={saving}>
                <IconX size={14} /> Отмена
              </button>
              <button type="button" onClick={() => void save()} className="tl-btn solid" disabled={saving || !text.trim()}>
                {saving ? <IconLoader2 size={14} className="animate-spin" /> : <IconCheck size={14} />} Сохранить
              </button>
            </div>
          </div>
        ) : (
          <div className={`tl-wrap px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap text-left border ${
            m.is_staff
              ? 'bg-[rgb(var(--violet-rgb)/.07)] border-[rgba(131,56,236,.4)] text-pearl/80'
              : 'bg-[rgb(var(--accent-rgb)/.03)] border-[var(--line-2)] text-pearl/80'
          }`}>
            <MessageContent text={m.content} />
          </div>
        )}
      </div>
    </div>
  );
}

export const TicketChat = ({
  ticket, loading, isStaff, currentUserId, backLabel, onBack,
  draft, onDraftChange, onSend, busy, onClose, statusActions, bottomRef,
  onEditMessage, onDeleteMessage,
}: TicketChatProps) => (
  <div className="h-full flex flex-col max-w-3xl mx-auto p-8 text-left">
    <div className="shrink-0">
      <button
        onClick={onBack}
        className="tl-btn ghost mb-4 group"
      >
        <IconChevronLeft size={14} className="group-hover:-translate-x-1 transition-transform" /> {backLabel}
      </button>

      {loading || !ticket ? (
        <div className="h-40 flex items-center justify-center"><IconLoader2 className="animate-spin text-accent" size={32} /></div>
      ) : (
        <>
          {isStaff ? (
            <div className="tl-panel p-5 flex items-center gap-4">
              <span className="w-11 h-11 border border-[rgba(131,56,236,.4)] bg-[rgb(var(--violet-rgb)/.10)] flex items-center justify-center text-violet shrink-0">
                <IconHeadset size={22} />
              </span>
              <div className="flex-1 min-w-0">
                <h1 className="tl-head text-[13px] font-bold uppercase tracking-[0.1em] text-white truncate">{ticket.subject}</h1>
                <p className="tl-term text-[15px] text-[var(--muted)] mt-0.5">
                  <UserLink username={ticket.author?.username} displayName={ticket.author?.profile?.display_name} avatarUrl={ticket.author?.profile?.avatar_url} className="text-pearl/85 hover:text-white">
                    {ticket.author?.profile?.display_name || ticket.author?.username}
                  </UserLink> · {ticket.email || 'без email'}
                  {' · '}{CATEGORY_LABEL[ticket.category] || 'Другое'}
                  {ticket.priority === 'high' && <span className="text-[#ff5b8a]"> · высокий приоритет</span>}
                </p>
              </div>
              <span className={`${(ticketStatusStyles[ticket.status] || ticketStatusStyles.open).chip} shrink-0`}>
                {(ticketStatusStyles[ticket.status] || ticketStatusStyles.open).label}
              </span>
            </div>
          ) : (
            <div className="tl-panel p-5 flex items-center gap-4">
              <span className="w-11 h-11 border border-[var(--line)] bg-[rgb(var(--accent-rgb)/.08)] flex items-center justify-center text-accent shrink-0">
                <IconHeadset size={22} />
              </span>
              <div className="flex-1 min-w-0">
                <h1 className="tl-head text-[13px] font-bold uppercase tracking-[0.1em] text-white truncate">{ticket.subject}</h1>
                <p className="tl-term text-[15px] text-[var(--muted)] mt-0.5">Личный диалог с поддержкой Lustre</p>
              </div>
              <span className={`${(ticketStatusStyles[ticket.status] || ticketStatusStyles.open).chip} shrink-0`}>
                {(ticketStatusStyles[ticket.status] || ticketStatusStyles.open).label}
              </span>
            </div>
          )}
          {statusActions}
        </>
      )}
    </div>

    {!loading && ticket && (
      <>
        <div className="flex-1 overflow-y-auto custom-scrollbar my-5 space-y-3 pr-1">
          {sortedMessages(ticket.messages).map((m) => (
            <MessageRow
              key={m.id}
              m={m}
              isStaff={isStaff}
              canManage={!!onEditMessage && isStaff && m.is_staff && !!currentUserId && m.user_id === currentUserId}
              onEdit={onEditMessage}
              onDelete={onDeleteMessage}
            />
          ))}
          <div ref={bottomRef} />
        </div>

        <div className="shrink-0">
          {isStaff ? (
            <SupportComposer
              key={ticket.id}
              ticketId={ticket.id}
              draft={draft}
              onDraftChange={onDraftChange}
              onSend={onSend}
              busy={busy}
              placeholder="Ответить пользователю... (Ctrl+V — вставить скриншот или файл)"
              footer={<p className="tl-head text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--muted-2)] mt-2">{HINT}</p>}
            />
          ) : ticket.status === 'closed' ? (
            <div className="tl-panel p-4 text-center">
              <span className="tl-chip warn">Обращение закрыто</span>
            </div>
          ) : (
            <SupportComposer
              key={ticket.id}
              ticketId={ticket.id}
              draft={draft}
              onDraftChange={onDraftChange}
              onSend={onSend}
              busy={busy}
              placeholder="Написать в поддержку... (Ctrl+V — вставить скриншот или файл)"
              footer={(
                <div className="flex items-center justify-between gap-3 mt-2 flex-wrap">
                  <p className="tl-head text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--muted-2)]">{HINT}</p>
                  <button onClick={onClose} className="tl-btn danger">Закрыть обращение</button>
                </div>
              )}
            />
          )}
        </div>
      </>
    )}
  </div>
);
