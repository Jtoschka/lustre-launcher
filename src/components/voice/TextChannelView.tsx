import { useEffect, useRef, useState } from 'react';
import { Hash, Pin, Search, X, Loader2, Lock } from 'lucide-react';
import {
  getChannelPins, searchCommunityMessages, channelAuthorName, type ChannelMessage,
} from '../../api/communityChannels';
import type { VoiceChannelInfo } from '../../api/voiceChannel';
import { ChannelChat } from './ChannelChat';
import { useVoice } from './useVoice';

interface Props {
  communityId: number;
  channel: VoiceChannelInfo;
  ownerId: number;
  onJoin?: () => void;
  /** Открыть сообщение из другого канала (результат поиска) */
  onOpenChannel: (channelId: number, messageId: number) => void;
  jump?: { id: number; nonce: number } | null;
}

/** Текстовый канал сообщества: шапка с темой, закреплённые сообщения, поиск и лента. */
export function TextChannelView({ communityId, channel, ownerId, onJoin, onOpenChannel, jump }: Props) {
  const v = useVoice();
  const com = v.communities[communityId];
  const [panel, setPanel] = useState<'pins' | 'search' | null>(null);
  const [localJump, setLocalJump] = useState<{ id: number; nonce: number } | null>(null);

  useEffect(() => { setPanel(null); setLocalJump(null); }, [channel.id]);
  useEffect(() => { if (jump) setLocalJump(jump); }, [jump]);

  const openMessage = (m: ChannelMessage) => {
    if (m.channel_id !== channel.id) { onOpenChannel(m.channel_id, m.ID); return; }
    setLocalJump({ id: m.ID, nonce: Date.now() });
  };

  return (
    <div className="tl-panel !p-0 h-full flex min-h-0">
      <div className="flex-1 min-w-0 flex flex-col min-h-0">
        <div className="flex items-center gap-2 px-4 h-11 border-b border-[var(--line)] shrink-0">
          <Hash size={17} className="text-pearl/60 shrink-0" />
          <span className="tl-head text-[12px] text-white truncate">{channel.name}</span>
          {channel.read_only && <span title="Пишут только владелец и модераторы"><Lock size={12} className="text-pearl/55 shrink-0" /></span>}
          {channel.topic && (
            <>
              <span className="w-px h-4 bg-[var(--line)] mx-1 shrink-0" />
              <span className="tl-term text-[14px] text-pearl/65 truncate" title={channel.topic}>{channel.topic}</span>
            </>
          )}
          <span className="flex-1" />
          <button type="button" onClick={() => setPanel((p) => (p === 'pins' ? null : 'pins'))} title="Закреплённые сообщения" aria-label="Закреплённые сообщения"
            className={`p-1.5 ${panel === 'pins' ? 'text-accent' : 'text-pearl/70 hover:text-white'}`}>
            <Pin size={15} />
          </button>
          <button type="button" onClick={() => setPanel((p) => (p === 'search' ? null : 'search'))} title="Поиск по сообщениям" aria-label="Поиск по сообщениям"
            className={`p-1.5 ${panel === 'search' ? 'text-accent' : 'text-pearl/70 hover:text-white'}`}>
            <Search size={15} />
          </button>
        </div>
        <div className="flex-1 min-h-0">
          <ChannelChat communityId={communityId} channel={channel} ownerId={ownerId} variant="full" jump={localJump} onJoin={com?.canJoin ? undefined : onJoin} />
        </div>
      </div>
      {panel === 'pins' && <PinsPanel channelId={channel.id} onOpen={openMessage} onClose={() => setPanel(null)} />}
      {panel === 'search' && <SearchPanel communityId={communityId} channel={channel} onOpen={openMessage} onClose={() => setPanel(null)} />}
    </div>
  );
}

function SidePanel({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <aside className="w-[320px] shrink-0 flex flex-col min-h-0 border-l border-[var(--line)] bg-[var(--panel)]">
      <div className="flex items-center px-3 h-11 border-b border-[var(--line)] shrink-0">
        <span className="tl-head text-[10px] uppercase tracking-[0.2em] text-pearl/72 flex-1">{title}</span>
        <button type="button" onClick={onClose} aria-label="Закрыть" className="text-pearl/70 hover:text-white"><X size={14} /></button>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar p-2 space-y-1.5">{children}</div>
    </aside>
  );
}

