import { useEffect, useRef, useState } from 'react';
import {
  Volume2, Plus, MicOff, HeadphoneOff, Video, Settings2, Trash2, Lock, ArrowRightLeft, UserRoundX, Mic, Crown, Hash, X,
} from 'lucide-react';
import {
  joinVoiceChannel, moderateVoice, membersOf, createVoiceChannel, updateVoiceChannel, deleteVoiceChannel,
  setMemberVolume, getMemberVolume, getMemberScreenAudio, setMemberScreenVolume, type VoiceChannelInfo, type VoiceMember,
  type ChannelUnread,
} from '../../api/voiceChannel';
import { useDialog } from '../Dialogs';
import { useVoice } from './useVoice';

interface Props {
  communityId: number;
  communityName: string;
  ownerId: number;
  selectedId: number | null;
  onSelect: (channelId: number) => void;
}

/** Счётчик непрочитанного: упоминания — розовым «@N», остальное — числом */
function UnreadBadge({ u }: { u?: ChannelUnread }) {
  if (!u || (!u.unread && !u.mentions)) return null;
  if (u.mentions) {
    return <span className="tl-num text-[10px] px-1 min-w-[18px] text-center bg-[#ff5b8a] text-black shrink-0">@{u.mentions > 9 ? '9+' : u.mentions}</span>;
  }
  return <span className="tl-num text-[10px] px-1 min-w-[18px] text-center bg-white/15 text-white shrink-0">{u.unread > 99 ? '99+' : u.unread}</span>;
}

/**
 * Каналы сообщества (левая колонка, как в Discord): текстовые со счётчиками непрочитанного
 * и голосовые — кто сидит в каждом, мьют/deafen/камера/стрим, говорящие подсвечены.
 * Клик по голосовому — зайти; ПКМ по участнику — громкость и модерация; шестерёнка — настройки канала.
 */
