import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  IconArrowRight, IconBolt, IconCalendarEvent, IconCheck, IconChevronLeft, IconCoin, IconCrown,
  IconKey, IconLoader2, IconMinus, IconPalette, IconSparkles, IconTag, IconUsersGroup,
  IconCloudUpload, IconDeviceDesktopAnalytics, IconLayoutDashboard, IconTypography, IconSquareRounded,
} from '@tabler/icons-react';
import { useAuth } from '../../context/AuthContext';
import { proNick } from '../../utils/proNick';
import { useDialog } from '../../components/Dialogs';
import { Slot } from '../../utils/extSlots';
import AvatarFrame from '../../components/AvatarFrame';
import ProBadge, { PRO_NICK_CLASS } from '../../components/ProBadge';
import {
  getSubscription, cancelPro, redeemProPromo, getPublicPrices, guestStatus, startProTrial,
  type SubscriptionStatus, type ProPlan, type ProPlanId, type ProBenefit, type CoinPackage,
} from '../../api/subscriptions';
import { buyOnGGSEL, useBuyLinks, useOnlinePayment } from '../../utils/ggselBuy';
import { createProPayment, openPaymentUrl, type PaymentOrderView } from '../../api/payments';
import { PaymentModal } from '../../components/PaymentModal';
import { apiErrorMessage } from '../../api/errors';
import { Loading } from '../../components/Loading';
import { currencyWord } from '../../utils/currency';
import CurrencyIcon from '../../components/icons/CaratIcon';
import { sellerLine, useSellerInfo } from '../../api/legal';

// Страница Lustre Pro: что даёт подписка (на примере профиля самого пользователя), статус
// действующей подписки, тарифы, сравнение, промокод и ответы на вопросы. Все цифры — с сервера
// (тарифы, преимущества, выплаты); таблица сравнения повторяет константы controllers/pro.go.

const nf = (n: number) => new Intl.NumberFormat('ru-RU').format(n);
const fmtDate = (iso?: string | null) =>
  iso ? new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' }) : '';

const GOLD = '#fbbf24';

/** Группы преимуществ: ключи из ProBenefits() на сервере */
const GROUPS: { id: string; title: string; icon: ReactNode; keys: string[] }[] = [
  { id: 'look', title: 'Внешний вид', icon: <IconPalette size={16} />, keys: ['identity', 'nick', 'cosmetics', 'banner', 'frame', 'custom_frame', 'showcase_pro'] },
  { id: 'more', title: 'Больше возможностей', icon: <IconUsersGroup size={16} />, keys: ['overlay', 'cloud_saves', 'groups', 'showcase', 'favorites', 'collections', 'upload', 'chat_files', 'early', 'season', 'quest', 'support'] },
  { id: 'coins', title: 'Плоды изгнания', icon: <IconCoin size={16} />, keys: ['bonus', 'gift', 'coins'] },
];

// Без подписки / с Pro — константы лимитов из controllers/pro.go
const COMPARE: { f: string; free: string | false; pro: string }[] = [
  { f: 'Бейдж Pro у ника', free: false, pro: 'Да' },
  { f: 'Свой цвет или градиент ника', free: false, pro: 'Любой, можно переливающийся' },
  { f: 'Анимированные рамки аватара', free: false, pro: '7 на выбор' },
  { f: 'Своя рамка-картинка', free: false, pro: 'PNG/GIF до 2048 px' },
  { f: 'Эксклюзивные темы и баннер', free: false, pro: 'Да' },
  { f: 'Pro-витрины профиля', free: false, pro: 'Статистика, топ игр, редкие достижения, картинка' },
  { f: 'Pro-оверлей в игре', free: 'Друзья, чат, заметки', pro: '+ монитор, гайды, достижения, таймер' },
  { f: 'Облачные сохранения игр', free: false, pro: '2 ГБ, 20 версий + 5 закреплённых' },
  { f: 'Ежедневный бонус', free: '+250', pro: '+500' },
  { f: 'Ежемесячная выплата', free: false, pro: '150–300 плодов' },
  { f: 'Лимит плодов изгнания', free: '100 000', pro: '1 000 000' },
  { f: 'Группы / участников в группе', free: '5 / 10', pro: '30 / 50' },
  { f: 'Витрины / игры в избранном', free: '3 / 5', pro: '6 / 10' },
  { f: 'Коллекции', free: '10', pro: '50' },
  { f: 'Аватар и баннер', free: 'до 10 МБ', pro: 'до 25 МБ' },
  { f: 'Видео / файлы в чате', free: '50 / 25 МБ', pro: '200 / 100 МБ' },
];

