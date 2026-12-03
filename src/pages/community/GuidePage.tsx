import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { IconArrowLeft, IconLoader2, IconTrash } from '@tabler/icons-react';
import { deleteCommunityGuide, getCommunityGuide, type Community, type CommunityGuide } from '../../api/community';
import UserLink from '../../components/UserLink';
import { useDialog } from '../../components/Dialogs';
import { useAuth } from '../../context/AuthContext';
import { useAdultGate } from '../../components/AdultGate/AdultGate';
import { canModerate } from '../../utils/roles';
import { safeHtml } from '../../utils/safeHtml';

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '');

/** Руководство из сообщества целиком */
export default function GuidePage() {
  const id = Number(useParams<{ guideId: string }>().guideId);
  const navigate = useNavigate();
  const dialog = useDialog();
  const { user } = useAuth();
  const [guide, setGuide] = useState<CommunityGuide | null>(null);
  const [community, setCommunity] = useState<Community | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading');

  useAdultGate(Boolean(community?.game?.is_adult));

  useEffect(() => {
    if (!id) return;
    let alive = true;
    setStatus('loading');
    getCommunityGuide(id)
      .then((r) => { if (alive) { setGuide(r.guide); setCommunity(r.community); setStatus('ready'); } })
      .catch(() => alive && setStatus('missing'));
    return () => { alive = false; };
  }, [id]);

  if (status === 'loading') {
    return <div className="flex h-full items-center justify-center"><IconLoader2 className="animate-spin text-accent" size={34} /></div>;
  }
  if (status === 'missing' || !guide || !community) {
    return (
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-center p-8">
        <div className="tl-panel p-12 text-center">
          <h1 className="mb-2 text-[20px] text-white">Руководство недоступно</h1>
          <p className="tl-term tl-muted mb-8 text-[16px]">Его удалили или оно в приватном сообществе, куда у вас нет приглашения</p>
          <button type="button" onClick={() => navigate('/community')} className="tl-btn solid">В сообщества</button>
        </div>
      </div>
    );
  }

  const canDelete = user?.id === guide.author_id || user?.id === community.creator_id || canModerate(user?.role);
  const remove = async () => {
    const ok = await dialog.confirm({ title: 'Удалить руководство?', message: `«${guide.title}» будет удалено.`, confirmText: 'Удалить', danger: true });
    if (!ok) return;
    try {
      await deleteCommunityGuide(guide.ID);
      navigate(`/community/${community.ID}`, { state: { tab: 'guides' } });
    } catch (err: any) {
      await dialog.alert({ title: 'Не удалось удалить', message: err?.response?.data?.error || 'Ошибка', danger: true });
    }
  };

  return (
    <div className="mx-auto max-w-[920px] p-8 text-left animate-in fade-in duration-500">
      <button type="button" onClick={() => navigate(`/community/${community.ID}`, { state: { tab: 'guides' } })} className="group mb-6 flex items-center gap-2 tl-head text-[10px] font-bold uppercase tracking-[.2em] text-[var(--muted)] hover:text-accent">
        <IconArrowLeft size={16} className="transition-transform group-hover:-translate-x-1" /> {community.name}
      </button>

      {guide.cover_url && <img src={guide.cover_url} alt="" className="mb-6 aspect-[21/9] w-full border border-[var(--line)] object-cover" />}

      <p className="tl-head text-[10px] font-bold uppercase tracking-[.2em] text-accent">Руководство</p>
      <h1 className="tl-wrap mt-2 text-[28px] leading-tight text-white" style={{ textShadow: 'var(--glow)' }}>{guide.title}</h1>
      <div className="mt-3 flex flex-wrap items-center gap-3 tl-term text-[15px] tl-muted">
        <UserLink username={guide.author?.username} displayName={guide.author?.profile?.display_name} avatarUrl={guide.author?.profile?.avatar_url} className="hover:text-white">
          {guide.author?.profile?.display_name || guide.author?.username || 'Игрок'}
        </UserLink>
        <span>· {fmtDate(guide.CreatedAt)}</span>
        {canDelete && (
          <button type="button" onClick={() => void remove()} className="ml-auto flex items-center gap-1 hover:text-[#ff5b8a]"><IconTrash size={14} /> Удалить</button>
        )}
      </div>
      {guide.summary && <p className="tl-term mt-4 text-[17px] text-pearl/85">{guide.summary}</p>}

      <article className="tl-panel mt-6 p-6">
        <div className="game-content tl-wrap text-[14px] leading-relaxed text-pearl/90" dangerouslySetInnerHTML={{ __html: safeHtml(guide.content) }} />
      </article>
    </div>
  );
}