export function VoiceChannelsPanel({ communityId, communityName, ownerId, selectedId, onSelect }: Props) {
  const v = useVoice();
  const dlg = useDialog();
  const com = v.communities[communityId];
  const [menu, setMenu] = useState<{ m: VoiceMember; x: number; y: number } | null>(null);
  const [settings, setSettings] = useState<VoiceChannelInfo | null>(null);
  const [creating, setCreating] = useState<'text' | 'voice' | null>(null);
  const [newName, setNewName] = useState('');

  const join = (ch: VoiceChannelInfo) => {
    onSelect(ch.id);
    if (!com?.canJoin || ch.kind === 'text') return;
    void joinVoiceChannel(ch, communityName);
  };

  const create = async () => {
    const name = newName.trim();
    const kind = creating;
    if (!name || !kind) { setCreating(null); setNewName(''); return; }
    try {
      await createVoiceChannel(communityId, kind === 'text' ? name.toLowerCase().replace(/\s+/g, '-') : name, 0, kind);
      setNewName('');
      setCreating(null);
    } catch (e: any) { dlg.alert({ title: 'Не удалось создать канал', message: e?.response?.data?.error || 'Ошибка', danger: true }); }
  };

  if (!com?.loaded) {
    return (
      <div className="space-y-2 p-3">
        {[0, 1, 2].map((i) => <div key={i} className="h-8 bg-white/[0.04] border border-[var(--line)] animate-pulse" />)}
      </div>
    );
  }

  const textChannels = com.channels.filter((c) => c.kind === 'text');
  const voiceChannels = com.channels.filter((c) => c.kind !== 'text');

  const section = (title: string, kind: 'text' | 'voice') => (
    <div className="flex items-center justify-between px-3 pt-3 pb-1.5">
      <span className="tl-head text-[10px] uppercase tracking-[0.2em] text-pearl/72">{title}</span>
      {com.canManage && (
        <button onClick={() => { setCreating(kind); setNewName(''); }} title={kind === 'text' ? 'Создать текстовый канал' : 'Создать голосовой канал'} aria-label="Создать канал" className="text-pearl/70 hover:text-accent transition-colors"><Plus size={15} /></button>
      )}
    </div>
  );

  const creator = (kind: 'text' | 'voice') => creating === kind && (
    <div className="flex items-center gap-2 mx-2 px-2 h-9 border border-[var(--line-2)] bg-black/30 mt-1">
      {kind === 'text' ? <Hash size={15} className="text-pearl/72 shrink-0" /> : <Volume2 size={15} className="text-pearl/72 shrink-0" />}
      <input
        autoFocus
        value={newName}
        maxLength={60}
        onChange={(e) => setNewName(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') void create(); if (e.key === 'Escape') { setCreating(null); setNewName(''); } }}
        onBlur={() => void create()}
        placeholder={kind === 'text' ? 'название-канала' : 'Название канала'}
        className="flex-1 bg-transparent outline-none tl-term text-[16px] text-pearl placeholder:text-pearl/60"
      />
    </div>
  );

  const gear = (ch: VoiceChannelInfo) => com.canManage && (
    <span
      onClick={(e) => { e.stopPropagation(); setSettings(ch); }}
      className="opacity-0 group-hover/ch:opacity-100 text-pearl/70 hover:text-accent"
      title="Настройки канала"
    >
      <Settings2 size={13} />
    </span>
  );

  return (
    <div className="flex flex-col min-h-0">
      {!com.livekit && (
        <p className="mx-3 mt-3 px-2 py-1.5 border border-amber-400/30 bg-amber-400/10 tl-term text-[14px] text-amber-200/90">
          Сервер звонков не настроен — подключение к голосовым каналам недоступно
        </p>
      )}

      <div className="flex-1 overflow-y-auto custom-scrollbar pb-3">
        {section('Текстовые каналы', 'text')}
        <div className="px-2">
          {textChannels.map((ch) => {
            const u = com.unread[ch.id];
            const hot = !!u && (u.unread > 0 || u.mentions > 0) && selectedId !== ch.id;
            const selected = selectedId === ch.id;
            return (
              <button
                key={ch.id}
                onClick={() => onSelect(ch.id)}
                onContextMenu={(e) => { if (!com.canManage) return; e.preventDefault(); setSettings(ch); }}
                title={ch.topic || ch.name}
                className={`group/ch w-full mb-0.5 flex items-center gap-2 px-2 h-8 text-left transition-colors border-l-2 ${
                  selected ? 'bg-[rgb(var(--accent-rgb)/.14)] border-accent text-white' : hot ? 'border-transparent text-white hover:bg-white/[0.04]' : 'border-transparent text-pearl/60 hover:text-pearl hover:bg-white/[0.04]'
                }`}
              >
                <Hash size={16} className="shrink-0" />
                <span className={`tl-term text-[16px] truncate flex-1 ${hot ? 'font-semibold' : ''}`}>{ch.name}</span>
                {ch.read_only && <Lock size={11} className="text-pearl/50 shrink-0" />}
                {!selected && <UnreadBadge u={u} />}
                {gear(ch)}
              </button>
            );
          })}
          {textChannels.length === 0 && creating !== 'text' && <p className="px-2 py-1.5 tl-term text-[14px] tl-muted">Нет текстовых каналов</p>}
        </div>
        {creator('text')}

        {section('Голосовые каналы', 'voice')}
        <div className="px-2">
          {voiceChannels.map((ch) => {
            const members = membersOf(communityId, ch.id);
            const here = v.channelId === ch.id && v.status !== 'idle';
            const selected = selectedId === ch.id;
            const full = ch.user_limit > 0 && members.length >= ch.user_limit;
            return (
              <div key={ch.id} className="mb-0.5">
                <button
                  onClick={() => join(ch)}
                  onContextMenu={(e) => { if (!com.canManage) return; e.preventDefault(); setSettings(ch); }}
                  title={full && !com.canManage ? 'Канал заполнен' : here ? 'Вы в этом канале' : 'Подключиться'}
                  className={`group/ch w-full flex items-center gap-2 px-2 h-8 text-left transition-colors border-l-2 ${
                    selected ? 'bg-[rgb(var(--accent-rgb)/.14)] border-accent text-white' : 'border-transparent text-pearl/60 hover:text-pearl hover:bg-white/[0.04]'
                  }`}
                >
                  {full && !here ? <Lock size={15} className="shrink-0 text-pearl/70" /> : <Volume2 size={16} className={`shrink-0 ${here ? 'text-[var(--green2)]' : ''}`} />}
                  <span className="tl-term text-[16px] truncate flex-1">{ch.name}</span>
                  {!selected && <UnreadBadge u={com.unread[ch.id]} />}
                  {ch.user_limit > 0 && (
                    <span className="tl-num text-[10px] px-1 border border-[var(--line)] text-pearl/55">{String(members.length).padStart(2, '0')}/{String(ch.user_limit).padStart(2, '0')}</span>
                  )}
                  {gear(ch)}
                </button>

                {members.map((m) => {
                  // себя LiveKit кладёт в activeSpeakers не всегда — берём localSpeaking
                  const speaking = m.user_id === v.selfId ? v.localSpeaking && v.channelId === m.channel_id : v.speaking.includes(String(m.user_id));
                  return (
                    <div
                      key={m.user_id}
                      onContextMenu={(e) => { e.preventDefault(); setMenu({ m, x: e.clientX, y: e.clientY }); }}
                      className="flex items-center gap-2 pl-7 pr-2 h-7 hover:bg-white/[0.035] cursor-default"
                    >
                      <span className={`w-5 h-5 shrink-0 border transition-shadow ${speaking ? 'border-[var(--green2)] shadow-[0_0_0_1px_var(--green2),0_0_8px_rgb(52_211_153/.7)]' : 'border-[var(--line)]'}`}>
                        <img src={m.user.avatar_url || `https://api.dicebear.com/7.x/avataaars/svg?seed=${m.user_id}`} alt="" className="w-full h-full object-cover" />
                      </span>
                      <span className={`tl-term text-[15px] truncate flex-1 ${speaking ? 'text-white' : 'text-pearl/70'}`}>
                        {m.user.display_name || m.user.username}
                      </span>
                      {m.user_id === ownerId && <Crown size={11} className="text-amber-300/80 shrink-0" />}
                      {m.stream && <span className="tl-head text-[10px] px-1 py-px bg-red-600 text-white tracking-[0.1em] shrink-0">LIVE</span>}
                      {m.video && <Video size={12} className="text-pearl/72 shrink-0" />}
                      {(m.server_mute || m.self_mute) && <MicOff size={12} className={`shrink-0 ${m.server_mute ? 'text-red-400' : 'text-pearl/72'}`} />}
                      {m.self_deaf && <HeadphoneOff size={12} className="text-pearl/72 shrink-0" />}
                    </div>
                  );
                })}
              </div>
            );
          })}
          {voiceChannels.length === 0 && creating !== 'voice' && <p className="px-2 py-1.5 tl-term text-[14px] tl-muted">Нет голосовых каналов</p>}
        </div>
        {creator('voice')}
      </div>

      {menu && (
        <MemberMenu
          x={menu.x} y={menu.y} m={menu.m}
          isMe={menu.m.user_id === v.selfId}
          canManage={!!com.canManage && menu.m.user_id !== ownerId}
          channels={voiceChannels.filter((c) => c.id !== menu.m.channel_id)}
          onClose={() => setMenu(null)}
        />
      )}
      {settings && <ChannelSettingsDialog ch={settings} onClose={() => setSettings(null)} />}
    </div>
  );
}

function useOutside(onClose: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [onClose]);
  return ref;
}

const menuBox = 'fixed z-[95] w-[230px] bg-[#0d0a14] border border-[var(--line)] shadow-[0_8px_28px_rgba(0,0,0,.6)] py-1';
const row = 'w-full flex items-center gap-2.5 px-3 py-[7px] tl-term text-[15px] text-pearl/85 hover:bg-[rgb(var(--accent-rgb)/.16)] hover:text-white transition-colors text-left';

export function MemberMenu({ x, y, m, isMe, canManage, channels, onClose }: {
  x: number; y: number; m: VoiceMember; isMe: boolean; canManage: boolean; channels: VoiceChannelInfo[]; onClose: () => void;
}) {
  const ref = useOutside(onClose);
  const [vol, setVol] = useState(() => getMemberVolume(m.user_id));
  const [screenVol, setScreenVol] = useState(() => getMemberScreenAudio(m.user_id).volume);
  const screenHasAudio = !isMe && m.stream && getMemberScreenAudio(m.user_id).has;
  const [moving, setMoving] = useState(false);
  return (
    <div ref={ref} style={{ left: Math.min(x, window.innerWidth - 240), top: Math.min(y, window.innerHeight - 300) }} className={menuBox}>
      <p className="px-3 pt-1 pb-2 tl-head text-[10px] uppercase tracking-[0.14em] text-white truncate">{m.user.display_name || m.user.username}</p>
      {!isMe && (
        <div className="px-3 pb-2">
          <div className="flex items-center justify-between tl-term text-[14px] text-pearl/60 mb-1">
            <span>Громкость</span><span className="tl-num text-[10px] text-accent">{Math.round(vol * 100)}%</span>
          </div>
          <input
            type="range" min={0} max={200} step={5} value={Math.round(vol * 100)}
            onChange={(e) => { const nv = Number(e.target.value) / 100; setVol(nv); setMemberVolume(m.user_id, nv); }}
            className="w-full accent-[var(--pink)]"
          />
        </div>
      )}
      {screenHasAudio && (
        <div className="px-3 pb-2">
          <div className="flex items-center justify-between tl-term text-[14px] text-pearl/60 mb-1">
            <span>Громкость трансляции</span><span className="tl-num text-[10px] text-accent">{Math.round(screenVol * 100)}%</span>
          </div>
          <input
            type="range" min={0} max={200} step={5} value={Math.round(screenVol * 100)}
            aria-label="Громкость трансляции"
            onChange={(e) => { const nv = Number(e.target.value) / 100; setScreenVol(nv); setMemberScreenVolume(m.user_id, nv); }}
            className="w-full accent-[var(--pink)]"
          />
        </div>
      )}
      {canManage && (
        <>
          <div className="h-px bg-[var(--line)] my-1" />
          <button className={row} onClick={() => { moderateVoice(m.user_id, m.server_mute ? 'unmute' : 'mute'); onClose(); }}>
            {m.server_mute ? <Mic size={14} className="text-pearl/72" /> : <MicOff size={14} className="text-pearl/72" />}
            {m.server_mute ? 'Вернуть микрофон' : 'Выключить микрофон'}
          </button>
          {channels.length > 0 && (
            <button className={row} onClick={() => setMoving((s) => !s)}>
              <ArrowRightLeft size={14} className="text-pearl/72" /> Переместить в…
            </button>
          )}
          {moving && channels.map((c) => (
            <button key={c.id} className={`${row} pl-9`} onClick={() => { moderateVoice(m.user_id, 'move', c.id); onClose(); }}>
              <Volume2 size={13} className="text-pearl/70" /> {c.name}
            </button>
          ))}
          <button className={`${row} !text-red-400/90`} onClick={() => { moderateVoice(m.user_id, 'disconnect'); onClose(); }}>
            <UserRoundX size={14} /> Отключить от канала
          </button>
        </>
      )}
      {!canManage && isMe && <p className="px-3 pb-2 tl-term text-[14px] tl-muted">Это вы</p>}
    </div>
  );
}

/** Настройки канала: название, тема и «только чтение» (текстовый), лимит участников (голосовой), удаление */
function ChannelSettingsDialog({ ch, onClose }: { ch: VoiceChannelInfo; onClose: () => void }) {
  const dlg = useDialog();
  const isText = ch.kind === 'text';
  const [name, setName] = useState(ch.name);
  const [topic, setTopic] = useState(ch.topic || '');
  const [readOnly, setReadOnly] = useState(!!ch.read_only);
  const [limit, setLimit] = useState(ch.user_limit);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const limits = [0, 2, 4, 5, 8, 10, 15, 25];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const save = async () => {
    if (!name.trim()) { setError('Введите название канала'); return; }
    setBusy(true);
    setError('');
    try {
      await updateVoiceChannel(ch, isText
        ? { name: name.trim(), topic: topic.trim(), read_only: readOnly }
        : { name: name.trim(), topic: topic.trim(), user_limit: limit });
      onClose();
    } catch (e: any) {
      setError(e?.response?.data?.error || 'Не удалось сохранить');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const ok = await dlg.confirm({
      title: 'Удалить канал',
      message: isText ? `Удалить #${ch.name} вместе со всеми сообщениями?` : `Удалить «${ch.name}»? Все, кто в нём сидит, будут отключены, чат канала удалится.`,
      confirmText: 'Удалить',
      danger: true,
    });
    if (!ok) return;
    try { await deleteVoiceChannel(ch); onClose(); }
    catch (e: any) { setError(e?.response?.data?.error || 'Не удалось удалить'); }
  };

  return (
    <div className="fixed inset-0 z-[110] bg-black/70 flex items-center justify-center p-6" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="w-full max-w-[440px] bg-[#0d0a14] border border-[var(--line-2)] shadow-[0_16px_48px_rgba(0,0,0,.7)]">
        <div className="flex items-center gap-2 px-4 h-11 border-b border-[var(--line)]">
          {isText ? <Hash size={15} className="text-pearl/70" /> : <Volume2 size={15} className="text-pearl/70" />}
          <span className="tl-head text-[11px] uppercase tracking-[0.16em] text-white flex-1 truncate">Настройки канала</span>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="text-pearl/70 hover:text-white"><X size={15} /></button>
        </div>
        <div className="p-4 space-y-3">
          <label className="block">
            <span className="tl-term text-[14px] text-pearl/65">Название</span>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="tl-field w-full mt-1" />
          </label>
          <label className="block">
            <span className="tl-term text-[14px] text-pearl/65">Тема канала</span>
            <input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={200} placeholder="О чём этот канал" className="tl-field w-full mt-1" />
          </label>
          {isText ? (
            <label className="flex items-start gap-2 cursor-pointer">
              <input type="checkbox" checked={readOnly} onChange={(e) => setReadOnly(e.target.checked)} className="mt-1 accent-[var(--pink)]" />
              <span className="tl-term text-[15px] text-pearl/85">Только чтение<br /><span className="text-[13px] text-pearl/55">Писать могут только владелец и модераторы — для объявлений</span></span>
            </label>
          ) : (
            <div>
              <span className="tl-term text-[14px] text-pearl/65">Лимит участников</span>
              <div className="flex flex-wrap gap-1 mt-1">
                {limits.map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setLimit(n)}
                    className={`tl-num text-[10px] px-2 h-7 border ${limit === n ? 'bg-accent text-black border-accent' : 'border-[var(--line)] text-pearl/70 hover:border-[var(--line-2)]'}`}
                  >
                    {n === 0 ? '∞' : n}
                  </button>
                ))}
              </div>
            </div>
          )}
          {error && <p className="tl-term text-[14px] text-[#ff5b8a]">{error}</p>}
        </div>
        <div className="flex items-center gap-2 px-4 py-3 border-t border-[var(--line)]">
          <button type="button" onClick={() => void remove()} className="tl-btn ghost !text-red-400/90"><Trash2 size={14} /> Удалить</button>
          <span className="flex-1" />
          <button type="button" onClick={onClose} className="tl-btn ghost">Отмена</button>
          <button type="button" onClick={() => void save()} disabled={busy} className="tl-btn solid disabled:opacity-50">Сохранить</button>
        </div>
      </div>
    </div>
  );
}
