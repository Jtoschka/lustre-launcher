import { useCallback, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  IconArrowRight, IconBolt, IconCrown, IconDeviceGamepad2, IconEye, IconLoader2, IconNews, IconPalette,
  IconPlus, IconRefresh, IconRocket, IconSearch, IconSparkles, IconTag, IconUsers, IconX,
} from '@tabler/icons-react';
import { StoreSubNav } from './StoreSubNav';
import { getNewsItem, getNewsPage, viewNews, type NewsItem } from '../../api/news';
import { useAuth } from '../../context/AuthContext';
import { hasAdmin } from '../../admin';

type IconT = ComponentType<{ size?: number; className?: string }>;

/** Рубрики ленты: подпись фильтра, метка (классы tl-chip), цвет и значок для карточек без картинки */
const RUBRICS: { id: string; label: string; chip: string; color: string; icon: IconT }[] = [
  { id: 'update', label: 'Обновления', chip: 'common', color: '#22d3ee', icon: IconRocket },
  { id: 'game', label: 'Игры', chip: 'rare', color: '#c084fc', icon: IconDeviceGamepad2 },
  { id: 'cosmetics', label: 'Оформление', chip: 'epic', color: '#ff4fa3', icon: IconPalette },
  { id: 'subscription', label: 'Подписки', chip: 'warn', color: '#ffb020', icon: IconCrown },
  { id: 'community', label: 'Сообщество', chip: 'ok', color: '#34d399', icon: IconUsers },
  { id: 'general', label: 'Общее', chip: 'age', color: '#ff4fa3', icon: IconNews },
];
const GENERAL = RUBRICS[RUBRICS.length - 1];
const rubricOf = (id: string) => RUBRICS.find((r) => r.id === id) ?? GENERAL;

const PAGE = 12;
const DAY = 86_400_000;

const longDate = (iso: string) => new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
/** «сегодня», «вчера», «3 дн. назад», дальше — дата */
function relDate(iso: string) {
  const d = new Date(iso);
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  if (d.getTime() >= start.getTime()) return 'сегодня';
  const days = Math.floor((start.getTime() - d.getTime()) / DAY) + 1;
  if (days <= 1) return 'вчера';
  if (days < 7) return `${days} дн. назад`;
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}
const isFresh = (iso?: string) => !!iso && Date.now() - new Date(iso).getTime() < 2 * DAY;