const FAQ: { q: string; a: string }[] = [
  { q: 'Можно попробовать бесплатно?', a: 'Да: 7 дней Lustre Pro без оплаты — один раз на аккаунт, нужна подтверждённая почта. Когда неделя закончится, Pro отключится сам, ничего не спишется.' },
  { q: 'Подписка продлевается автоматически?', a: 'Нет. Списаний без вашего участия не будет: продлить можно на этой же странице, новый срок прибавится к текущему.' },
  { q: 'Как работает ежемесячная выплата?', a: 'Раз в 30 дней на счёт приходят плоды изгнания по тарифу: 300 на месячном, 150 на квартальном и годовом. Выплата начисляется, когда вы заходите в Lustre.' },
  { q: 'Как работают облачные сохранения?', a: 'После того как вы закрыли игру, лаунчер сам загружает изменившиеся сохранения в облако. Если вы играли на другом компьютере, перед запуском он предложит скачать более новую версию, а текущие сохранения прежде отложит в локальную копию. Хранится до 20 последних версий каждой игры, всего до 2 ГБ на аккаунт; важные версии можно закрепить — они не удалятся.' },
  { q: 'Что такое Pro-оверлей?', a: 'Оверлей поверх игры (по умолчанию Shift+Tab) с вкладками для Pro: монитор системы — загрузка процессора, памяти и видеокарты NVIDIA с температурой, а по желанию маленький счётчик в углу экрана; гайды и прохождения прямо поверх игры; достижения текущей игры; таймер и секундомер; скриншоты сессии с отправкой другу в чат. Без Pro остаётся обычный оверлей с друзьями, чатом и заметками.' },
  { q: 'Как настроить ник и рамку?', a: 'Профиль → Оформление. В блоке «Ник» — готовые стили или свой цвет и градиент из 2–3 цветов, в том числе переливающийся. Ниже — 7 анимированных рамок Pro и загрузка своей рамки: PNG или GIF, квадрат от 256 до 2048 px с прозрачной серединой.' },
  { q: 'Что показывают Pro-витрины?', a: 'В профиле появляется Pro-витрина: сколько часов вы провели в играх, топ недели и самые редкие достижения Steam. В настройках витрин можно добавить отдельные Pro-витрины: статистику, топ игр по времени, редчайшие достижения или свою картинку. Видны они тем, кому открыта ваша библиотека.' },
  { q: 'Что будет после окончания подписки?', a: 'Бейдж, цвет ника, рамки и баннер Pro отключатся, Pro-витрины скроются, оверлей станет обычным, лимиты вернутся к обычным. Новые сохранения перестанут уходить в облако — уже сохранённые останутся, их можно скачать. Всё купленное в магазине останется в инвентаре, а оформление вернётся, как только вы продлите Pro.' },
  { q: 'Как оплатить?', a: 'Нажмите «Оформить» у тарифа — откроется страница оплаты RollyPay: СБП или криптовалюта (CryptoBot, xRocket). Подписка включится сразу после оплаты. Можно и купить ключ Lustre Pro на GGSEL и ввести его в блоке «Коды» на этой странице.' },
  { q: 'Игры станут доступнее?', a: 'Нет — все игры в Lustre и так бесплатны. Pro даёт оформление, повышенные лимиты и плоды изгнания.' },
];

/** «Новое в Pro»: свежие возможности подписки с живыми примерами (ник, рамки) */
function WhatsNew({ name, avatarUrl }: { name: string; avatarUrl?: string }) {
  const nick = proNick({ is_pro: true, nick_style: 'grad:#22D3EE,#A855F7,#FF2D8F;anim' });
  const card = 'tl-panel relative overflow-hidden p-5 flex flex-col gap-3';
  const head = 'tl-head flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.14em] text-white';
  const text = 'tl-term text-[15px] leading-relaxed text-[var(--muted)]';
  return (
    <section className="mb-12">
      <SecHead hint="обновление подписки">Новое в <span style={{ color: GOLD }}>Pro</span></SecHead>
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        <div className={card}>
          <p className={head}><IconTypography size={15} style={{ color: GOLD }} /> Свой цвет ника</p>
          <div className="border border-[var(--line)] bg-black/30 px-4 py-3">
            <span className={`tl-head text-[18px] font-bold uppercase tracking-[0.08em] ${nick.className}`} style={nick.style}>{name}</span>
          </div>
          <p className={text}>Любой цвет или градиент из 2–3 цветов, можно переливающийся. Виден в чате, комментариях, профиле и у друзей.</p>
        </div>

        <div className={card}>
          <p className={head}><IconSquareRounded size={15} style={{ color: GOLD }} /> 7 анимированных рамок</p>
          <div className="flex items-center gap-4 border border-[var(--line)] bg-black/30 px-4 py-3">
            {['pro-aurora', 'pro-plasma', 'pro-glitch', 'pro-goldflow'].map((id) => (
              <AvatarFrame key={id} avatarUrl={avatarUrl} frameId={id} size="small" />
            ))}
          </div>
          <p className={text}>Северное сияние, плазма, призма, глитч и другие — плюс своя рамка-картинка PNG или GIF.</p>
        </div>

        <div className={card}>
          <p className={head}><IconDeviceDesktopAnalytics size={15} style={{ color: GOLD }} /> Pro-оверлей в игре</p>
          <ul className="tl-term flex flex-col gap-1 text-[15px] text-pearl/85">
            <li>· монитор системы и счётчик в углу экрана</li>
            <li>· гайды и прохождения поверх игры</li>
            <li>· достижения, таймер и секундомер</li>
            <li>· скриншоты сессии — другу в чат</li>
          </ul>
        </div>

        <div className={card}>
          <p className={head}><IconLayoutDashboard size={15} style={{ color: GOLD }} /> Pro-витрины профиля</p>
          <p className={text}>Часы в играх, топ недели, самые редкие достижения Steam и своя картинка или GIF прямо в профиле.</p>
        </div>

        <div className={card}>
          <p className={head}><IconCloudUpload size={15} style={{ color: GOLD }} /> Облако — 2 ГБ</p>
          <p className={text}>Сохранения игр в облаке: 20 версий на игру и до 5 закреплённых, которые не удалятся. Перед обновлением игры лаунчер сохраняет их сам.</p>
        </div>

        <div className={card}>
          <p className={head}><IconSparkles size={15} style={{ color: GOLD }} /> 7 дней бесплатно</p>
          <p className={text}>Не уверены — попробуйте: неделя Pro без оплаты для новых подписчиков, отключится сама, ничего не спишется.</p>
        </div>
      </div>
    </section>
  );
}

