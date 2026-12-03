import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { IconBook, IconPlus, IconTrash } from '@tabler/icons-react';
import type { CommunityGuide } from '../../../api/community';

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

/** Вкладка «Руководства»: список статей участников; статья открывается на своей странице */
export default function GuidesSection({ communityId, guides, canPost, prompt, canDelete, onDelete }: {
  communityId: number;
  guides: CommunityGuide[];
  canPost: boolean;
  prompt?: ReactNode;
  canDelete: (g: CommunityGuide) => boolean;
  onDelete: (id: number) => void;
}) {
  const navigate = useNavigate();
  return (
    <div className="max-w-4xl space-y-4">
      {canPost && (
        <button type="button" onClick={() => navigate(`/community/${communityId}/guides/new`)} className="tl-btn solid"><IconPlus size={15} /> Написать руководство</button>
      )}
      {prompt}
      {guides.length === 0 ? (
        <div className="tl-panel p-14 text-center">
          <p className="tl-head tl-muted text-[11px] font-bold uppercase tracking-[.2em]">Руководств пока нет</p>
          <p className="tl-term mt-2 text-[15px] text-[var(--muted-2)]">Прохождения, советы, сборки, настройка игры — поделитесь опытом с сообществом</p>
        </div>
      ) : guides.map((g) => (
        <article key={g.ID} className="tl-panel group flex gap-4 p-4">
          <button type="button" onClick={() => navigate(`/community/guide/${g.ID}`)} className="shrink-0">
            {g.cover_url
              ? <img src={g.cover_url} alt="" loading="lazy" className="aspect-video w-40 border border-[var(--line)] object-cover" />
              : <span className="flex aspect-video w-40 items-center justify-center border border-[var(--line)] bg-[var(--panel2)] text-accent"><IconBook size={26} /></span>}
          </button>
          <div className="min-w-0 flex-1">
            <button type="button" onClick={() => navigate(`/community/guide/${g.ID}`)} className="tl-head text-left text-[12px] font-bold text-white hover:text-accent">{g.title}</button>
            {g.summary && <p className="tl-term mt-1 line-clamp-2 text-[15px] text-pearl/80">{g.summary}</p>}
            <p className="tl-term mt-1.5 text-[14px] tl-muted">
              {g.author?.profile?.display_name || g.author?.username || 'Игрок'} · {fmtDate(g.CreatedAt)}
            </p>
          </div>
          {canDelete(g) && (
            <button type="button" onClick={() => onDelete(g.ID)} title="Удалить руководство" className="tl-btn ghost self-start opacity-0 transition-opacity group-hover:opacity-100">
              <IconTrash size={14} />
            </button>
          )}
        </article>
      ))}
    </div>
  );
}