/** Ссылки в тексте новости — кликабельные (во внешнем браузере) */
function Linkified({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/[^\s<>"]+)/g);
  return (
    <>
      {parts.map((p, i) => (/^https?:\/\//.test(p)
        ? <a key={i} href={p} target="_blank" rel="noopener noreferrer" className="break-all text-accent underline decoration-accent/40 underline-offset-2 hover:decoration-accent">{p}</a>
        : <span key={i}>{p}</span>))}
    </>
  );
}

/** Метки: рубрика, «важное», «новое», «для вас» */
function Badges({ item }: { item: NewsItem }) {
  const r = rubricOf(item.category);
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className={`tl-chip ${r.chip}`}>{r.label}</span>
      {item.important && <span className="tl-chip nsfw"><IconBolt size={10} className="mr-0.5 inline align-[-1px]" />Важное</span>}
      {isFresh(item.created_at) && <span className="tl-chip ok">Новое</span>}
      {item.for_you && <span className="tl-chip rare"><IconSparkles size={10} className="mr-1 inline align-[-1px]" />Для вас</span>}
    </div>
  );
}

/** Дата и просмотры */
function Footer({ item, children }: { item: NewsItem; children?: ReactNode }) {
  return (
    <div className="tl-term flex items-center gap-3 text-[14px] text-[var(--muted-2)]">
      {item.created_at && <time dateTime={item.created_at} title={longDate(item.created_at)}>{relDate(item.created_at)}</time>}
      {!!item.views && (
        <span className="flex items-center gap-1" title="Просмотры"><IconEye size={13} /> {item.views.toLocaleString('ru-RU')}</span>
      )}
      {children && <span className="ml-auto">{children}</span>}
    </div>
  );
}

function Tags({ item }: { item: NewsItem }) {
  if (!item.tags?.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <IconTag size={12} className="text-[var(--muted-2)]" />
      {item.tags.map((t) => <span key={t.id} className="tl-chip age">{t.name}</span>)}
    </div>
  );
}

/** Обложка: картинка новости или заставка цвета рубрики с её значком */
function Cover({ item, big = false }: { item: NewsItem; big?: boolean }) {
  const r = rubricOf(item.category);
  const Icon = r.icon;
  if (item.image_url) {
    return <img src={item.image_url} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-[1.04]" />;
  }
  return (
    <div
      className="flex h-full w-full items-center justify-center"
      style={{
        color: r.color,
        backgroundColor: '#100d16',
        backgroundImage: `radial-gradient(circle at 30% 20%, ${r.color}38, transparent 60%), linear-gradient(rgba(255,255,255,.035) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.035) 1px, transparent 1px)`,
        backgroundSize: 'auto, 22px 22px, 22px 22px',
      }}
    >
      <Icon size={big ? 72 : 40} className="opacity-70 transition-transform duration-500 group-hover:scale-110" />
    </div>
  );
}

const excerpt = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Главная новость — на всю ширину, текст поверх картинки */
function Featured({ item, onRead }: { item: NewsItem; onRead: () => void }) {
  return (
    <article className="tl-panel tl-gcard group relative min-h-[340px] cursor-pointer overflow-hidden lg:min-h-[400px]" onClick={onRead}>
      <div className="absolute inset-0"><Cover item={item} big /></div>
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07050b] via-[#07050b]/80 to-transparent" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#07050b]/85 via-transparent to-transparent" />
      <span className="tl-head absolute left-5 top-5 bg-black/60 px-2 py-1 text-[9px] font-bold uppercase tracking-[.24em] text-accent">// Главное</span>
      <div className="relative flex h-full min-h-[340px] max-w-3xl flex-col justify-end gap-3 p-7 lg:min-h-[400px] lg:p-9">
        <Badges item={item} />
        <h2 className="tl-pixel text-[24px] leading-tight text-white transition-colors group-hover:text-accent lg:text-[30px]" style={{ textShadow: '0 2px 18px rgba(0,0,0,.7)' }}>{item.title}</h2>
        {item.content && <p className="tl-term line-clamp-3 text-[16px] leading-relaxed text-pearl/80">{excerpt(item.content)}</p>}
        <div className="mt-1 flex flex-wrap items-center gap-4">
          <span className="tl-btn solid">Читать <IconArrowRight size={14} /></span>
          <Footer item={item} />
        </div>
      </div>
    </article>
  );
}

function NewsCard({ item, onRead }: { item: NewsItem; onRead: () => void }) {
  const r = rubricOf(item.category);
  return (
    <article className="tl-panel tl-gcard group flex cursor-pointer flex-col overflow-hidden" onClick={onRead}>
      <div className="relative aspect-video overflow-hidden border-b border-[var(--line)]">
        <Cover item={item} />
        <span className="absolute inset-x-0 bottom-0 h-[2px]" style={{ background: r.color, boxShadow: `0 0 12px ${r.color}` }} />
      </div>
      <div className="flex flex-1 flex-col gap-3 p-5">
        <Badges item={item} />
        <h3 className="line-clamp-2 !text-[13px] leading-snug text-white transition-colors group-hover:text-accent">{item.title}</h3>
        {item.content && <p className="tl-term line-clamp-3 text-[15px] leading-relaxed text-pearl/65">{excerpt(item.content)}</p>}
        <div className="mt-auto pt-1">
          <Footer item={item}>
            <span className="tl-head flex items-center gap-1 text-[10px] font-bold uppercase tracking-[.16em] text-[var(--muted)] group-hover:text-accent">
              Читать <IconArrowRight size={12} />
            </span>
          </Footer>
        </div>
      </div>
    </article>
  );
}

function CardSkeleton() {
  return (
    <div className="tl-panel overflow-hidden" aria-hidden>
      <div className="aspect-video animate-pulse bg-white/[0.04]" />
      <div className="space-y-3 p-5">
        <div className="h-4 w-24 animate-pulse bg-white/[0.06]" />
        <div className="h-4 w-4/5 animate-pulse bg-white/[0.06]" />
        <div className="h-3 w-full animate-pulse bg-white/[0.04]" />
        <div className="h-3 w-2/3 animate-pulse bg-white/[0.04]" />
      </div>
    </div>
  );
}

/** Окно чтения новости целиком */
function Reader({ item, onClose, onLink }: { item: NewsItem; onClose: () => void; onLink: (to: string) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-6 backdrop-blur-sm" onClick={onClose}>
      <article className="tl-panel relative flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onClose} title="Закрыть" aria-label="Закрыть" className="absolute right-4 top-4 z-10 flex h-8 w-8 items-center justify-center bg-black/60 text-pearl/80 transition-colors hover:text-white">
          <IconX size={16} />
        </button>
        <div className="custom-scrollbar flex-1 overflow-y-auto">
          <div className="relative h-56 shrink-0 overflow-hidden border-b border-[var(--line)] sm:h-72">
            <Cover item={item} big />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0a0810] to-transparent" />
          </div>
          <div className="relative -mt-12 px-7 pb-7 sm:px-9">
            <Badges item={item} />
            <h2 className="tl-pixel mt-3 text-[24px] leading-tight text-white">{item.title}</h2>
            <div className="mt-3"><Footer item={item}>{item.created_at && <span>{longDate(item.created_at)}</span>}</Footer></div>
            <div className="tl-wrap tl-term mt-5 whitespace-pre-wrap text-[17px] leading-[1.65] text-pearl/85">
              <Linkified text={item.content || ''} />
            </div>
            <div className="mt-7 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-5">
              <Tags item={item} />
              {item.link && (
                <button type="button" onClick={() => onLink(item.link)} className="tl-btn solid">Подробнее <IconArrowRight size={14} /></button>
              )}
            </div>
          </div>
        </div>
      </article>
    </div>,
    document.body,
  );
}

