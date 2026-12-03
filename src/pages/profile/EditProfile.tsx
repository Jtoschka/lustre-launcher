import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useAuth } from '../../context/AuthContext';
import { useNavigate, useLocation } from 'react-router-dom';
import api from '../../api';
import { useDialog } from '../../components/Dialogs';
import { isCustomThemeId } from '../../components/profileThemes';
import { getShop } from '../../api/shop';
import type { ShopData } from '../../api/shop';
import {
  IconCheck, IconTrash
} from '@tabler/icons-react';
import { parseShowcases, parseTags } from './constants';
import { PROFILE_IMAGE_ACCEPT, type EditProfileForm, type ImageKind } from './constants';
import LayoutBuilder from './components/LayoutBuilder';
import EditProfileTabs, { TAB_INFO, type Tab } from './components/EditProfileTabs';
import InputBlock from './components/InputBlock';
import AvatarPickerSection from './components/AvatarPickerSection';
import FramePickerSection from './components/FramePickerSection';
import NickStyleSection from './components/NickStyleSection';
import LayoutEditor from './components/LayoutEditor';
import BannerPickerSection from './components/BannerPickerSection';
import ThemePickerSection from './components/ThemePickerSection';
import ShowcaseSection from './components/ShowcaseSection';
import TagsEditor from './components/TagsEditor';
import ProfilePreviewCard from './components/ProfilePreviewCard';
import AccountTab from '../settings/components/AccountTab';
import PrivacyTab from '../settings/components/PrivacyTab';
import type { Tab as SettingsTab } from '../settings/constants';
import { Loading } from '../../components/Loading';
import ImageCropper from '../../components/image-cropper/ImageCropper';
import { useProLimits } from '../../api/proLimits';
import { useProfileImages } from './useProfileImages';
import { useProUpgradeDialog } from '../../components/ProUpgradeDialog';

const PANEL_HEAD = 'tl-head text-[11px] font-bold text-white mb-4';
const PANEL_HEAD_STYLE = { textShadow: 'var(--glow-sm)' };
const LABEL = 'tl-head text-[10px] font-bold uppercase tracking-[0.16em] tl-muted flex items-center gap-2 mb-[7px]';

