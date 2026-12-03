import { useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { IconTrash } from '@tabler/icons-react';
import { addCommunityArtwork, type CommunityArtwork } from '../../../api/community';
import ImageUpload from '../../../components/ImageUpload';
import ImageLightbox from '../../../components/ImageLightbox';
import UserLink from '../../../components/UserLink';
import CharCounter from '../../../components/CharCounter';

const LIMIT = { title: 120, text: 1000 };

/** Форма новой иллюстрации: картинка, название, описание */
function ArtworkForm({ communityId, onCreated }: { communityId: number; onCreated: (a: CommunityArtwork) => void }) {
  const [image, setImage] = useState('');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uploadKey, setUploadKey] = useState(0);

  const submit = async () => {
    if (!image) { setError('Загрузите иллюстрацию'); return; }
    if (!title.trim()) { setError('Введите название'); return; }
    setBusy(true);
    setError('');
    try {
      onCreated(await addCommunityArtwork(communityId, { image_url: image, title: title.trim(), description: text.trim() }));
      setImage(''); setTitle(''); setText(''); setUploadKey((k) => k + 1);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Не удалось опубликовать');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="tl-panel space-y-3 p-4">
      <p className="tl-head text-[10px] font-bold uppercase tracking-[.16em] text-white">Новая иллюстрация</p>
      {image
        ? <img src={image} alt="" className="aspect-video w-full border border-[var(--line)] object-cover" />
        : <ImageUpload key={uploadKey} folder="communities" communityId={communityId} communityKind="artworks" label="" onUpload={setImage} />}
      <input value={title} maxLength={LIMIT.title} onChange={(e) => setTitle(e.target.value)} placeholder="Название *" className="tl-field" />
      <textarea rows={2} value={text} maxLength={LIMIT.text} onChange={(e) => setText(e.target.value)} placeholder="Описание (необязательно)" className="tl-field resize-none" />
      <CharCounter value={text} max={LIMIT.text} />
      {error && <div className="tl-warnrow"><span className="t">{error}</span></div>}
      <div className="flex gap-2">
        <button type="button" onClick={() => void submit()} disabled={busy} className="tl-btn solid disabled:opacity-50">{busy ? 'Публикуем…' : 'Опубликовать'}</button>
        {image && <button type="button" onClick={() => { setImage(''); setUploadKey((k) => k + 1); }} className="tl-btn ghost">Другая картинка</button>}
      </div>
    </div>
  );
}

/**
 * Вкладка «Иллюстрации»: арты участников с названием и описанием. Отдельно от галереи
 * «Изображения» (скриншоты и прочее) — здесь творчество, его открывают крупно.
 */
export default function ArtworksSection({ communityId, artworks, canPost, prompt, canDelete, onCreated, onDelete }: {
  communityId: number;
  artworks: CommunityArtwork[];
  canPost: boolean;
  /** гость или не участник — призыв войти/вступить вместо формы */
  prompt?: ReactNode;
  canDelete: (a: CommunityArtwork) => boolean;
  onCreated: (a: CommunityArtwork) => void;
  onDelete: (id: number) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const images = artworks.map((a) => a.image_url);
  const shown = open !== null ? artworks[open] : null;

  return (
    <div className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3">
      {canPost && <ArtworkForm communityId={communityId} onCreated={onCreated} />}
      {prompt}
      {artworks.map((a, i) => (
        <article key={a.ID} className="tl-panel group relative overflow-hidden">
          <button type="button" onClick={() => setOpen(i)} className="block aspect-video w-full bg-[#121017]">
            <img src={a.image_url} alt={a.title} loading="lazy" className="h-full w-full object-cover" />
          </button>
          {canDelete(a) && (
            <button type="button" onClick={() => onDelete(a.ID)} title="Удалить иллюстрацию" className="tl-btn ghost absolute right-3 top-3 z-[3] opacity-0 transition-opacity group-hover:opacity-100">
              <IconTrash size={14} />
            </button>
          )}
          <div className="border-t border-[var(--line)] px-5 py-3">
            <h3 className="tl-head truncate text-[11px] font-bold text-white" title={a.title}>{a.title}</h3>
            {a.description && <p className="tl-term mt-1 line-clamp-2 text-[14px] text-pearl/75">{a.description}</p>}
            <UserLink username={a.author?.username} displayName={a.author?.profile?.display_name} avatarUrl={a.author?.profile?.avatar_url} className="tl-term mt-1 block truncate text-[14px] tl-muted hover:text-white">
              {a.author?.profile?.display_name || a.author?.username || 'Игрок'}
            </UserLink>
          </div>
        </article>
      ))}
      {artworks.length === 0 && (
        <p className={`tl-head tl-muted py-10 text-center text-[11px] font-bold uppercase tracking-[.2em] ${canPost || prompt ? 'self-center md:col-span-1 xl:col-span-2' : 'col-span-full'}`}>
          Иллюстраций пока нет
        </p>
      )}
      {open !== null && (
        <>
          <ImageLightbox images={images} index={open} onIndex={setOpen} onClose={() => setOpen(null)} />
          {/* подпись поверх просмотрщика (он рисуется в body) */}
          {shown && createPortal(
            <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[1001] flex justify-center px-6">
              <div className="max-w-2xl bg-black/80 px-4 py-2 text-center">
                <p className="tl-head text-[11px] font-bold text-white">{shown.title}</p>
                {shown.description && <p className="tl-term text-[14px] text-pearl/80">{shown.description}</p>}
              </div>
            </div>,
            document.body,
          )}
        </>
      )}
    </div>
  );
}