/**
 * Лента новостей платформы: главная новость, рубрики, поиск и «только для вас»; администратору —
 * создание. Лента подгружается порциями при прокрутке, поиск и подборку считает сервер.
 */
export default function NewsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const canPublish = hasAdmin && user?.role === 'admin';
  const [rubric, setRubric] = useState('all');
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState(''); // запрос после паузы в наборе
  const [forYou, setForYou] = useState(false);
  const [items, setItems] = useState<NewsItem[]>([]);
  const [total, setTotal] = useState(0);
  const [forYouCount, setForYouCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [reading, setReadingState] = useState<NewsItem | null>(null);
  const reqId = useRef(0);
  const sentinel = useRef<HTMLDivElement>(null);

  // Открытие новости засчитывает просмотр (сервер считает одного пользователя один раз)
  const setReading = useCallback((n: NewsItem | null) => {
    setReadingState(n);
    if (!n) return;
    void viewNews(n.id).then((views) => {
      if (views === null) return;
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, views } : x)));
      setReadingState((cur) => (cur && cur.id === n.id ? { ...cur, views } : cur));
    });
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setSearch(query.trim()), 350);
    return () => clearTimeout(t);
  }, [query]);

  // Первая страница: при смене рубрики, поиска и «для вас». Ответы устаревших запросов отбрасываются.
  const refresh = useCallback(() => {
    const id = ++reqId.current;
    setLoading(true);
    setError(false);
    getNewsPage({ category: rubric, q: search, forYou, offset: 0, limit: PAGE })
      .then((p) => {
        if (id !== reqId.current) return;
        setItems(p.items);
        setTotal(p.total);
        setHasMore(p.has_more);
        setForYouCount(p.for_you_count);
      }, () => {
        if (id !== reqId.current) return;
        setItems([]);
        setHasMore(false);
        setError(true);
      })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  }, [rubric, search, forYou]);

  useEffect(refresh, [refresh]);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    const id = reqId.current;
    setLoadingMore(true);
    getNewsPage({ category: rubric, q: search, forYou, offset: items.length, limit: PAGE })
      .then((p) => {
        if (id !== reqId.current) return;
        setItems((prev) => [...prev, ...p.items.filter((n) => !prev.some((x) => x.id === n.id))]);
        setHasMore(p.has_more);
        setTotal(p.total);
      }, () => { if (id === reqId.current) setHasMore(false); })
      .finally(() => setLoadingMore(false));
  }, [loading, loadingMore, hasMore, rubric, search, forYou, items.length]);

  // Подгрузка, когда низ ленты приближается к экрану
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) loadMore(); }, { rootMargin: '600px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore]);

  // Переход из уведомления о важной новости: /news?id=… — сразу открываем её
  const [params, setParams] = useSearchParams();
  const openId = Number(params.get('id')) || 0;
  useEffect(() => {
    if (!openId) return;
    let alive = true;
    const found = items.find((n) => n.id === openId);
    (found ? Promise.resolve(found) : getNewsItem(openId)).then((n) => {
      if (!alive) return;
      if (n) setReading(n);
      setParams({}, { replace: true });
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  const filtered = !!search || forYou;
  const showFeatured = !filtered && rubric === 'all';
  const [featured, ...rest] = items;
  const grid = showFeatured ? rest : items;

  const openLink = (to: string) => {
    setReading(null);
    if (/^https?:\/\//i.test(to)) window.open(to, '_blank', 'noopener,noreferrer');
    else navigate(to);
  };

  return (
    <div className="animate-in fade-in pb-12 duration-500 text-left">
      <StoreSubNav />
      <div className="mx-auto max-w-[1240px] px-6 pt-8">
        <header className="tl-panel relative mb-6 overflow-hidden p-8">
          <div aria-hidden className="pointer-events-none absolute inset-0 opacity-70" style={{
            backgroundImage: 'radial-gradient(560px 220px at 90% 0%, rgb(var(--accent-rgb)/.22), transparent 70%), linear-gradient(rgba(255,255,255,.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.03) 1px, transparent 1px)',
            backgroundSize: 'auto, 28px 28px, 28px 28px',
          }} />
          <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="tl-head mb-3 text-[10px] font-bold uppercase tracking-[.3em] text-accent">// Newsroom</p>
              <h1 className="tl-pixel flex items-center gap-3 text-[30px] leading-tight text-white" style={{ textShadow: 'var(--glow)' }}>
                <IconNews size={30} className="text-accent" /> Новости <span className="text-accent">Lustre</span>
              </h1>
              <p className="tl-term mt-2 max-w-xl text-[16px] text-[var(--muted)]">Обновления платформы, новые игры, оформление и подписки. Отмеченное «Для вас» подобрано по вашим интересам.</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {!loading && !error && (
                <span className="tl-term mr-2 text-[15px] text-[var(--muted-2)]">
                  {filtered ? 'Найдено' : 'Всего'}: <span className="text-white">{total}</span>
                </span>
              )}
              {canPublish && (
                <button type="button" onClick={() => navigate('/admin/news')} className="tl-btn solid"><IconPlus size={14} /> Создать</button>
              )}
              <button type="button" title="Обновить" aria-label="Обновить" onClick={refresh} className="tl-btn ghost"><IconRefresh size={14} /></button>
            </div>
          </div>
        </header>

        <div className="mb-8 flex flex-col gap-3 lg:flex-row lg:items-center">
          <div className="tl-tabs flex-wrap">
            {[{ id: 'all', label: 'Все' }, ...RUBRICS].map((r) => (
              <button key={r.id} type="button" onClick={() => setRubric(r.id)} className={`tl-tab ${rubric === r.id ? 'active' : ''}`}>{r.label}</button>
            ))}
          </div>
          <div className="flex flex-1 items-center gap-2 lg:justify-end">
            <button type="button" aria-pressed={forYou} onClick={() => setForYou((v) => !v)} disabled={!forYouCount && !forYou}
              className={`tl-chip cursor-pointer disabled:cursor-default disabled:opacity-50 ${forYou ? 'rare' : 'text-[var(--muted)] hover:text-white'}`}>
              <IconSparkles size={10} className="mr-1 inline align-[-1px]" />Для вас{forYouCount ? ` · ${forYouCount}` : ''}
            </button>
            <div className="relative w-full lg:w-72">
              <div className="tl-prefix">
                <span className="at">{query.trim() !== search ? <IconLoader2 size={15} className="animate-spin" /> : <IconSearch size={15} />}</span>
                <input value={query} onChange={(e) => setQuery(e.target.value)} data-search-hotkey="page" placeholder="Поиск по новостям…" className="tl-field dense" />
              </div>
              {query && (
                <button type="button" title="Очистить" aria-label="Очистить поиск" onClick={() => setQuery('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-accent"><IconX size={13} /></button>
              )}
            </div>
          </div>
        </div>

        {loading ? (
          <div className="space-y-6">
            {showFeatured && <div className="tl-panel h-[340px] animate-pulse bg-white/[0.03] lg:h-[400px]" aria-hidden />}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }, (_, i) => <CardSkeleton key={i} />)}
            </div>
          </div>
        ) : items.length === 0 ? (
          <div className="tl-panel p-14 text-center">
            <IconNews className="mx-auto mb-4 text-[var(--muted-2)]" size={32} />
            <p className="tl-head text-[11px] font-bold uppercase tracking-[.2em] text-white">
              {error ? 'Не удалось загрузить новости' : filtered ? 'Ничего не найдено' : 'Новостей пока нет'}
            </p>
            {error && <button type="button" onClick={refresh} className="tl-btn ghost mx-auto mt-5"><IconRefresh size={14} /> Повторить</button>}
            {filtered && !error && (
              <button type="button" onClick={() => { setQuery(''); setForYou(false); }} className="tl-btn ghost mx-auto mt-5">Сбросить поиск</button>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {showFeatured && featured && <Featured item={featured} onRead={() => setReading(featured)} />}
            {grid.length > 0 && (
              <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                {grid.map((n) => <NewsCard key={n.id} item={n} onRead={() => setReading(n)} />)}
                {loadingMore && Array.from({ length: 3 }, (_, i) => <CardSkeleton key={`s${i}`} />)}
              </div>
            )}
            <div ref={sentinel} />
            {hasMore && !loadingMore && (
              <button type="button" onClick={loadMore} className="tl-btn ghost mx-auto flex">Показать ещё</button>
            )}
            {!hasMore && items.length > PAGE && (
              <p className="tl-head text-center text-[10px] font-bold uppercase tracking-[.24em] text-[var(--muted-2)]">// Это все новости</p>
            )}
          </div>
        )}
      </div>

      {reading && <Reader item={reading} onClose={() => setReading(null)} onLink={openLink} />}
    </div>
  );
}
