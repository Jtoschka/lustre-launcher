// Сообщения каналов сообществ: текстовые каналы и чаты голосовых каналов.
// Отправка, правка, реакции, закреп и отметка прочтения — по WS (см. backend
// controllers/channel_messages.go), история, закрепы, поиск и удаление — по REST.

import api from './index';
import { sendWS, uploadChatAttachment, type ChatAttachment, type ChatAttachmentKind } from './chat';

export interface ChannelReactionSummary {
  emoji: string;
  count: number;
  user_ids: number[];
}

export interface ChannelReplyBrief {
  id: number;
  author_id: number;
  author_name: string;
  content: string;
  attachment_kind?: ChatAttachmentKind;
  deleted?: boolean;
}

/** Сообщение канала сообщества */
export interface ChannelMessage {
  ID: number;
  CreatedAt: string;
  channel_id: number;
  community_id?: number;
  author_id: number;
  content: string;
  reply_to_id?: number;
  reply_to?: ChannelReplyBrief;
  edited_at?: string;
  pinned_at?: string;
  attachment_kind?: ChatAttachmentKind;
  attachment_name?: string;
  attachment_mime?: string;
  attachment_size?: number;
  attachment_url?: string;
  reactions?: ChannelReactionSummary[];
  author?: { username?: string; role?: string; profile?: { display_name?: string; avatar_url?: string } };
}

export const CHANNEL_PAGE = 50;

/** История: последние сообщения, старше beforeId или новее afterId (старые сверху) */
export async function getChannelMessages(channelId: number, opts: { beforeId?: number; afterId?: number; limit?: number } = {}): Promise<ChannelMessage[]> {
  const params: Record<string, number> = { limit: opts.limit ?? CHANNEL_PAGE };
  if (opts.beforeId) params.before_id = opts.beforeId;
  if (opts.afterId) params.after_id = opts.afterId;
  const res = await api.get(`/community-channels/${channelId}/messages`, { params });
  return Array.isArray(res.data) ? res.data : [];
}

export async function getChannelPins(channelId: number): Promise<ChannelMessage[]> {
  const res = await api.get(`/community-channels/${channelId}/pins`);
  return Array.isArray(res.data) ? res.data : [];
}

export async function searchCommunityMessages(communityId: number, q: string, channelId?: number): Promise<ChannelMessage[]> {
  const res = await api.get(`/communities/${communityId}/messages/search`, { params: { q, channel_id: channelId || undefined } });
  return Array.isArray(res.data) ? res.data : [];
}

export function sendChannelMessage(channelId: number, content: string, opts: { replyToId?: number; attachment?: ChatAttachment } = {}): boolean {
  const a = opts.attachment;
  return sendWS({
    type: 'channel.message',
    channel_id: channelId,
    content,
    reply_to_id: opts.replyToId || undefined,
    ...(a ? {
      attachment_key: a.key, attachment_name: a.name, attachment_mime: a.mime,
      attachment_size: a.size, attachment_kind: a.kind,
    } : {}),
  });
}

export const editChannelMessage = (messageId: number, content: string) => sendWS({ type: 'channel.edit', message_id: messageId, content });
export const reactChannelMessage = (messageId: number, emoji: string) => sendWS({ type: 'channel.react', message_id: messageId, emoji });
export const pinChannelMessage = (messageId: number, pinned: boolean) => sendWS({ type: 'channel.pin', message_id: messageId, pinned });
export const markChannelReadWS = (channelId: number, messageId: number) => sendWS({ type: 'channel.read', channel_id: channelId, message_id: messageId });

export async function deleteChannelMessage(id: number): Promise<void> {
  await api.delete(`/community-channel-messages/${id}`);
}

export const uploadChannelAttachment = (file: File, channelId: number, onProgress?: (p: number) => void) =>
  uploadChatAttachment(file, { channelId }, onProgress);

/** Имя автора для подписи */
export function channelAuthorName(m: Pick<ChannelMessage, 'author' | 'author_id'>): string {
  return m.author?.profile?.display_name || m.author?.username || 'Игрок';
}

/**
 * Слить список сообщений с новыми: без дублей, по возрастанию ID (порядок задаёт сервер,
 * а не часы клиента). Новая версия сообщения заменяет старую.
 */
export function mergeChannelMessages(cur: ChannelMessage[], incoming: ChannelMessage[]): ChannelMessage[] {
  if (!incoming.length) return cur;
  const byId = new Map<number, ChannelMessage>();
  for (const m of cur) byId.set(m.ID, m);
  for (const m of incoming) byId.set(m.ID, m);
  return [...byId.values()].sort((a, b) => a.ID - b.ID);
}

/** Есть ли в тексте упоминание логина (@login) */
export function mentionsUser(text: string, username?: string): boolean {
  if (!username) return false;
  const esc = username.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}_.@-])@${esc}(?![A-Za-z0-9_])`, 'iu').test(text);
}
