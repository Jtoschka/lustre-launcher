import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { IconArrowLeft, IconExternalLink, IconLoader2, IconTrash } from '@tabler/icons-react';
import { deleteWorkshopItem, getWorkshopItem, type Community, type WorkshopItem } from '../../api/community';
import ImageLightbox from '../../components/ImageLightbox';
import UserLink from '../../components/UserLink';
import { useDialog } from '../../components/Dialogs';
import { useAuth } from '../../context/AuthContext';
import { useAdultGate } from '../../components/AdultGate/AdultGate';
import { canModerate } from '../../utils/roles';
import { safeHtml } from '../../utils/safeHtml';

/** У старых публикаций описание — простой текст, у новых — HTML из редактора */
const looksLikeHtml = (s: string) => /<\/?[a-z][\s\S]*>/i.test(s);

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

/** Страница мода из мастерской сообщества: галерея скриншотов, описание, теги, версия, автор */
export default function WorkshopItemPage() {
  const id = Number(useParams<{ itemId: string }>().itemId);
  const navigate = useNavigate();
  const dialog = useDialog();
  const { user } = useAuth();
  const [item, setItem] = useState<WorkshopItem | null>(null);
  const [community, setCommunity] = useState<Community | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading');
  const [shot, setShot] = useState(0);
  const [lightbox, setLightbox] = useState<number | null>(null);

  useAdultGate(Boolean(community?.game?.is_adult));

  useEffect(() => {
    if (!id) return;
    let alive = true;
    setStatus('loading');
    getWorkshopItem(id)
      .then((r) => {
        if (!alive) return;
        setItem(r.item);
        setCommunity(r.community);
        setShot(0);
        setStatus('ready');
      })
      .catch(() => alive && setStatus('missing'));
    return () => { alive = false; };
  }, [id]);

  if (status === 'loading') {
    return <div className="flex h-full items-center justify-center"><IconLoader2 className="animate-spin text-accent" size={34} /></div>;
  }
  if (status === 'missing' || !item || !community) {
    return (
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-center p-8">
        <div className="tl-panel p-12 text-center">
          <h1 className="mb-2 text-[20px] text-white">Мод недоступен</h1>
          <p className="tl-term tl-muted mb-8 text-[16px]">Публикацию удалили или она в приватном сообществе, куда у вас нет приглашения</p>
          <button type="button" onClick={() => navigate('/community')} className="tl-btn solid">В сообщества</button>
        </div>
      </div>
    );
  }

  // скриншоты; у старых публикаций — только обложка
  const shots = item.screenshots?.length ? item.screenshots : item.image_url ? [item.image_url] : [];
  const canDelete = user?.id === item.author_id || user?.id === community.creator_id || canModerate(user?.role);
  const author = item.author;

  const remove = async () => {
    const ok = await dialog.confirm({ title: 'Удалить публикацию?', message: `«${item.title}» исчезнет из мастерской.`, confirmText: 'Удалить', danger: true });
    if (!ok) return;
    try {
      await deleteWorkshopItem(item.ID);
      navigate(`/community/${community.ID}`);
    } catch (err: any) {
      await dialog.alert({ title: 'Не удалось удалить', message: err?.response?.data?.error || 'Ошибка', danger: true });
    }
  };

  return (
    <div className="mx-auto max-w-[1200px] p-8 text-left animate-in fade-in duration-500">
      <button
        type="button"
        onClick={() => navigate(-1)}
        className="group mb-6 flex items-center gap-2 tl-head text-[10px] font-bold uppercase tracking-[.2em] text-[var(--muted)] transition-colors hover:text-accent"
      >
        <IconArrowLeft size={16} className="transition-transform group-hover:-translate-x-1" /> Назад
      </button>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-6">
          <header>
            <p className="tl-head text-[10px] font-bold uppercase tracking-[.2em] text-accent">Мастерская · {community.name}</p>
            <h1 className="tl-wrap mt-2 text-[28px] leading-tight text-white" style={{ textShadow: 'var(--glow)' }}>{item.title}</h1>
          </header>

          {shots.length > 0 && (
            <section className="space-y-2">
              <button type="button" onClick={() => setLightbox(shot)} className="block w-full border border-[var(--line)] bg-black/40">
                <img src={shots[shot]} alt="" className="aspect-video w-full object-contain" />
              </button>
              {shots.length > 1 && (
                <div className="grid grid-cols-4 gap-2 sm:grid-cols-6 md:grid-cols-8">
                  {shots.map((src, i) => (
                    <button
                      key={src}
                      type="button"
                      onClick={() => setShot(i)}
                      className={`aspect-video border ${i === shot ? 'border-accent' : 'border-[var(--line)] opacity-70 hover:opacity-100'}`}
                    >
                      <img src={src} alt="" loading="lazy" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </section>
          )}

          <section className="tl-panel p-6">
            <h2 className="tl-head mb-3 text-[11px] font-bold uppercase tracking-[.16em] text-white">Описание</h2>
            {!item.description ? (
              <p className="tl-term tl-muted text-[15px]">Автор не добавил описание</p>
            ) : looksLikeHtml(item.description) ? (
              <div className="game-content tl-wrap text-[14px] leading-relaxed text-pearl/85" dangerouslySetInnerHTML={{ __html: safeHtml(item.description) }} />
            ) : (
              <p className="tl-term tl-wrap whitespace-pre-wrap text-[16px] text-pearl/85">{item.description}</p>
            )}
          </section>
        </div>

        <aside className="space-y-4">
          <div className="tl-panel space-y-3 p-5">
            <a href={item.url} target="_blank" rel="noopener noreferrer" className="tl-btn solid block w-full justify-center">
              <IconExternalLink size={14} /> Скачать
            </a>
            <p className="tl-term break-all text-[13px] tl-muted" title={item.url}>{item.url}</p>
            {canDelete && (
              <button type="button" onClick={() => void remove()} className="tl-btn ghost block w-full justify-center hover:text-[#ff5b8a]">
                <IconTrash size={14} /> Удалить публикацию
              </button>
            )}
          </div>

          <div className="tl-panel p-5">
            {item.version && (
              <div className="tl-srow"><span className="k">Версия</span><span className="v">{item.version}</span></div>
            )}
            <div className="tl-srow"><span className="k">Опубликовано</span><span className="v">{fmtDate(item.CreatedAt)}</span></div>
            <div className="tl-srow">
              <span className="k">Автор</span>
              <UserLink username={author?.username} displayName={author?.profile?.display_name} avatarUrl={author?.profile?.avatar_url} className="v hover:text-accent">
                {author?.profile?.display_name || author?.username || 'Игрок'}
              </UserLink>
            </div>
            <div className="tl-srow">
              <span className="k">Сообщество</span>
              <button type="button" onClick={() => navigate(`/community/${community.ID}`)} className="v truncate text-accent hover:underline">{community.name}</button>
            </div>
            {community.game && (
              <div className="tl-srow">
                <span className="k">Игра</span>
                <button type="button" onClick={() => navigate(`/games/${community.game!.ID}`)} className="v truncate hover:text-accent">{community.game.title}</button>
              </div>
            )}
          </div>

          {!!item.tags?.length && (
            <div className="tl-panel p-5">
              <h2 className="tl-head mb-3 text-[10px] font-bold uppercase tracking-[.16em] text-[var(--muted)]">Теги</h2>
              <div className="flex flex-wrap gap-1.5">
                {item.tags.map((t) => <span key={t} className="tl-chip rare">#{t}</span>)}
              </div>
            </div>
          )}
        </aside>
      </div>

      {lightbox !== null && (
        <ImageLightbox images={shots} index={lightbox} onIndex={setLightbox} onClose={() => setLightbox(null)} />
      )}
    </div>
  );
}
