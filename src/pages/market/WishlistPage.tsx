import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ExternalLink, Heart, Loader2, Plus, Sparkles, Trash2 } from 'lucide-react';
import { StoreSubNav } from './StoreSubNav';
import { useDialog } from '../../components/Dialogs';
import { useAuth } from '../../context/AuthContext';
import { apiErrorMessage } from '../../api/errors';
import { addToWishlist, getWishlist, removeFromWishlist, WISHLIST_CHANGED, type WishlistItem } from '../../api/wishlist';

// Вишлист: игры каталога и игры по ссылке на Steam / itch.io. Когда игру из вишлиста добавят
// в каталог или выйдет её новая версия, лаунчер пришлёт уведомление.

function openExternal(url: string) {
  const electron = (window as any).electron;
  if (electron?.openExternal) { void electron.openExternal(url); return; }
  window.open(url, '_blank', 'noopener,noreferrer');
}

export default function WishlistPage() {
  const navigate = useNavigate();
  const dlg = useDialog();
  const { user } = useAuth();
  const [items, setItems] = useState<WishlistItem[] | null>(null);
  const [link, setLink] = useState('');
  const [adding, setAdding] = useState(false);

  const load = () => { void getWishlist().then(setItems).catch(() => setItems([])); };
  useEffect(() => {
    if (!user) { setItems([]); return; }
    load();
    window.addEventListener(WISHLIST_CHANGED, load);
    return () => window.removeEventListener(WISHLIST_CHANGED, load);
  }, [user?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    if (!link.trim()) return;
    if (!user) { navigate('/login'); return; }
    setAdding(true);
    try {
      const res = await addToWishlist({ url: link.trim() });
      setLink('');
      if (res.already) void dlg.alert({ title: 'Уже в вишлисте', message: `«${res.item.title}» уже ждёт в вашем вишлисте.` });
      else if (res.item.in_catalog) void dlg.alert({ title: 'Игра уже в Lustre', message: `«${res.item.title}» есть в каталоге — добавили её в вишлист, а скачать можно прямо сейчас.` });
    } catch (e) {
      void dlg.alert({ title: 'Не удалось добавить', message: apiErrorMessage(e, 'Проверьте ссылку') });
    } finally {
      setAdding(false);
    }
  };

  const waiting = (items || []).filter((i) => !i.in_catalog);
  const ready = (items || []).filter((i) => i.in_catalog);

  return (
    <div className="animate-in fade-in pb-10 duration-500">
      <StoreSubNav />
      <main className="mx-auto max-w-[1548px] px-6 pt-8">
        <div className="tl-sec-head">
          <span className="bar" />
          <h2 className="flex items-center gap-2"><Heart size={16} /> ВИШЛИСТ</h2>
          <span className="line" />
        </div>

        <section className="tl-panel mb-6 p-5">
          <p className="tl-term text-[15px] leading-relaxed text-pearl/80">
            Ждёте игру, которой ещё нет в Lustre? Вставьте ссылку на её страницу в Steam или на itch.io — когда игра
            появится в каталоге, придёт уведомление. Игры из каталога добавляются кнопкой «В вишлист» на странице игры:
            по ним придёт уведомление о новой версии.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') void add(); }}
              placeholder="https://store.steampowered.com/app/… или https://автор.itch.io/игра"
              className="tl-field min-w-[280px] flex-1"
            />
            <button type="button" onClick={() => void add()} disabled={adding || !link.trim()} className="tl-btn solid disabled:opacity-50">
              {adding ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Добавить
            </button>
          </div>
        </section>

        {items === null ? (
          <div className="flex justify-center py-16"><Loader2 className="animate-spin text-accent" /></div>
        ) : !items.length ? (
          <p className="tl-term py-16 text-center text-[16px] tl-muted">Вишлист пуст — добавьте игру по ссылке или со страницы игры в каталоге.</p>
        ) : (
          <>
            {ready.length > 0 && <Group title="В каталоге" items={ready} onOpen={(i) => i.game_id && navigate(`/games/${i.game_id}`)} />}
            {waiting.length > 0 && <Group title="Ждём в каталоге" items={waiting} onOpen={(i) => i.url && openExternal(i.url)} />}
          </>
        )}
      </main>
    </div>
  );
}

function Group({ title, items, onOpen }: { title: string; items: WishlistItem[]; onOpen: (i: WishlistItem) => void }) {
  return (
    <section className="mb-8">
      <h3 className="tl-head mb-3 text-[11px] font-bold uppercase tracking-[0.2em] tl-muted">{title} · {items.length}</h3>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {items.map((i) => (
          <article key={i.id} className="tl-gcard group flex flex-col">
            <button type="button" onClick={() => onOpen(i)} className="thumb block text-left">
              {i.cover ? <img src={i.cover} alt="" loading="lazy" className="h-full w-full object-cover" /> : <div className="h-full w-full bg-white/5" />}
            </button>
            <div className="body flex flex-1 flex-col text-left">
              <h3 className="truncate" title={i.title}>{i.title}</h3>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                {i.in_catalog
                  ? <span className="tl-chip common">в каталоге</span>
                  : <span className="tl-chip age">{i.store_key.startsWith('steam:') ? 'Steam' : 'itch.io'} · ждём</span>}
                {i.notice_kind === 'updated' && <span className="tl-chip rare"><Sparkles size={10} /> новая версия</span>}
              </div>
              <div className="mt-auto flex items-center gap-2 pt-3">
                <button type="button" onClick={() => onOpen(i)} className="tl-btn flex-1 justify-center">
                  {i.in_catalog ? 'Открыть' : <><ExternalLink size={12} /> В магазине</>}
                </button>
                <button type="button" title="Убрать из вишлиста" onClick={() => void removeFromWishlist(i.id)} className="tl-btn ghost">
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