/** Форма редактирования, заполненная текущим профилем (пустые поля — значениями по умолчанию) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- профиль приходит с сервера в свободной форме
function buildForm(user: any): EditProfileForm {
  const p = user?.profile ?? {};
  return {
    display_name: p.display_name || '',
    bio: p.bio || '',
    tags: parseTags(p),
    avatar_url: p.avatar_url || '',
    avatar_frame_url: p.avatar_frame_url || '',
    banner_url: p.banner_url || '',
    frame_id: p.frame_id || 'none',
    theme_id: p.theme_id || 'lustre',
    showcases: parseShowcases(p),
    nick_style: p.nick_style || '',
    profile_layout: p.profile_layout || '',
  };
}

export default function EditProfilePage() {
  const { user, updateProfile } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const dlg = useDialog();
  // ?tab=… — ссылки на нужную вкладку; ?tab=layout — кнопка «Конструктор» со своего профиля.
  // Параметр берём из роутера: в лаунчере адрес живёт после «#» (HashRouter) и window.location.search пуст.
  const urlTab = new URLSearchParams(location.search).get('tab') || '';
  const [activeTab, setActiveTab] = useState<Tab>(() => {
    const alias: Record<string, Tab> = { layout: 'page', showcases: 'page', theme: 'look', look: 'look', page: 'page', privacy: 'privacy', account: 'account' };
    return alias[urlTab] || 'profile';
  });

  const [formData, setFormData] = useState<EditProfileForm>(() => buildForm(user));
  // конструктор страницы во весь экран; кнопка «Конструктор» со своего профиля открывает его сразу
  const [builderOpen, setBuilderOpen] = useState(() => urlTab === 'layout');
  // переход на ?tab=layout, когда настройки уже открыты (страница не монтируется заново)
  useEffect(() => {
    if (urlTab === 'layout') { setActiveTab('page'); setBuilderOpen(true); }
  }, [urlTab, location.key]);
  const closeBuilder = useCallback(() => setBuilderOpen(false), []);
  const initialForm = useMemo(() => buildForm(user), [user]);
  const dirty = useMemo(() => JSON.stringify(formData) !== JSON.stringify(initialForm), [formData, initialForm]);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);

  // После сохранения остаёмся на странице: форма берёт значения, которые вернул сервер
  // (иначе мелкие расхождения нормализации оставляли бы «несохранённые изменения»)
  const justSavedRef = useRef(false);
  useEffect(() => {
    if (!justSavedRef.current) return;
    justSavedRef.current = false;
    setFormData(initialForm);
  }, [initialForm]);
  // «Сохранено» гаснет через пару секунд или при следующей правке
  useEffect(() => {
    if (!saved) return;
    const t = window.setTimeout(() => setSaved(false), 3000);
    return () => window.clearTimeout(t);
  }, [saved]);
  useEffect(() => { if (dirty) setSaved(false); }, [dirty]);

  // Магазин: платные темы/рамки — доступны только купленные
  const [shopData, setShopData] = useState<ShopData | null>(null);
  useEffect(() => {
    getShop().then(setShopData).catch(() => {});
  }, []);
  const shopThemeItemIds = useMemo(
    () => new Set((shopData?.items || []).filter(i => i.type === 'theme').map(i => i.payload)),
    [shopData]
  );
  const ownedShopItemPayloads = useMemo(() => {
    const set = new Set<string>();
    (shopData?.items || []).forEach(i => {
      if (shopData?.owned.includes(i.id)) set.add(`${i.type}:${i.payload}`);
    });
    return set;
  }, [shopData]);
  const isThemeLocked = (themeId: string) => shopThemeItemIds.has(themeId) && !ownedShopItemPayloads.has(`theme:${themeId}`);
  const isFrameLocked = (frameId: string) => !ownedShopItemPayloads.has(`frame:${frameId}`);

  // Купленные предметы для отображения в редакторе (только приобретённое)
  const isOwned = (id: number) => !!shopData?.owned.includes(id);
  const avatarShopItems = useMemo(
    () => (shopData?.items || []).filter(i => i.type === 'avatar' && isOwned(i.id)),
    [shopData]
  );
  const bannerShopItems = useMemo(
    () => (shopData?.items || []).filter(i => i.type === 'banner' && isOwned(i.id)),
    [shopData]
  );
  const imageFrameItems = useMemo(
    () => (shopData?.items || []).filter(i => i.type === 'frame' && /^(https?:\/\/|data:)/i.test(i.payload) && isOwned(i.id)),
    [shopData]
  );
  const customProfileThemes = useMemo(
    () => (shopData?.items || []).filter(i => i.type === 'theme' && i.scope !== 'launcher' && isCustomThemeId(i.payload) && isOwned(i.id)),
    [shopData]
  );
  const shopTagItems = useMemo(
    () => (shopData?.items || []).filter(i => i.type === 'tag' && isOwned(i.id)),
    [shopData]
  );

  // Аватар и баннер: кадрирование, загрузка, удаление старых файлов только после сохранения
  const limits = useProLimits();
  const offerPro = useProUpgradeDialog();
  const isStaff = ['admin', 'manager', 'moderator'].includes(user?.role || '');
  // без Pro: файл больше лимита или GIF — предлагаем подписку (у Pro и персонала лимиты свои)
  const needPro = useCallback((reason: 'size' | 'gif') => {
    if (limits.is_pro || isStaff) return;
    void offerPro(reason === 'gif'
      ? { title: 'Анимированный профиль', message: 'GIF-аватар и GIF-баннер доступны с подпиской Lustre Pro.' }
      : { title: 'Файл слишком большой', message: `Обычный аккаунт загружает аватар и баннер до ${limits.upload_mb} МБ, с подпиской Pro — до 25 МБ.` });
  }, [limits.is_pro, limits.upload_mb, isStaff, offerPro]);
  const images = useProfileImages(
    user?.id ?? 0,
    { avatar_url: initialForm.avatar_url, banner_url: initialForm.banner_url },
    { avatar_url: formData.avatar_url, banner_url: formData.banner_url },
    setFormData,
    limits.upload_mb,
    limits.is_pro || isStaff,
    needPro,
  );
  // быстрый выбор файла по клику на превью справа
  const pickImage = (kind: ImageKind) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = PROFILE_IMAGE_ACCEPT;
    input.onchange = () => { const f = input.files?.[0]; if (f) images.handleFile(kind, f); };
    input.click();
  };

  if (!user) return <Loading />;

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    try {
      const res = await api.put('/user/update', formData);

      // Обновляем состояние в Context, чтобы изменения применились везде сразу;
      // со страницы не уходим — пользователь продолжает редактировать
      justSavedRef.current = true;
      updateProfile(res.data);
      images.commit({ avatar_url: formData.avatar_url, banner_url: formData.banner_url });
      setSaved(true);
    } catch (e: any) {
      justSavedRef.current = false;
      await dlg.alert({ title: 'Ошибка', message: e?.response?.data?.error || 'Не удалось сохранить настройки.', danger: true });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    images.discardDrafts();
    setFormData(initialForm);
    setSaved(false);
  };

  const handleDeleteRequest = async () => {
    const ok = await dlg.confirm({
      title: 'Удалить аккаунт',
      message: 'Удаление аккаунта необратимо. Запрос на удаление оформляется через поддержку.',
      confirmText: 'К поддержке',
      danger: true,
    });
    if (ok) navigate('/support');
  };

  // Вкладки «Аккаунт»/«Приватность» переиспользуют общий контент настроек:
  // приватность открываем здесь, безопасность — в полной странице настроек
  const handleSettingsTab = (tab: SettingsTab) => {
    if (tab === 'privacy') setActiveTab('privacy');
    else navigate('/settings');
  };

  return (
    <div className="relative pb-20 text-left">
      <div className="max-w-[1240px] mx-auto px-6 pt-8">

        <div className="tl-ticker">
          <span className="live">// SETTINGS MODULE</span>
          <span>operator card</span>
          <span>· sync: ok</span>
        </div>

        <div className="tl-sec-head">
          <span className="bar" />
          <h2>НАСТРОЙКИ ПРОФИЛЯ</h2>
          <span className="tag">draft</span>
          <span className="line" />
          <button
            onClick={() => navigate(-1)}
            className="tl-head text-[10px] font-bold uppercase tracking-[0.14em] tl-muted hover:text-white border border-[var(--line)] px-2.5 py-1.5 transition-colors"
          >
            ← к профилю
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)_320px] gap-5 items-start">

          <EditProfileTabs activeTab={activeTab} setActiveTab={setActiveTab} />

          {/* ===== ЦЕНТР: разделы выбранной вкладки ===== */}
          <div className={`min-w-0 flex flex-col gap-[22px] ${activeTab === 'page' ? 'lg:col-span-2' : ''}`}>
            <TabHeader tab={activeTab} />

            {activeTab === 'profile' && (
              <>
                <div id="sec-name" className="tl-panel scroll-mt-24 p-[22px]">
                  <h3 className={PANEL_HEAD} style={PANEL_HEAD_STYLE}>ИМЯ</h3>
                  <InputBlock label="Отображаемое имя" maxLength={32} value={formData.display_name} onChange={(v: string) => setFormData({ ...formData, display_name: v })} />
                  <div className="mt-4">
                    <label className={LABEL}>Никнейм</label>
                    <div className="tl-prefix">
                      <span className="at">@</span>
                      <input className="tl-field" value={user.username} readOnly />
                    </div>
                    <p className="tl-term text-[15px] text-[var(--muted-2)] mt-2">
                      Никнейм — адрес профиля, меняется во вкладке «Аккаунт».
                    </p>
                  </div>
                </div>

                <div id="sec-bio" className="tl-panel scroll-mt-24 p-[22px]">
                  <h3 className={PANEL_HEAD} style={PANEL_HEAD_STYLE}>О СЕБЕ</h3>
                  <label className={LABEL}>
                    Пара строк о себе
                    <span className={`ml-auto tl-term text-[14px] ${formData.bio.length >= 300 ? 'tl-pink' : 'text-[var(--muted-2)]'}`}>{formData.bio.length} / 300</span>
                  </label>
                  <textarea
                    maxLength={300}
                    className="tl-field min-h-[120px] resize-y leading-relaxed"
                    value={formData.bio}
                    onChange={e => setFormData({ ...formData, bio: e.target.value })}
                  />
                  <p className="tl-term text-[15px] text-[var(--muted-2)] mt-2">Видно всем, кто откроет профиль, — в блоке «О себе».</p>
                </div>

                <div id="sec-titles" className="tl-panel scroll-mt-24 p-[22px]">
                  <h3 className={PANEL_HEAD} style={PANEL_HEAD_STYLE}>ТИТУЛЫ У НИКА</h3>
                  <p className="tl-term -mt-1 mb-3 text-[15px] text-[var(--muted-2)]">Плашки под ником в шапке профиля: один свой и до четырёх из магазина.</p>
                  <TagsEditor
                    tags={formData.tags}
                    onChange={(tags) => setFormData({ ...formData, tags })}
                    shopTagItems={shopTagItems}
                  />
                </div>
              </>
            )}

            {activeTab === 'look' && (
              <>
                <div id="sec-avatar" className="scroll-mt-24">
                  <AvatarPickerSection
                    userId={user.id}
                    formData={formData}
                    setFormData={setFormData}
                    avatarShopItems={avatarShopItems}
                    images={images}
                    uploadLimitMB={limits.upload_mb}
                  />
                </div>
                <div id="sec-frame" className="scroll-mt-24">
                  <FramePickerSection
                    userId={user.id}
                    avatarUrl={formData.avatar_url || user?.profile?.avatar_url}
                    formData={formData}
                    setFormData={setFormData}
                    isFrameLocked={isFrameLocked}
                    imageFrameItems={imageFrameItems}
                  />
                </div>
                <div id="sec-banner" className="scroll-mt-24">
                  <BannerPickerSection
                    userId={user.id}
                    formData={formData}
                    setFormData={setFormData}
                    bannerShopItems={bannerShopItems}
                    images={images}
                    uploadLimitMB={limits.upload_mb}
                  />
                </div>
                <div id="sec-nick" className="scroll-mt-24">
                  <NickStyleSection displayName={formData.display_name} formData={formData} setFormData={setFormData} />
                </div>
                <div id="sec-theme" className="scroll-mt-24">
                  <ThemePickerSection
                    formData={formData}
                    setFormData={setFormData}
                    isThemeLocked={isThemeLocked}
                    customProfileThemes={customProfileThemes}
                  />
                </div>
              </>
            )}

            {activeTab === 'page' && (
              <>
                <div id="sec-showcases" className="scroll-mt-24">
                  <ShowcaseSection formData={formData} setFormData={setFormData} />
                </div>
                <div id="sec-layout" className="scroll-mt-24">
                  <LayoutEditor
                    value={formData.profile_layout}
                    onChange={(profile_layout) => setFormData((f) => ({ ...f, profile_layout }))}
                    onOpenBuilder={() => setBuilderOpen(true)}
                  />
                </div>
              </>
            )}

            {activeTab === 'privacy' && (
              <PrivacyTab />
            )}

            {activeTab === 'account' && (
              <>
                <AccountTab user={user} onNavigateTab={handleSettingsTab} />
                <div className="tl-panel tl-danger p-[22px]">
                  <h3 className={PANEL_HEAD} style={PANEL_HEAD_STYLE}>ОПАСНАЯ ЗОНА</h3>
                  <p className="tl-term text-[15px] tl-muted leading-relaxed mb-4">
                    Удаление аккаунта необратимо: исчезнут карточка, витрина, значки и вся история активности. Восстановить данные будет нельзя.
                  </p>
                  <button type="button" onClick={handleDeleteRequest} className="tl-btn danger">
                    <IconTrash size={14} /> Удалить аккаунт
                  </button>
                </div>
              </>
            )}
          </div>

          {/* ===== ПРАВАЯ КОЛОНКА: живое превью карточки ===== */}
          {/* в конструкторе страницы превью карточки не нужно — холсту отдаём всю ширину */}
          {activeTab !== 'page' && (
          <aside className="flex min-w-0 flex-col gap-3 lg:sticky lg:top-24">
            <ProfilePreviewCard
              profile={{ ...user.profile, ...formData }}
              onAvatarClick={() => pickImage('avatar')}
              onBannerClick={() => pickImage('banner')}
              uploadingAvatar={images.uploading.avatar}
              uploadingBanner={images.uploading.banner}
            />
            <p className="tl-term px-1 text-[14px] text-[var(--muted-2)]">Так карточку видят другие. Нажмите на аватар или баннер, чтобы сменить их.</p>
          </aside>
          )}
        </div>
      </div>

      {/* ===== ПОЛОСА СОХРАНЕНИЯ: появляется, когда есть несохранённые изменения ===== */}
      <div
        className={`fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line-2)] bg-[rgba(8,5,15,.94)] backdrop-blur-md transition-transform duration-200 ${dirty || saving || saved ? 'translate-y-0' : 'translate-y-full'}`}
        role="region"
        aria-label="Сохранение настроек профиля"
      >
        <div className="mx-auto flex max-w-[1240px] flex-wrap items-center gap-3 px-6 py-3">
          {saved && !dirty ? (
            <span className="tl-term flex items-center gap-2 text-[16px] text-[var(--green2)]"><IconCheck size={15} /> Настройки сохранены</span>
          ) : (
            <span className="tl-term flex items-center gap-2 text-[16px] text-pearl/85">
              <span className="h-2 w-2 animate-pulse bg-[var(--pink)]" /> Есть несохранённые изменения — до сохранения их видите только вы
            </span>
          )}
          <div className="ml-auto flex gap-2.5">
            <button type="button" onClick={handleReset} disabled={!dirty || saving} className="tl-btn ghost disabled:opacity-40">
              Отменить изменения
            </button>
            <button type="button" onClick={handleSave} disabled={saving || !dirty} className="tl-btn solid disabled:opacity-50">
              <IconCheck size={14} /> {saving ? 'Сохраняем…' : 'Сохранить'}
            </button>
          </div>
        </div>
      </div>

      {builderOpen && (
        <LayoutBuilder
          value={formData.profile_layout}
          onChange={(profile_layout) => setFormData((f) => ({ ...f, profile_layout }))}
          profile={formData}
          onClose={closeBuilder}
          onSave={handleSave}
          saving={saving}
          dirty={dirty}
          saved={saved}
        />
      )}

      {images.cropping && (
        <ImageCropper
          src={images.cropping.src}
          shape={images.cropping.kind}
          onConfirm={images.confirmCrop}
          onClose={images.closeCropper}
        />
      )}
    </div>
  );
}

