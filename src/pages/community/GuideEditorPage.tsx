import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { IconArrowLeft, IconX } from '@tabler/icons-react';
import { addCommunityGuide, getCommunity, type Community } from '../../api/community';
import ImageUpload from '../../components/ImageUpload';
import RichTextEditor from '../../components/RichTextEditor';
import CharCounter from '../../components/CharCounter';
import { cleanEditorHtml } from './components/WorkshopForm';

const LIMIT = { title: 200, summary: 300 };

/** Новое руководство в сообществе: заголовок, краткое описание, обложка и статья в редакторе */
export default function GuideEditorPage() {
  const communityId = Number(useParams<{ id: string }>().id);
  const navigate = useNavigate();
  const [community, setCommunity] = useState<Community | null>(null);
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [cover, setCover] = useState('');
  const [content, setContent] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    getCommunity(communityId)
      .then((d) => { setCommunity(d.community); setAllowed(d.is_member); })
      .catch(() => setAllowed(false));
  }, [communityId]);

  const submit = async () => {
    const html = cleanEditorHtml(content);
    if (!title.trim()) { setError('Введите заголовок'); return; }
    if (!html) { setError('Напишите текст руководства'); return; }
    setBusy(true);
    setError('');
    try {
      const g = await addCommunityGuide(communityId, { title: title.trim(), summary: summary.trim(), cover_url: cover, content: html });
      navigate(`/community/guide/${g.ID}`, { replace: true });
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Не удалось опубликовать руководство');
      setBusy(false);
    }
  };

  if (allowed === false) {
    return (
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-center p-8">
        <div className="tl-panel p-12 text-center">
          <h1 className="mb-2 text-[20px] text-white">Нельзя опубликовать</h1>
          <p className="tl-term tl-muted mb-8 text-[16px]">Писать руководства могут только участники сообщества</p>
          <button type="button" onClick={() => navigate(`/community/${communityId}`)} className="tl-btn solid">К сообществу</button>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1000px] p-8 text-left">
      <button type="button" onClick={() => navigate(-1)} className="group mb-6 flex items-center gap-2 tl-head text-[10px] font-bold uppercase tracking-[.2em] text-[var(--muted)] hover:text-accent">
        <IconArrowLeft size={16} className="transition-transform group-hover:-translate-x-1" /> Назад
      </button>
      <h1 className="text-[22px] text-white">Новое <span className="text-accent">руководство</span></h1>
      {community && <p className="tl-head tl-muted mt-1 text-[10px] font-bold uppercase tracking-[.2em]">{community.name}</p>}

      <div className="tl-panel mt-6 space-y-4 p-6">
        <label className="block">
          <span className="mb-2 block tl-head text-[10px] font-bold uppercase tracking-[.2em] text-[var(--muted)]">Заголовок *</span>
          <input value={title} maxLength={LIMIT.title} onChange={(e) => setTitle(e.target.value)} placeholder="Например: «Как пройти финального босса»" className="tl-field" />
          <CharCounter value={title} max={LIMIT.title} />
        </label>
        <label className="block">
          <span className="mb-2 block tl-head text-[10px] font-bold uppercase tracking-[.2em] text-[var(--muted)]">Краткое описание</span>
          <textarea rows={2} value={summary} maxLength={LIMIT.summary} onChange={(e) => setSummary(e.target.value)} placeholder="О чём руководство — видно в списке" className="tl-field resize-none" />
          <CharCounter value={summary} max={LIMIT.summary} />
        </label>
        <div>
          <span className="mb-2 block tl-head text-[10px] font-bold uppercase tracking-[.2em] text-[var(--muted)]">Обложка</span>
          {cover ? (
            <div className="relative w-72">
              <img src={cover} alt="" className="aspect-video w-full border border-[var(--line)] object-cover" />
              <button type="button" aria-label="Убрать обложку" onClick={() => setCover('')} className="absolute right-1 top-1 bg-black/70 p-1 text-white"><IconX size={12} /></button>
            </div>
          ) : (
            <ImageUpload folder="communities" communityId={communityId} communityKind="guides" label="" onUpload={setCover} />
          )}
        </div>
        <div>
          <span className="mb-2 block tl-head text-[10px] font-bold uppercase tracking-[.2em] text-[var(--muted)]">Текст *</span>
          <RichTextEditor value={content} onChange={setContent} placeholder="Заголовки, списки, ссылки и картинки — всё через панель редактора" minHeight={360} />
        </div>
        {error && <div className="tl-warnrow"><span className="t">{error}</span></div>}
        <button type="button" onClick={() => void submit()} disabled={busy || allowed === null} className="tl-btn solid disabled:opacity-50">
          {busy ? 'Публикуем…' : 'Опубликовать руководство'}
        </button>
      </div>
    </div>
  );
}