export function MessagePreview({ m, onOpen, extra }: { m: ChannelMessage; onOpen: () => void; extra?: React.ReactNode }) {
  return (
    <button type="button" onClick={onOpen} className="w-full text-left p-2 border border-[var(--line)] hover:border-[var(--line-2)] hover:bg-white/[0.03]">
      <div className="flex items-baseline gap-2">
        <span className="tl-head text-[10px] text-white truncate">{channelAuthorName(m)}</span>
        <span className="tl-term text-[12px] text-pearl/55 shrink-0">{new Date(m.CreatedAt).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
        {extra}
      </div>
      <p className="tl-term text-[14px] text-pearl/85 line-clamp-3 break-words whitespace-pre-wrap">{m.content || (m.attachment_name ? `📎 ${m.attachment_name}` : 'Вложение')}</p>
    </button>
  );
}

function PinsPanel({ channelId, onOpen, onClose }: { channelId: number; onOpen: (m: ChannelMessage) => void; onClose: () => void }) {
  const [list, setList] = useState<ChannelMessage[] | null>(null);
  useEffect(() => {
    let alive = true;
    setList(null);
    getChannelPins(channelId).then((l) => { if (alive) setList(l); }).catch(() => { if (alive) setList([]); });
    return () => { alive = false; };
  }, [channelId]);
  return (
    <SidePanel title="Закреплённые" onClose={onClose}>
      {!list && <p className="text-center py-4"><Loader2 size={14} className="inline animate-spin text-pearl/60" /></p>}
      {list && list.length === 0 && <p className="tl-term text-[14px] tl-muted text-center py-4">Закреплённых сообщений нет</p>}
      {list?.map((m) => <MessagePreview key={m.ID} m={m} onOpen={() => onOpen(m)} />)}
    </SidePanel>
  );
}

function SearchPanel({ communityId, channel, onOpen, onClose }: {
  communityId: number; channel: VoiceChannelInfo; onOpen: (m: ChannelMessage) => void; onClose: () => void;
}) {
  const v = useVoice();
  const channels = v.communities[communityId]?.channels ?? [];
  const [q, setQ] = useState('');
  const [all, setAll] = useState(false);
  const [list, setList] = useState<ChannelMessage[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => { inputRef.current?.focus(); }, []);

  const run = async () => {
    const text = q.trim();
    if (text.length < 2) { setError('Введите хотя бы 2 символа'); return; }
    setBusy(true);
    setError('');
    try { setList(await searchCommunityMessages(communityId, text, all ? undefined : channel.id)); }
    catch (e: any) { setError(e?.response?.data?.error || 'Не удалось выполнить поиск'); }
    finally { setBusy(false); }
  };

  return (
    <SidePanel title="Поиск" onClose={onClose}>
      <div className="flex gap-1.5">
        <input
          ref={inputRef}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void run(); }}
          placeholder="Текст сообщения"
          maxLength={100}
          className="tl-field flex-1 min-w-0"
        />
        <button type="button" onClick={() => void run()} disabled={busy} className="tl-btn solid !px-2.5" aria-label="Искать"><Search size={14} /></button>
      </div>
      <label className="flex items-center gap-2 tl-term text-[14px] text-pearl/75 py-1 cursor-pointer">
        <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="accent-[var(--pink)]" />
        Во всех каналах сообщества
      </label>
      {error && <p className="tl-term text-[14px] text-[#ff5b8a]">{error}</p>}
      {busy && <p className="text-center py-3"><Loader2 size={14} className="inline animate-spin text-pearl/60" /></p>}
      {!busy && list && list.length === 0 && <p className="tl-term text-[14px] tl-muted text-center py-4">Ничего не найдено</p>}
      {!busy && list?.map((m) => {
        const ch = channels.find((c) => c.id === m.channel_id);
        return (
          <MessagePreview
            key={m.ID}
            m={m}
            onOpen={() => onOpen(m)}
            extra={all && ch ? <span className="ml-auto tl-term text-[12px] text-pearl/55 truncate">{ch.kind === 'text' ? '#' : '🔊 '}{ch.name}</span> : null}
          />
        );
      })}
    </SidePanel>
  );
}