/** Разделы вкладок — для быстрых переходов в заголовке */
const TAB_SECTIONS: Partial<Record<Tab, { id: string; label: string }[]>> = {
  profile: [{ id: 'sec-name', label: 'Имя' }, { id: 'sec-bio', label: 'О себе' }, { id: 'sec-titles', label: 'Титулы' }],
  look: [
    { id: 'sec-avatar', label: 'Аватар' }, { id: 'sec-frame', label: 'Рамка' }, { id: 'sec-banner', label: 'Баннер' },
    { id: 'sec-nick', label: 'Ник' }, { id: 'sec-theme', label: 'Тема' },
  ],
  page: [{ id: 'sec-showcases', label: 'Витрины' }, { id: 'sec-layout', label: 'Раскладка блоков' }],
};

/** Заголовок вкладки: что в ней настраивается и переходы к разделам */
function TabHeader({ tab }: { tab: Tab }) {
  const info = TAB_INFO[tab];
  const sections = TAB_SECTIONS[tab] || [];
  return (
    <div className="tl-panel p-[18px]">
      <h2 className="tl-head flex items-center gap-2 text-[13px] font-bold uppercase tracking-[.14em] text-white" style={{ textShadow: 'var(--glow-sm)' }}>
        <info.icon size={16} className="text-accent" /> {info.label}
      </h2>
      <p className="tl-term mt-1 text-[16px] tl-muted">{info.hint}</p>
      {sections.length > 1 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
              className="tl-head border border-[var(--line)] px-3 py-1.5 text-[10px] font-bold uppercase tracking-[.12em] text-[var(--muted)] transition-colors hover:border-[var(--line-2)] hover:text-white"
            >
              {s.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
