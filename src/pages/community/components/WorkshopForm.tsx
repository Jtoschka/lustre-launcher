import { useState, type KeyboardEvent } from 'react';
import { IconX } from '@tabler/icons-react';
import ImageUpload from '../../../components/ImageUpload';
import RichTextEditor from '../../../components/RichTextEditor';
import CharCounter from '../../../components/CharCounter';
import type { NewWorkshopItem } from '../../../api/community';

/** Ограничения — как на сервере (controllers/community_feeds.go) */
export const WORKSHOP_LIMIT = { title: 120, version: 40, shots: 8, tags: 10, tag: 24, text: 20000 };

export const EMPTY_WORKSHOP: NewWorkshopItem = { title: '', description: '', url: '', image_url: '', screenshots: [], tags: [], version: '' };

/** Проверка перед публикацией; текст ошибки или null */
export function validateWorkshop(f: NewWorkshopItem): string | null {
  if (!f.title.trim()) return 'Введите название мода';
  if (!/^https?:\/\/\S+$/i.test(f.url.trim())) return 'Нужна ссылка на файл вида https://…';
  if (f.description.length > WORKSHOP_LIMIT.text) return 'Описание слишком длинное';
  return null;
}

/** Описание из редактора без пустой разметки (<p><br></p>) */
export const cleanEditorHtml = (html: string) => (html.replace(/<[^>]+>/g, '').trim() || /<img\s/i.test(html) ? html : '');

/**
 * Поля публикации мода: название, версия, ссылка на файл, теги, до 8 скриншотов
 * (первый — обложка в лентах) и описание в редакторе.
 */
export default function WorkshopForm({ communityId, value, onChange }: { communityId: number; value: NewWorkshopItem; onChange: (patch: Partial<NewWorkshopItem>) => void }) {
  const [tagDraft, setTagDraft] = useState('');
  const [uploadKey, setUploadKey] = useState(0);

  const addTag = () => {
    const t = tagDraft.trim().replace(/^#/, '').toLowerCase().slice(0, WORKSHOP_LIMIT.tag);
    setTagDraft('');
    if (!t || value.tags.includes(t) || value.tags.length >= WORKSHOP_LIMIT.tags) return;
    onChange({ tags: [...value.tags, t] });
  };
  const onTagKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); addTag(); }
    else if (e.key === 'Backspace' && !tagDraft && value.tags.length) onChange({ tags: value.tags.slice(0, -1) });
  };

  const label = (text: string) => <span className="mb-2 block tl-head text-[10px] font-bold uppercase tracking-[.2em] text-[var(--muted)]">{text}</span>;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-[1fr_140px] gap-3">
        <label className="block">
          {label('Название *')}
          <input value={value.title} maxLength={WORKSHOP_LIMIT.title} onChange={(e) => onChange({ title: e.target.value })} placeholder="Название мода" className="tl-field" />
          <CharCounter value={value.title} max={WORKSHOP_LIMIT.title} />
        </label>
        <label className="block">
          {label('Версия')}
          <input value={value.version} maxLength={WORKSHOP_LIMIT.version} onChange={(e) => onChange({ version: e.target.value })} placeholder="1.0" className="tl-field" />
        </label>
      </div>

      <label className="block">
        {label('Ссылка на файл *')}
        <input type="url" value={value.url} onChange={(e) => onChange({ url: e.target.value })} placeholder="https://…" className="tl-field" />
      </label>

      <div>
        {label(`Теги (${value.tags.length}/${WORKSHOP_LIMIT.tags})`)}
        <div className="tl-field flex flex-wrap items-center gap-1.5">
          {value.tags.map((t) => (
            <span key={t} className="tl-chip rare inline-flex items-center gap-1">
              #{t}
              <button type="button" aria-label={`Убрать тег ${t}`} onClick={() => onChange({ tags: value.tags.filter((x) => x !== t) })} className="hover:text-white"><IconX size={10} /></button>
            </span>
          ))}
          {value.tags.length < WORKSHOP_LIMIT.tags && (
            <input
              value={tagDraft}
              onChange={(e) => setTagDraft(e.target.value)}
              onKeyDown={onTagKey}
              onBlur={addTag}
              placeholder={value.tags.length ? '' : 'графика, геймплей… (Enter — добавить)'}
              className="min-w-[120px] flex-1 bg-transparent outline-none"
            />
          )}
        </div>
      </div>

      <div>
        {label(`Скриншоты (${value.screenshots.length}/${WORKSHOP_LIMIT.shots}) — первый станет обложкой`)}
        {value.screenshots.length > 0 && (
          <div className="mb-2 grid grid-cols-4 gap-2">
            {value.screenshots.map((src, i) => (
              <div key={src} className="group relative aspect-video border border-[var(--line)]">
                <img src={src} alt="" className="h-full w-full object-cover" />
                {i === 0 && <span className="absolute left-1 top-1 bg-black/70 px-1 tl-head text-[8px] uppercase text-accent">обложка</span>}
                <button
                  type="button"
                  aria-label="Убрать скриншот"
                  onClick={() => onChange({ screenshots: value.screenshots.filter((x) => x !== src) })}
                  className="absolute right-1 top-1 bg-black/70 p-0.5 text-white opacity-0 transition-opacity group-hover:opacity-100"
                >
                  <IconX size={12} />
                </button>
              </div>
            ))}
          </div>
        )}
        {value.screenshots.length < WORKSHOP_LIMIT.shots && (
          <ImageUpload
            key={uploadKey}
            folder="communities"
            communityId={communityId}
            communityKind="workshop"
            label=""
            onUpload={(url) => { onChange({ screenshots: [...value.screenshots, url] }); setUploadKey((k) => k + 1); }}
          />
        )}
      </div>

      <div>
        {label('Описание')}
        <RichTextEditor value={value.description} onChange={(description) => onChange({ description })} placeholder="Что делает мод, как установить, совместимость…" minHeight={160} />
      </div>
    </div>
  );
}
