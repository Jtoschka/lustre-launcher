// Поле ответа в обращении: текст + вложения. Файл добавляется кнопкой «Прикрепить»,
// вставкой из буфера (Ctrl+V — скриншот или скопированный файл) или перетаскиванием.
// Файлы грузятся сразу, в сообщение уходят метками (см. backend support_upload.go).

import { useRef, useState, type ReactNode } from 'react';
import { IconFile, IconLoader2, IconPaperclip, IconSend, IconX } from '@tabler/icons-react';
import {
  uploadSupportAttachment, SUPPORT_BLOCKED_EXT, SUPPORT_FILE_MAX, SUPPORT_IMAGE_EXT,
  SUPPORT_IMAGE_MAX, SUPPORT_MAX_ATTACHMENTS,
} from '../../../api/support';

interface Item {
  id: number;
  name: string;
  size: number;
  image: boolean;
  /** превью картинки до загрузки (object URL) */
  local?: string;
  progress: number;
  token?: string;
  error?: string;
}

export const fmtSize = (n: number) =>
  n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : n >= 1024 ? `${Math.round(n / 1024)} КБ` : `${n} Б`;

let seq = 0;

/** Имя для вставленного скриншота: в буфере он приходит как «image.png». */
function pastedName(f: File): string {
  if (f.name && f.name !== 'image.png') return f.name;
  const ext = (f.type.split('/')[1] || 'png').replace('jpeg', 'jpg');
  const d = new Date();
  const p = (x: number) => String(x).padStart(2, '0');
  return `screenshot-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
}

export function SupportComposer({ ticketId, draft, onDraftChange, onSend, busy, placeholder, footer }: {
  ticketId: number;
  draft: string;
  onDraftChange: (v: string) => void;
  /** Отправка: метки вложений дописываются к тексту; true — отправлено */
  onSend: (tokens: string[]) => Promise<boolean> | boolean | void;
  busy: boolean;
  placeholder: string;
  footer?: ReactNode;
}) {
  const [items, setItems] = useState<Item[]>([]);
  const [notice, setNotice] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const patch = (id: number, p: Partial<Item>) => setItems((list) => list.map((x) => (x.id === id ? { ...x, ...p } : x)));

  const remove = (id: number) => setItems((list) => {
    const it = list.find((x) => x.id === id);
    if (it?.local) URL.revokeObjectURL(it.local);
    return list.filter((x) => x.id !== id);
  });

  const addFiles = (files: File[]) => {
    if (!files.length) return;
    setNotice('');
    const room = SUPPORT_MAX_ATTACHMENTS - items.length;
    if (room <= 0) { setNotice(`Не больше ${SUPPORT_MAX_ATTACHMENTS} вложений в одном сообщении`); return; }
    if (files.length > room) setNotice(`Не больше ${SUPPORT_MAX_ATTACHMENTS} вложений в одном сообщении — лишние не добавлены`);
    for (const raw of files.slice(0, room)) {
      const name = pastedName(raw);
      const image = SUPPORT_IMAGE_EXT.test(name);
      let error = '';
      if (!/\.[a-z0-9]{1,10}$/i.test(name)) error = 'У файла нет расширения';
      else if (SUPPORT_BLOCKED_EXT.test(name)) error = 'Такой тип файла запрещён';
      else if (image && raw.size > SUPPORT_IMAGE_MAX) error = `Изображение больше ${SUPPORT_IMAGE_MAX >> 20} МБ`;
      else if (!image && raw.size > SUPPORT_FILE_MAX) error = `Файл больше ${SUPPORT_FILE_MAX >> 20} МБ`;
      else if (raw.size === 0) error = 'Пустой файл';
      const id = ++seq;
      const item: Item = { id, name, size: raw.size, image, progress: 0, error: error || undefined, local: image && !error ? URL.createObjectURL(raw) : undefined };
      setItems((list) => [...list, item]);
      if (error) continue;
      const file = raw.name === name ? raw : new File([raw], name, { type: raw.type });
      uploadSupportAttachment(ticketId, file, (p) => patch(id, { progress: p }))
        .then((res) => patch(id, { token: res.token, progress: 100 }))
        .catch((e: any) => patch(id, { error: e?.response?.data?.error || 'Не удалось загрузить' }));
    }
  };

  const uploading = items.some((x) => !x.token && !x.error);
  const ready = items.filter((x) => x.token);
  const canSend = !busy && !uploading && (!!draft.trim() || ready.length > 0);

  const send = async () => {
    if (!canSend) return;
    const ok = await onSend(ready.map((x) => x.token!));
    if (ok !== false) {
      items.forEach((x) => x.local && URL.revokeObjectURL(x.local));
      setItems([]);
      setNotice('');
    }
  };

  return (
    <div
      className={`relative ${dragOver ? 'outline outline-1 outline-[var(--accent)]' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDragOver(true); } }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setDragOver(false);
        addFiles(Array.from(e.dataTransfer.files));
      }}
    >
      {items.length > 0 && (
        <div className="flex flex-wrap gap-2 mb-2">
          {items.map((x) => (
            <div
              key={x.id}
              title={x.error || x.name}
              className={`relative flex items-center gap-2 max-w-[240px] pr-7 border bg-[var(--panel)] ${x.error ? 'border-red-500/60' : 'border-[var(--line-2)]'}`}
            >
              {x.local ? (
                <img src={x.local} alt="" className="w-12 h-12 object-cover shrink-0" />
              ) : (
                <span className="w-12 h-12 shrink-0 flex items-center justify-center text-[var(--muted)]"><IconFile size={20} /></span>
              )}
              <span className="min-w-0 py-1">
                <span className="block truncate tl-term text-[14px] text-pearl/85">{x.name}</span>
                <span className={`block tl-term text-[13px] ${x.error ? 'text-red-400' : 'text-[var(--muted-2)]'}`}>
                  {x.error ? x.error : x.token ? fmtSize(x.size) : `${fmtSize(x.size)} · ${x.progress}%`}
                </span>
              </span>
              {!x.token && !x.error && (
                <span className="absolute left-0 bottom-0 h-0.5 bg-[var(--accent)] transition-all" style={{ width: `${x.progress}%` }} />
              )}
              <button type="button" onClick={() => remove(x.id)} aria-label="Убрать вложение" title="Убрать" className="absolute right-1 top-1 p-0.5 text-[var(--muted)] hover:text-white">
                <IconX size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="flex gap-3">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={busy || items.length >= SUPPORT_MAX_ATTACHMENTS}
          title={`Прикрепить файл (изображения до ${SUPPORT_IMAGE_MAX >> 20} МБ, файлы до ${SUPPORT_FILE_MAX >> 20} МБ)`}
          aria-label="Прикрепить файл"
          className="tl-btn ghost shrink-0"
        >
          <IconPaperclip size={18} />
        </button>
        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => { addFiles(Array.from(e.target.files || [])); e.target.value = ''; }}
        />
        <textarea
          value={draft}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }}
          onPaste={(e) => {
            const files = Array.from(e.clipboardData.files || []);
            if (!files.length) return; // обычный текст вставляется как обычно
            e.preventDefault();
            addFiles(files);
          }}
          rows={2}
          placeholder={placeholder}
          className="flex-1 tl-field resize-none"
        />
        <button onClick={() => void send()} disabled={!canSend} className="tl-btn solid" title={uploading ? 'Дождитесь загрузки вложений' : 'Отправить'}>
          {busy || uploading ? <IconLoader2 size={18} className="animate-spin" /> : <IconSend size={18} />}
        </button>
      </div>
      {notice && <p className="tl-term text-[14px] text-amber-400 mt-1.5">{notice}</p>}
      {footer}
    </div>
  );
}