function SecHead({ children, hint }: { children: ReactNode; hint?: string }) {
  return (
    <div className="tl-sec-head">
      <span className="bar" />
      <h2>{children}</h2>
      {hint && <span className="tag">{hint}</span>}
      <span className="line" />
    </div>
  );
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/**
 * Профиль самого пользователя без Pro и с Pro. Без подписки карточка сначала показывает
 * обычный вид и через мгновение «включает» Pro — видно, что именно изменится; переключатель
 * позволяет сравнить ещё раз.
 */
function ProPreview({ name, avatarUrl, frameId, active, baseBonus, proBonus }: {
  name: string; avatarUrl?: string; frameId: string; active: boolean; baseBonus: number; proBonus: number;
}) {
  const [pro, setPro] = useState(active || reducedMotion());
  useEffect(() => {
    if (active || pro) return;
    const t = window.setTimeout(() => setPro(true), 1100);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const ease = 'transition-all duration-700 ease-out';
  return (
    <div className="hero-keyart-float relative">
      {/* золотое свечение — разгорается, когда включается Pro */}
      <span
        aria-hidden
        className={`pointer-events-none absolute -inset-6 rounded-[32px] blur-[50px] ${ease}`}
        style={{ background: 'radial-gradient(closest-side, rgba(251,191,36,.35), rgb(var(--accent-rgb)/.18), transparent)', opacity: pro ? 1 : 0 }}
      />
      <div className={`tl-panel relative overflow-hidden p-6 ${ease}`} style={{ borderColor: pro ? `${GOLD}aa` : 'var(--line)' }}>
        {pro && <span aria-hidden className="hero-keyart-glint pointer-events-none absolute inset-y-0 left-0" />}
        <div className="relative flex items-center justify-between gap-3">
          <p className="tl-head text-[10px] font-bold uppercase tracking-[.24em]" style={{ color: pro ? GOLD : 'var(--muted)' }}>
            {active ? 'Так вас видят сейчас' : pro ? 'Так вас увидят с Pro' : 'Так вас видят сейчас'}
          </p>
          {!active && (
            <div role="tablist" aria-label="Сравнить вид профиля" className="flex border border-[var(--line)] bg-black/30 p-0.5">
              {[{ v: false, t: 'Без Pro' }, { v: true, t: 'С Pro' }].map((o) => (
                <button
                  key={o.t}
                  type="button"
                  role="tab"
                  aria-selected={pro === o.v}
                  onClick={() => setPro(o.v)}
                  className="tl-head px-2.5 py-1 text-[9px] font-bold uppercase tracking-[.14em] transition-colors"
                  style={pro === o.v ? { background: o.v ? GOLD : 'rgba(255,255,255,.12)', color: o.v ? '#1a1206' : '#fff' } : { color: 'var(--muted)' }}
                >
                  {o.t}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="relative mt-5 flex items-center gap-4">
          <div className={ease} style={{ transform: pro ? 'scale(1.06)' : 'scale(1)' }}>
            <AvatarFrame avatarUrl={avatarUrl} frameId={pro ? frameId : 'none'} size="medium" isPro={pro} />
          </div>
          <div className="min-w-0">
            <p className={`truncate text-lg font-black ${pro ? PRO_NICK_CLASS : 'text-white'}`}>{name}</p>
            <div className={`mt-1.5 flex h-6 items-center gap-2 ${ease}`} style={{ opacity: pro ? 1 : 0, transform: pro ? 'none' : 'translateY(6px)' }}>
              <ProBadge size="md" />
            </div>
          </div>
        </div>

        <div className="relative mt-5 space-y-2">
          <div className="flex items-start gap-3 border border-[var(--line)] bg-black/25 px-3 py-2.5">
            <span className={`tl-head shrink-0 text-[10px] font-bold ${pro ? PRO_NICK_CLASS : 'text-white'}`}>{name}</span>
            <span className="tl-term text-[14px] text-pearl/75">так выглядит ник в чате и комментариях</span>
          </div>
          <div className="flex items-center gap-3 border border-[var(--line)] bg-black/25 px-3 py-2.5">
            <span style={{ color: GOLD }}><CurrencyIcon size={14} /></span>
            <span className="tl-term text-[14px] text-pearl/75">Ежедневный бонус</span>
            <span className={`tl-num ml-auto text-[14px] ${ease}`} style={{ color: pro ? GOLD : '#fff', textShadow: pro ? '0 0 12px rgba(251,191,36,.6)' : 'none' }}>
              +{nf(pro ? proBonus : baseBonus)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Pro в цифрах: крупные множители, которые читаются за секунду */
function ValueStrip({ items }: { items: { big: string; label: string; sub: string }[] }) {
  return (
    <section className="mb-12 grid grid-cols-2 gap-3 md:grid-cols-4">
      {items.map((it) => (
        <div key={it.label} className="tl-panel relative overflow-hidden p-5">
          <span aria-hidden className="pointer-events-none absolute -right-8 -top-10 h-28 w-28 rounded-full blur-[50px]" style={{ background: 'rgba(251,191,36,.12)' }} />
          <p className="tl-pixel relative text-[26px] leading-none" style={{ color: GOLD, textShadow: '0 0 18px rgba(251,191,36,.45)' }}>{it.big}</p>
          <p className="tl-head relative mt-3 text-[10px] font-bold uppercase tracking-[.16em] text-white">{it.label}</p>
          <p className="tl-term relative mt-1 text-[14px] text-[var(--muted)]">{it.sub}</p>
        </div>
      ))}
    </section>
  );
}

const perDayFmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
/** Цена тарифа в день — так месячный платёж проще сравнить с чем угодно */
const perDay = (p: ProPlan) => perDayFmt.format(p.price / (p.months * 30.4));

/** Статус действующей подписки: сколько осталось, когда выплата, что включено */
function ProStatus({ status, onExtend, onCancel }: { status: SubscriptionStatus; onExtend: () => void; onCancel: () => void }) {
  const plan = status.plans.find((p) => p.id === status.pro_plan);
  const totalDays = Math.max(status.days_left, (plan?.months || 1) * 30);
  const pct = Math.max(4, Math.min(100, Math.round((status.days_left / totalDays) * 100)));
  const ending = status.days_left <= 5;
  return (
    <section className="tl-panel mb-10 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <IconCrown size={18} style={{ color: GOLD }} />
        <h2 className="tl-head text-[12px] font-bold uppercase tracking-[.16em] text-white">Ваша подписка</h2>
        {plan && <span className="tl-chip legendary">{plan.title}</span>}
        <div className="ml-auto flex gap-2">
          <button type="button" onClick={onExtend} className="tl-btn solid">Продлить</button>
          <button type="button" onClick={onCancel} className="tl-btn ghost">Отключить</button>
        </div>
      </div>

      <div className="mt-5">
        <div className="flex items-baseline justify-between gap-3">
          <span className="tl-term text-[16px] text-white">
            Осталось <b className="tl-num text-[20px]" style={{ color: ending ? '#ff5b8a' : GOLD }}>{status.days_left}</b> дн.
          </span>
          <span className="tl-term text-[14px] text-[var(--muted)]">до {fmtDate(status.pro_until)}</span>
        </div>
        <div className="mt-2 h-2 overflow-hidden border border-[var(--line)] bg-black/30">
          <div className="h-full" style={{ width: `${pct}%`, background: ending ? '#ff5b8a' : `linear-gradient(90deg, ${GOLD}, var(--pink))` }} />
        </div>
        {ending && <p className="tl-term mt-2 text-[14px] text-[#ff8fb0]">Подписка скоро закончится — продлите, и новый срок прибавится к текущему.</p>}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="tl-stat">
          <div className="n">+{nf(status.gift_per_month)}</div>
          <div className="l">выплата в месяц</div>
        </div>
        <div className="tl-stat">
          <div className="n" style={{ fontSize: 18 }}>{status.gift_next_at ? fmtDate(status.gift_next_at) : '—'}</div>
          <div className="l">следующая выплата</div>
        </div>
        <div className="tl-stat">
          <div className="n">{status.gift_months_done}</div>
          <div className="l">выплат получено</div>
        </div>
      </div>
    </section>
  );
}

function PlanCard({ plan, current, busy, onBuy, onGGSEL }: { plan: ProPlan; current: boolean; busy: boolean; onBuy: () => void; onGGSEL?: () => void }) {
  const hot = plan.highlight;
  return (
    <div
      className={`tl-panel relative flex flex-col p-6 transition-transform duration-300 hover:-translate-y-1 ${hot ? 'tl-hot md:-my-3 md:py-9' : ''}`}
      style={hot ? {
        borderColor: 'var(--pink)',
        background: 'linear-gradient(180deg, rgb(var(--accent-rgb) / .16), transparent 60%)',
        boxShadow: '0 0 0 1px rgb(var(--accent-rgb) / .35), 0 24px 60px -20px rgb(var(--accent-rgb) / .55)',
      } : undefined}
    >
      {hot && plan.badge && (
        <span className="tl-head absolute -top-3 left-1/2 -translate-x-1/2 whitespace-nowrap px-3 py-1 text-[9px] font-bold uppercase tracking-[.2em] text-white" style={{ background: 'var(--pink)', boxShadow: 'var(--glow)' }}>
          {plan.badge}
        </span>
      )}
      <div className="flex items-center gap-2">
        <h3 className="tl-head text-[12px] font-bold uppercase tracking-[.14em] text-white">{plan.title}</h3>
        {plan.badge && !hot && <span className="tl-chip ok ml-auto">{plan.badge}</span>}
        {current && !plan.badge && <span className="tl-chip legendary ml-auto">Ваш тариф</span>}
      </div>

      <div className="mt-5 flex flex-wrap items-end gap-2">
        <span className="tl-num text-[34px] leading-none text-white">{nf(plan.price)} ₽</span>
        {plan.old_price > plan.price && <span className="tl-num pb-1 text-[16px] text-[var(--muted)] line-through">{nf(plan.old_price)} ₽</span>}
      </div>
      <p className="tl-term mt-2 text-[15px] text-[var(--muted)]">
        {plan.months > 1 ? `${nf(plan.per_month)} ₽ в месяц · ${plan.months} мес.` : 'на 1 месяц'}
      </p>
      <p className="tl-term mt-1 text-[15px] text-white">≈ <b className="tl-num" style={{ color: GOLD }}>{perDay(plan)} ₽</b> в день</p>
      {plan.save_pct > 0 && (
        <p className="tl-head mt-2 text-[10px] font-bold uppercase tracking-[.14em]" style={{ color: 'var(--green2)' }}>
          −{plan.save_pct}% · экономия {nf(plan.save_total)} ₽
        </p>
      )}

      <div className="mt-5 flex items-center gap-3 border px-3.5 py-3" style={{ borderColor: 'rgba(251,191,36,.35)', background: 'rgba(251,191,36,.06)' }}>
        <span style={{ color: GOLD }}><CurrencyIcon size={16} /></span>
        <div className="min-w-0">
          <p className="tl-term text-[15px] text-white">+{nf(plan.gift_per_month)} плодов каждый месяц</p>
          {plan.months > 1 && <p className="tl-term text-[13px] text-[var(--muted-2)]">всего до {nf(plan.gift_total)} за срок</p>}
        </div>
      </div>

      <button type="button" onClick={onBuy} disabled={busy} className={`tl-btn mt-6 h-11 w-full justify-center ${hot ? 'solid tl-shine' : ''} disabled:opacity-50`}>
        {busy ? <IconLoader2 size={14} className="animate-spin" /> : current ? 'Продлить' : 'Оформить'}
      </button>
      {onGGSEL && (
        <button type="button" onClick={onGGSEL} disabled={busy} className="tl-term text-[13px] tl-muted hover:text-white mt-2 self-center inline-flex items-center gap-1.5 disabled:opacity-50">
          <IconKey size={13} /> или ключом на GGSEL
        </button>
      )}
    </div>
  );
}

function BenefitGroup({ title, icon, items }: { title: string; icon: ReactNode; items: ProBenefit[] }) {
  if (!items.length) return null;
  return (
    <div className="tl-panel p-5">
      <h3 className="tl-head mb-4 flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.16em] text-white">
        <span className="text-accent">{icon}</span> {title}
      </h3>
      <ul className="space-y-3">
        {items.map((b) => (
          <li key={b.key} className="flex items-start gap-2.5">
            <IconCheck size={14} className="mt-1 shrink-0" style={{ color: GOLD }} />
            <span className="tl-term text-[15px] leading-snug">
              <span className="text-white">{b.title}</span>
              {b.hint && <span className="block text-[14px] text-[var(--muted)]">{b.hint}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function SubscriptionsPage() {
  const navigate = useNavigate();
  const dialog = useDialog();
  const { user, updateProfile, refreshUser } = useAuth();

  const [status, setStatus] = useState<SubscriptionStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<ProPlanId | null>(null);
  const buyLinks = useBuyLinks();
  const onlinePayment = useOnlinePayment();
  const [paying, setPaying] = useState<PaymentOrderView | null>(null);
  const [promo, setPromo] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [code, setCode] = useState('');
  const [codeBusy, setCodeBusy] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const plansRef = useRef<HTMLDivElement>(null);
  const heroRef = useRef<HTMLElement>(null);
  // липкая кнопка «Оформить»: только когда не видно ни hero, ни тарифов
  const [stickyCta, setStickyCta] = useState(false);
  const seller = useSellerInfo();

  // пакеты валюты и (для гостя) тарифы — из публичных цен: страница открыта без входа
  const [packages, setPackages] = useState<CoinPackage[]>([]);
  const load = async () => {
    const pub = await getPublicPrices().catch(() => null);
    if (pub) setPackages(pub.packages || []);
    if (!user) { setStatus(pub ? guestStatus(pub) : null); return; }
    await getSubscription().then(setStatus).catch(() => setStatus(pub ? guestStatus(pub) : null));
  };
  useEffect(() => { void load().finally(() => setLoading(false)); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [user?.id]);

  // ежемесячная выплата начислилась при открытии страницы — сообщаем
  useEffect(() => {
    if (status?.gift_granted && status.gift_amount > 0) {
      dialog.alert({ title: 'Ежемесячная выплата', message: `Начислено +${nf(status.gift_amount)} ${currencyWord(status.gift_amount)}`, tone: 'success' });
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.gift_granted]);

  const benefitsBy = useMemo(() => {
    const list = status?.benefits || [];
    return GROUPS.map((g) => ({ ...g, items: g.keys.map((k) => list.find((b) => b.key === k)).filter(Boolean) as ProBenefit[] }));
  }, [status?.benefits]);

  const isProNow = !!status?.is_pro;
  useEffect(() => {
    if (loading || isProNow || typeof IntersectionObserver === 'undefined') { setStickyCta(false); return; }
    const targets = [heroRef.current, plansRef.current].filter(Boolean) as Element[];
    if (!targets.length) return;
    const seen = new Map<Element, boolean>();
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => seen.set(e.target, e.isIntersecting));
      setStickyCta(![...seen.values()].some(Boolean));
    }, { threshold: 0.05 });
    targets.forEach((t) => { seen.set(t, true); io.observe(t); });
    return () => io.disconnect();
  }, [loading, isProNow]);

  // Плавная прокрутка в Chromium не идёт, пока окно без фокуса и анимации на паузе (utils/windowIdle.ts):
  // кнопка «Оформить» тогда ничего не делала. Если плавная не сдвинулась — прокручиваем сразу.
  const toPlans = () => {
    const el = plansRef.current;
    if (!el) return;
    if (document.documentElement.dataset.appIdle) { el.scrollIntoView({ block: 'start' }); return; }
    const before = el.getBoundingClientRect().top;
    el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    window.setTimeout(() => {
      if (Math.abs(el.getBoundingClientRect().top - before) < 2) el.scrollIntoView({ block: 'start' });
    }, 350);
  };

  // Оплата через RollyPay (СБП, криптовалюта) прямо из лаунчера; без неё — ключом на GGSEL
  const handleBuy = async (plan: ProPlan) => {
    if (!onlinePayment) { await handleGGSEL(plan); return; }
    if (!user) { navigate('/login'); return; }
    setBusy(plan.id);
    try {
      const order = await createProPayment(plan.id);
      setPaying(order);
      openPaymentUrl(order.payment_url);
    } catch (e: any) {
      dialog.alert({ title: 'Ошибка оплаты', message: apiErrorMessage(e, 'Не удалось создать платёж'), tone: 'info' });
    } finally {
      setBusy(null);
    }
  };

  const handlePaid = async () => {
    setPaying(null);
    try { await refreshUser(); } catch { /* обновится при следующем входе */ }
    await load();
    dialog.alert({ title: 'Подписка оформлена', message: 'Lustre Pro включён. Ежемесячная выплата будет приходить по тарифу.', tone: 'success' });
  };

  const handleFailed = (order: PaymentOrderView) => {
    setPaying(null);
    dialog.alert({
      title: 'Оплата не завершена',
      message: order.status === 'canceled' ? 'Платёж отменён или истёк срок — можно попробовать снова.' : 'Платёж не прошёл — можно попробовать снова.',
      tone: 'info',
    });
  };

  // запасной способ: ключ на GGSEL
  const handleGGSEL = async (plan: ProPlan) => {
    setBusy(plan.id);
    try {
      // после «ОК» — сразу на страницу активации ключа
      if (await buyOnGGSEL(plan.id, `Lustre Pro — ${plan.title}`, buyLinks, dialog)) navigate('/redeem');
    } finally {
      setBusy(null);
    }
  };

  // пробная неделя: Pro включается сразу, без оплаты
  const [trialBusy, setTrialBusy] = useState(false);
  const handleTrial = async () => {
    if (!user) { navigate('/login'); return; }
    setTrialBusy(true);
    try {
      const res = await startProTrial();
      if (res.profile) updateProfile(res.profile);
      try { await refreshUser(); } catch { /* обновится позже */ }
      await load();
      dialog.alert({
        title: 'Lustre Pro включён на 7 дней',
        message: 'Бейдж, оформление, повышенные лимиты и облачные сохранения уже работают. Когда неделя закончится, Pro отключится сам — списаний не будет.',
        tone: 'success',
      });
    } catch (e: any) {
      dialog.alert({ title: 'Пробная неделя недоступна', message: apiErrorMessage(e, 'Не удалось включить пробную неделю'), tone: 'info' });
    } finally {
      setTrialBusy(false);
    }
  };

  const handleCancel = async () => {
    const ok = await dialog.confirm({
      title: 'Отключить Lustre Pro?',
      message: 'Бейдж, оформление и повышенные лимиты перестанут действовать сразу, оставшиеся дни не сохранятся.',
      confirmText: 'Отключить',
      danger: true,
    });
    if (!ok) return;
    const profile = await cancelPro().catch(() => null);
    if (profile) updateProfile(profile);
    load();
  };

  const handlePromo = async () => {
    if (!promo.trim()) return;
    if (!user) { navigate('/login'); return; }
    setPromoBusy(true);
    try {
      const res = await redeemProPromo(promo.trim());
      updateProfile(res.profile);
      dialog.alert({ title: 'Код активирован', message: res.message || `Подписка продлена на ${res.days} дн.`, tone: 'success' });
      setPromo('');
      load();
    } catch (e: any) {
      dialog.alert({ title: 'Код не подошёл', message: e?.response?.data?.error || 'Проверьте код', tone: 'info' });
    } finally {
      setPromoBusy(false);
    }
  };

  // ключ активации (LST-…) или код покупки GGSEL — тот же сервер, что и промокод
  const handleCode = async () => {
    if (!code.trim()) return;
    if (!user) { navigate('/login'); return; }
    setCodeBusy(true);
    try {
      const res = await redeemProPromo(code.trim());
      updateProfile(res.profile);
      dialog.alert({ title: 'Код активирован', message: res.message || `Подписка продлена на ${res.days} дн.`, tone: 'success' });
      setCode('');
      load();
    } catch (e: any) {
      dialog.alert({ title: 'Код не подошёл', message: e?.response?.data?.error || 'Проверьте код', tone: 'info' });
    } finally {
      setCodeBusy(false);
    }
  };

  if (loading || !status) return <Loading label="Lustre Pro" />;

  const isPro = status.is_pro;
  const plans = status.plans || [];
  const minPlan = plans.length ? plans.reduce((a, b) => (a.per_month <= b.per_month ? a : b)) : null;
  // в призывах «Оформить» — цена месячного тарифа, без пересчёта годового в месяц
  const monthPlan = plans.find((p) => p.id === 'month') ?? minPlan;
  const name = user?.profile?.display_name || user?.username || 'Игрок';
  const yearPlan = plans.find((p) => p.id === 'year');
  const baseBonus = status.base_bonus || 250;
  const proBonus = baseBonus * 2;
  const value = [
    { big: '×2', label: 'Ежедневный бонус', sub: `+${nf(proBonus)} вместо +${nf(baseBonus)}` },
    { big: yearPlan ? nf(yearPlan.gift_total) : '150–300', label: 'Плодов в выплатах', sub: yearPlan ? 'до стольких за год — если заходить раз в месяц' : 'каждый месяц' },
    { big: '×10', label: 'Лимит плодов', sub: `${nf(1000000)} вместо ${nf(status.base_limit || 100000)}` },
    { big: '×6', label: 'Групп', sub: '30 групп по 50 участников' },
  ];

  return (
    <div className="min-h-screen bg-main-bg pb-24 text-left text-pearl animate-in fade-in duration-500">
      <div className="mx-auto max-w-6xl px-6 pt-8">
        <button type="button" onClick={() => navigate(-1)} className="tl-btn ghost mb-6"><IconChevronLeft size={14} /> Назад</button>

        <Slot name="subscriptions-top" />

        {/* ВСТУПЛЕНИЕ */}
        <section ref={heroRef} className="tl-panel relative mb-6 overflow-hidden p-8">
          <div aria-hidden className="pointer-events-none absolute inset-0 opacity-70" style={{
            backgroundImage: 'radial-gradient(560px 260px at 95% 0%, rgba(251,191,36,.14), transparent 70%), radial-gradient(520px 240px at 0% 100%, rgb(var(--accent-rgb)/.16), transparent 70%), linear-gradient(rgba(255,255,255,.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.03) 1px, transparent 1px)',
            backgroundSize: 'auto, auto, 28px 28px, 28px 28px',
          }} />
          <div className="relative grid grid-cols-1 items-center gap-8 lg:grid-cols-[1.25fr_1fr]">
            <div>
              <p className="tl-head mb-3 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[.3em]" style={{ color: GOLD }}>
                <IconCrown size={13} /> Lustre Pro
              </p>
              <h1 className="tl-pixel text-[34px] leading-[1.15] text-white md:text-[40px]" style={{ textShadow: 'var(--glow)' }}>
                {isPro
                  ? <>Pro <span className="tl-grad-text">активен</span></>
                  : <>Профиль, который <span className="tl-grad-text">замечают</span></>}
              </h1>
              <p className="tl-term mt-4 max-w-xl text-[17px] leading-relaxed text-[var(--muted)]">
                {isPro
                  ? `Подписка действует до ${fmtDate(status.pro_until)}. Продление прибавится к текущему сроку.`
                  : <>Золотой бейдж и градиентный ник в чате, комментариях и ленте. Эксклюзивные темы и рамки. <span className="text-white">Вдвое больше ежедневного бонуса</span>, плоды изгнания каждый месяц и лимиты в разы выше.</>}
              </p>
              {!isPro && (
                <p className="tl-term mt-2 text-[14px] text-[var(--muted-2)]">Игры в Lustre бесплатны всем — Pro про оформление, бонусы и удобство.</p>
              )}
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button type="button" onClick={toPlans} className="tl-btn solid tl-shine h-12 px-6">
                  {isPro ? 'Продлить' : `Оформить за ${monthPlan ? nf(monthPlan.price) : 149} ₽/мес`} <IconArrowRight size={15} />
                </button>
                {!isPro && status.trial_available && (
                  <button type="button" onClick={() => void handleTrial()} disabled={trialBusy} className="tl-btn h-12 px-5 disabled:opacity-50" style={{ borderColor: GOLD, color: GOLD }}>
                    {trialBusy ? <IconLoader2 size={15} className="animate-spin" /> : <IconSparkles size={15} />} {status.trial_days || 7} дней бесплатно
                  </button>
                )}
                {!isPro && monthPlan && !status.trial_available && (
                  <span className="tl-term text-[15px] text-[var(--muted)]">≈ <b className="tl-num text-white">{perDay(monthPlan)} ₽</b> в день</span>
                )}
                <button type="button" onClick={() => document.getElementById('compare')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="tl-btn ghost h-12 px-5">
                  Сравнить с бесплатным
                </button>
              </div>
              <div className="mt-6 flex flex-wrap gap-2">
                {[
                  { icon: <IconBolt size={12} />, t: 'включается сразу' },
                  { icon: <IconCalendarEvent size={12} />, t: 'без автопродления' },
                  { icon: <IconCheck size={12} />, t: 'отключение в один клик' },
                ].map((c) => (
                  <span key={c.t} className="tl-chip age inline-flex items-center gap-1.5"><span className="text-accent">{c.icon}</span>{c.t}</span>
                ))}
              </div>
            </div>
            <ProPreview
              name={name}
              avatarUrl={user?.profile?.avatar_url}
              frameId={status.pro_frame_id || status.frame_id}
              active={isPro}
              baseBonus={baseBonus}
              proBonus={proBonus}
            />
          </div>
        </section>

        {!isPro && <ValueStrip items={value} />}

        {isPro && <ProStatus status={status} onExtend={toPlans} onCancel={handleCancel} />}

        {/* ТАРИФЫ */}
        <section ref={plansRef} className="mb-12 scroll-mt-6">
          <SecHead hint="цена за весь срок">{isPro ? 'Продлить подписку' : 'Тарифы'}</SecHead>
          <div className="grid grid-cols-1 items-stretch gap-4 pt-3 md:grid-cols-3">
            {plans.map((p) => (
              <PlanCard key={p.id} plan={p} current={isPro && status.pro_plan === p.id} busy={busy === p.id} onBuy={() => void handleBuy(p)} onGGSEL={onlinePayment ? () => void handleGGSEL(p) : undefined} />
            ))}
          </div>
          <p className="tl-term mt-4 text-center text-[14px] text-[var(--muted-2)]">
            Оплата картой или через СБП. Подписка не продлевается сама — списаний без вашего участия не будет.
          </p>
          <p className="tl-term mt-1 text-center text-[13px] text-[var(--muted-2)]">
            Оформляя подписку, вы принимаете{' '}
            <button type="button" onClick={() => navigate('/subscriber-agreement')} className="text-accent hover:underline">соглашение подписчика</button>.
            {seller && <> Продавец: {sellerLine(seller)}{seller.email ? `, ${seller.email}` : ''} · <button type="button" onClick={() => navigate('/legal')} className="text-accent hover:underline">реквизиты</button>.</>}
          </p>
        </section>

        {/* ПАКЕТЫ ВАЛЮТЫ */}
        {packages.length > 0 && (
          <section className="mb-12">
            <SecHead hint="разовая покупка">Пакеты <span style={{ color: GOLD }}>плодов изгнания</span></SecHead>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
              {packages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => navigate(user ? '/shop/packages' : '/login')}
                  className={`tl-panel tl-gcard flex flex-col items-center gap-1.5 p-4 text-center ${p.popular ? 'tl-hot' : ''}`}
                  style={p.popular ? { borderColor: 'var(--pink)' } : undefined}
                >
                  <span className="tl-head text-[10px] font-bold uppercase tracking-[.14em] text-white">{p.title}</span>
                  <span className="flex items-center gap-1.5 tl-num text-[18px] text-white">
                    <span style={{ color: GOLD }}><CurrencyIcon size={14} /></span>{nf(p.coins)}
                  </span>
                  {p.bonus_pct > 0 ? <span className="tl-chip ok">+{p.bonus_pct}% бонус</span> : <span className="tl-chip age">базовый</span>}
                  <span className="tl-num mt-1 text-[20px] text-white">{nf(p.price_rub)} ₽</span>
                  <span className="tl-term text-[13px] text-[var(--muted-2)]">с Pro — {nf(p.price_pro)} ₽</span>
                </button>
              ))}
            </div>
            <p className="tl-term mt-3 text-center text-[14px] text-[var(--muted-2)]">
              Плоды изгнания — внутренняя валюта Lustre для покупки оформления в магазине. Она не выводится и не обменивается на деньги.
            </p>
          </section>
        )}

        {/* ЧТО ВХОДИТ */}
        <WhatsNew name={name} avatarUrl={user?.profile?.avatar_url} />

        <section className="mb-12">
          <SecHead>Что входит в <span style={{ color: GOLD }}>Pro</span></SecHead>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
            {benefitsBy.map((g) => <BenefitGroup key={g.id} title={g.title} icon={g.icon} items={g.items} />)}
          </div>
        </section>

        {/* СРАВНЕНИЕ */}
        <section id="compare" className="mb-12 scroll-mt-6">
          <SecHead>Без подписки и с Pro</SecHead>
          <div className="tl-panel overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse">
              <thead>
                <tr className="tl-head text-[10px] font-bold uppercase tracking-[.16em]">
                  <th className="border-b border-[var(--line)] px-5 py-3 text-left text-[var(--muted)]">Возможность</th>
                  <th className="border-b border-[var(--line)] px-5 py-3 text-left text-[var(--muted)]">Без подписки</th>
                  <th className="border-b px-5 py-3 text-left" style={{ color: GOLD, borderColor: `${GOLD}66`, background: 'rgba(251,191,36,.06)' }}>
                    <span className="inline-flex items-center gap-1.5"><IconCrown size={12} /> Lustre Pro</span>
                  </th>
                </tr>
              </thead>
              <tbody className="tl-term text-[15px]">
                {COMPARE.map((r) => (
                  <tr key={r.f} className="transition-colors hover:bg-white/[0.02]">
                    <td className="border-b border-[var(--line)] px-5 py-3 text-pearl/85">{r.f}</td>
                    <td className="border-b border-[var(--line)] px-5 py-3 text-[var(--muted)]">
                      {r.free === false ? <IconMinus size={14} className="text-[var(--muted-2)]" /> : r.free}
                    </td>
                    <td className="border-b border-[var(--line)] px-5 py-3 text-white" style={{ background: 'rgba(251,191,36,.04)' }}>
                      <span className="inline-flex items-center gap-1.5"><IconCheck size={13} style={{ color: GOLD }} /> {r.pro}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* КОДЫ, ПРОМОКОД И ВОПРОСЫ */}
        <section className="mb-10 grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="flex flex-col gap-4">
          <div id="codes" className="tl-panel h-fit scroll-mt-6 p-6">
            <h3 className="tl-head flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.16em] text-white">
              <IconKey size={15} className="text-accent" /> Коды
            </h3>
            <p className="tl-term mt-2 text-[15px] text-[var(--muted)]">
              Купили Lustre Pro на GGSEL — введите ключ вида LST-XXXX-XXXX-XXXX или код покупки. Подписка продлится сразу.
            </p>
            <div className="mt-4 flex gap-2">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void handleCode(); }}
                placeholder="LST-XXXX-XXXX-XXXX"
                maxLength={64}
                spellCheck={false}
                autoComplete="off"
                className="tl-field min-w-0 flex-1 font-mono uppercase"
              />
              <button type="button" onClick={() => void handleCode()} disabled={!code.trim() || codeBusy} className="tl-btn solid shrink-0 disabled:opacity-50">
                {codeBusy ? <IconLoader2 size={13} className="animate-spin" /> : 'Активировать'}
              </button>
            </div>
          </div>
          <div className="tl-panel h-fit p-6">
            <h3 className="tl-head flex items-center gap-2 text-[11px] font-bold uppercase tracking-[.16em] text-white">
              <IconTag size={15} className="text-accent" /> Промокод
            </h3>
            <p className="tl-term mt-2 text-[15px] text-[var(--muted)]">Промокод продлевает Pro на указанное в нём число дней — ищите их в нашем Telegram-канале.</p>
            <div className="mt-4 flex gap-2">
              <input
                value={promo}
                onChange={(e) => setPromo(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void handlePromo(); }}
                placeholder="КОД"
                maxLength={40}
                className="tl-field min-w-0 flex-1 uppercase"
              />
              <button type="button" onClick={() => void handlePromo()} disabled={!promo.trim() || promoBusy} className="tl-btn solid shrink-0 disabled:opacity-50">
                {promoBusy ? <IconLoader2 size={13} className="animate-spin" /> : 'Применить'}
              </button>
            </div>
          </div>
          </div>

          <div className="tl-panel divide-y divide-[var(--line)]">
            {FAQ.map((item, i) => {
              const open = openFaq === i;
              return (
                <div key={item.q}>
                  <button type="button" onClick={() => setOpenFaq(open ? null : i)} aria-expanded={open}
                    className="tl-head flex w-full items-center gap-3 px-5 py-4 text-left text-[11px] font-bold uppercase tracking-[.1em] text-white hover:text-accent">
                    {item.q}
                    <span className="tl-num ml-auto text-[18px] text-accent transition-transform duration-200" style={{ transform: open ? 'rotate(45deg)' : 'none' }}>+</span>
                  </button>
                  {open && <p className="tl-term px-5 pb-4 text-[15px] leading-relaxed text-[var(--muted)]">{item.a}</p>}
                </div>
              );
            })}
          </div>
        </section>

        {!isPro && (
          <section className="tl-panel relative mb-6 overflow-hidden p-8 text-center">
            <span aria-hidden className="pointer-events-none absolute inset-x-0 -bottom-24 h-48" style={{ background: 'radial-gradient(circle at 50% 100%, rgb(var(--accent-rgb) / .22), transparent 65%)' }} />
            <p className="tl-pixel relative text-[20px] text-white" style={{ textShadow: 'var(--glow)' }}>
              Попробуйте <span className="tl-grad-text">Pro</span>
            </p>
            <p className="tl-term relative mx-auto mt-3 max-w-xl text-[15px] text-[var(--muted)]">
              Месяц — {plans.find((p) => p.id === 'month') ? nf(plans.find((p) => p.id === 'month')!.price) : 149} ₽: бейдж, оформление, +300 плодов изгнания в месяц и двойной ежедневный бонус.
            </p>
            <button type="button" onClick={toPlans} className="tl-btn solid tl-shine relative mt-5 h-12 px-8">
              <IconSparkles size={15} /> Выбрать тариф
            </button>
          </section>
        )}

        {/* липкая кнопка: появляется, когда hero и тарифы ушли из виду */}
        {!isPro && monthPlan && (
          <div
            aria-hidden={!stickyCta}
            className={`sticky bottom-4 z-30 mx-auto flex max-w-xl items-center gap-3 border px-4 py-3 backdrop-blur-md transition-all duration-300 ${stickyCta ? 'opacity-100' : 'pointer-events-none translate-y-4 opacity-0'}`}
            style={{ borderColor: `${GOLD}88`, background: 'rgba(14,10,20,.88)', boxShadow: '0 18px 40px -12px rgba(0,0,0,.8), 0 0 24px -8px rgba(251,191,36,.45)' }}
          >
            <IconCrown size={18} style={{ color: GOLD }} />
            <span className="tl-term min-w-0 text-[15px] text-white">
              Lustre Pro за <b className="tl-num" style={{ color: GOLD }}>{nf(monthPlan.price)} ₽</b>/мес
            </span>
            <button type="button" tabIndex={stickyCta ? 0 : -1} onClick={toPlans} className="tl-btn solid tl-shine ml-auto h-10 shrink-0 px-5">
              Оформить <IconArrowRight size={14} />
            </button>
          </div>
        )}

        {paying && (
          <PaymentModal order={paying} onPaid={handlePaid} onFailed={handleFailed} onClose={() => setPaying(null)} />
        )}
      </div>
    </div>
  );
}
