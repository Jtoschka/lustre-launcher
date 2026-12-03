// Текст сообщения поддержки: ссылки кликабельны, картинки из нашего хранилища показываются
// картинкой. Мобильное приложение прикладывает файл строкой «Вложение: <ссылка>», и раньше
// в диалоге была видна только ссылка на бакет.
// Картинки с чужих адресов встраивать нельзя: открытие обращения сотрудником выдавало бы его IP.

import { useState } from 'react';
import { IconDownload, IconFile } from '@tabler/icons-react';
import ImageLightbox from '../../../components/ImageLightbox';

const URL_RE = /https?:\/\/[^\s<>"']+/g;
const IMAGE_RE = /\.(png|jpe?g|gif|webp|avif|bmp)$/i;
const TRUSTED_IMAGE_HOSTS = [/^storage\.yandexcloud\.net$/i, /(^|\.)lustrehub\.pro$/i];

function isTrustedImage(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && TRUSTED_IMAGE_HOSTS.some((re) => re.test(u.hostname)) && IMAGE_RE.test(u.pathname);
  } catch {
    return false;
  }
}

// Файл-вложение сервер отдаёт строкой «📎 имя · размер: ссылка» (support_files.go)
const FILE_RE = /📎 ([^\n]+?) · ([^\n:]+?): (https?:\/\/[^\s<>"']+)/g;

function FileCard({ name, size, url }: { name: string; size: string; url: string }) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noreferrer"
      download={name}
      title={`Скачать ${name}`}
      className="my-1.5 flex w-fit max-w-full items-center gap-3 border border-[var(--line-2)] bg-black/20 px-3 py-2 no-underline hover:border-[var(--accent)] transition-colors"
    >
      <IconFile size={22} className="shrink-0 text-[var(--muted)]" />
      <span className="min-w-0 text-left">
        <span className="block truncate text-pearl/90">{name}</span>
        <span className="block tl-term text-[13px] text-[var(--muted-2)]">{size}</span>
      </span>
      <IconDownload size={16} className="shrink-0 text-accent" />
    </a>
  );
}

export function MessageContent({ text }: { text: string }) {
  // картинка разворачивается поверх экрана, а не открывается ссылкой в новом окне
  const [open, setOpen] = useState<string | null>(null);
  const out: React.ReactNode[] = [];
  let pos = 0;
  for (const f of text.matchAll(FILE_RE)) {
    const start = f.index ?? 0;
    out.push(<TextWithLinks key={`t${pos}`} text={text.slice(pos, start).replace(/\n$/, '')} onImage={setOpen} />);
    out.push(<FileCard key={`f${start}`} name={f[1]} size={f[2]} url={f[3]} />);
    pos = start + f[0].length;
    if (text[pos] === '\n') pos += 1;
  }
  out.push(<TextWithLinks key={`t${pos}`} text={text.slice(pos)} onImage={setOpen} />);
  return (
    <>
      {out}
      {open && <ImageLightbox images={[open]} index={0} onIndex={() => {}} onClose={() => setOpen(null)} />}
    </>
  );
}

function TextWithLinks({ text, onImage }: { text: string; onImage: (url: string) => void }) {
  const setOpen = onImage;
  const parts: React.ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,;:!?)]+$/, ''); // знак препинания после ссылки — не её часть
    const start = m.index ?? 0;
    let before = text.slice(last, start);
    if (isTrustedImage(url)) {
      // подпись «Вложение:» перед картинкой не нужна
      before = before.replace(/Вложение:\s*$/, '');
      parts.push(before);
      parts.push(
        <button key={start} type="button" onClick={() => setOpen(url)} className="my-1.5 block w-fit cursor-zoom-in" title="Открыть в полном размере">
          <img src={url} alt="Вложение" loading="lazy" className="max-h-72 max-w-full border border-[var(--line-2)] object-contain" />
        </button>,
      );
    } else {
      parts.push(before);
      parts.push(
        <a key={start} href={url} target="_blank" rel="noreferrer" className="break-all text-accent underline-offset-2 hover:underline">{url}</a>,
      );
    }
    last = start + url.length;
  }
  parts.push(text.slice(last));
  return <>{parts}</>;
}
