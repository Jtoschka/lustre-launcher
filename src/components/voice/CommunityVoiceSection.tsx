import { useEffect, useState } from 'react';
import { watchCommunity } from '../../api/voiceChannel';
import { VoiceChannelsPanel } from './VoiceChannelsPanel';
import { VoiceRoomView } from './VoiceRoomView';
import { TextChannelView } from './TextChannelView';
import { useVoice } from './useVoice';

/**
 * Вкладка «Каналы» сообщества: список каналов слева, справа — текстовый канал
 * или голосовая комната (как сервер в Discord).
 */
export default function CommunityVoiceSection({ communityId, communityName, ownerId, initialChannelId, onJoin }: {
  communityId: number;
  communityName: string;
  ownerId: number;
  initialChannelId?: number | null;
  /** Вступить в сообщество (не участник публичного сообщества читает, но не пишет) */
  onJoin?: () => void;
}) {
  const v = useVoice();
  const com = v.communities[communityId];
  const [selected, setSelected] = useState<number | null>(initialChannelId ?? null);
  const [jump, setJump] = useState<{ id: number; nonce: number } | null>(null);

  useEffect(() => watchCommunity(communityId), [communityId]);

  useEffect(() => { if (initialChannelId) setSelected(initialChannelId); }, [initialChannelId]);

  // по умолчанию — голосовой канал, где вы сидите, иначе первый текстовый, иначе первый
  useEffect(() => {
    if (!com?.channels.length) return;
    if (selected && com.channels.some((c) => c.id === selected)) return;
    const mine = v.communityId === communityId ? v.channelId : null;
    const firstText = com.channels.find((c) => c.kind === 'text');
    setSelected(mine ?? firstText?.id ?? com.channels[0].id);
  }, [com?.channels, selected, v.channelId, v.communityId, communityId]);

  // перенесли модератором — показываем новый канал
  useEffect(() => {
    if (v.communityId === communityId && v.channelId) setSelected(v.channelId);
  }, [v.channelId, v.communityId, communityId]);

  const channel = com?.channels.find((c) => c.id === selected) ?? null;

  if (com?.banned) {
    return (
      <div className="tl-panel p-14 text-center">
        <p className="tl-head text-[10px] uppercase tracking-[0.2em] tl-muted">Вы забанены в этом сообществе — каналы недоступны</p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-[260px_1fr] gap-4 h-[calc(100vh-260px)] min-h-[460px]">
      <div className="tl-panel !p-0 flex flex-col min-h-0">
        <VoiceChannelsPanel
          communityId={communityId}
          communityName={communityName}
          ownerId={ownerId}
          selectedId={selected}
          onSelect={(id) => { setSelected(id); setJump(null); }}
        />
      </div>
      <div className="min-h-0">
        {channel?.kind === 'text' ? (
          <TextChannelView
            communityId={communityId}
            channel={channel}
            ownerId={ownerId}
            onJoin={onJoin}
            jump={jump}
            onOpenChannel={(channelId, messageId) => { setSelected(channelId); setJump({ id: messageId, nonce: Date.now() }); }}
          />
        ) : channel ? (
          <VoiceRoomView communityId={communityId} communityName={communityName} channel={channel} ownerId={ownerId} onJoinCommunity={onJoin} />
        ) : (
          <div className="tl-panel h-full flex items-center justify-center">
            <p className="tl-head text-[10px] uppercase tracking-[0.2em] tl-muted">{com?.loaded ? 'Каналов нет' : 'Загрузка…'}</p>
          </div>
        )}
      </div>
    </div>
  );
}
