import api from './index';

export type TicketStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface SupportMessage {
  id: number;
  ticket_id: number;
  user_id: number;
  content: string;
  is_staff: boolean;
  created_at: string;
  /** Поддержка поправила своё сообщение */
  edited_at?: string | null;
  author?: { id: number; username: string; profile?: { display_name?: string; avatar_url?: string } };
}

export interface SupportTicket {
  id: number;
  user_id: number;
  subject: string;
  email?: string;
  category: string;
  status: TicketStatus;
  priority: string;
  assigned_to: number | null;
  created_at: string;
  updated_at: string;
  author?: { id: number; username: string; profile?: { display_name?: string; avatar_url?: string } };
  assignee?: { id: number; username: string; profile?: { display_name?: string; avatar_url?: string } } | null;
  messages?: SupportMessage[];
}

export async function createTicket(payload: { subject: string; email?: string; category: string; priority?: string; message: string }): Promise<SupportTicket> {
  const res = await api.post('/support/tickets', payload);
  return res.data;
}

export async function getMyTickets(): Promise<SupportTicket[]> {
  const res = await api.get('/support/tickets');
  return res.data || [];
}

export async function getTicket(id: number): Promise<SupportTicket> {
  const res = await api.get(`/support/tickets/${id}`);
  return res.data;
}

export async function addTicketMessage(id: number, content: string): Promise<SupportMessage> {
  const res = await api.post(`/support/tickets/${id}/messages`, { content });
  return res.data;
}

// --- Вложения к ответу: картинки до 5 МБ, прочие файлы до 10 МБ (сервер проверяет сам) ---

export const SUPPORT_IMAGE_MAX = 5 * 1024 * 1024;
export const SUPPORT_FILE_MAX = 10 * 1024 * 1024;
export const SUPPORT_MAX_ATTACHMENTS = 5;
export const SUPPORT_IMAGE_EXT = /\.(png|jpe?g|gif|webp)$/i;
// то же, что режет сервер (исполняемое и то, что Windows запускает двойным кликом)
export const SUPPORT_BLOCKED_EXT = /\.(exe|bat|cmd|com|scr|msi|dll|jar|vbs|vbe|js|jse|ps1|ps1xml|wsf|wsh|lnk|reg|cpl|hta|html?|xhtml|svg|msix|msixbundle|appx|appxbundle|application|appref-ms|gadget|iso|img|vhdx?|url|website)$/i;

export interface SupportAttachment {
  /** Метка для текста сообщения */
  token: string;
  kind: 'image' | 'file';
  name: string;
  size: number;
  /** Временная ссылка для превью */
  url: string;
}

export async function uploadSupportAttachment(ticketId: number, file: File, onProgress?: (percent: number) => void): Promise<SupportAttachment> {
  const form = new FormData();
  form.append('file', file, file.name);
  const res = await api.post(`/upload/support-attachment?ticket_id=${ticketId}`, form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    onUploadProgress: (e) => { if (e.total) onProgress?.(Math.round((e.loaded / e.total) * 100)); },
  });
  return res.data;
}

export async function closeTicket(id: number): Promise<SupportTicket> {
  const res = await api.post(`/support/tickets/${id}/close`);
  return res.data;
}

// --- Рабочее место поддержки (manager/admin) ---

export async function getManageTickets(params?: { status?: string; assigned?: string }): Promise<SupportTicket[]> {
  const res = await api.get('/support/manage/tickets', { params });
  return res.data || [];
}

export async function claimTicket(id: number): Promise<SupportTicket> {
  const res = await api.post(`/support/manage/tickets/${id}/claim`);
  return res.data;
}

/** Поправить свой ответ поддержки (admin/manager). */
export async function editSupportMessage(id: number, content: string): Promise<SupportMessage> {
  const res = await api.patch(`/support/manage/messages/${id}`, { content });
  return res.data;
}

/** Удалить свой ответ поддержки (admin/manager). */
export async function deleteSupportMessage(id: number): Promise<void> {
  await api.delete(`/support/manage/messages/${id}`);
}

export async function setTicketStatus(id: number, status: TicketStatus): Promise<SupportTicket> {
  const res = await api.post(`/support/manage/tickets/${id}/status`, { status });
  return res.data;
}

// --- Колокольчик уведомлений ---

export interface SupportBell {
  /** ответы поддержки, которые автор ещё не видел */
  replies: { ticket_id: number; subject: string; at: string }[];
  /** только персоналу: открытые тикеты, где последнее слово за пользователем */
  awaiting?: number;
  awaiting_latest?: { ticket_id: number; subject: string; author: string; at: string }[];
}

export async function getSupportBell(): Promise<SupportBell> {
  const res = await api.get('/support/bell');
  return { replies: res.data?.replies || [], awaiting: res.data?.awaiting, awaiting_latest: res.data?.awaiting_latest || [] };
}
