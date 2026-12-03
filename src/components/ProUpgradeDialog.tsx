import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useDialog } from './Dialogs';
import { useAuth } from '../context/AuthContext';
import { getSubscription, startProTrial } from '../api/subscriptions';
import { apiErrorMessage } from '../api/errors';

export interface ProUpgradeOffer {
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
}

type Offer = { trial: boolean; trialDays: number; monthPrice: number };

// Цена и доступность пробной недели — с сервера, не чаще раза в минуту: окно показывается
// в момент упора в лимит, и лишний запрос перед ним не нужен
let offerCache: { at: number; value: Promise<Offer> } | null = null;
function loadOffer(): Promise<Offer> {
  if (!offerCache || Date.now() - offerCache.at > 60_000) {
    offerCache = {
      at: Date.now(),
      value: getSubscription().then(
        (s) => ({
          trial: !!s.trial_available,
          trialDays: s.trial_days || 7,
          monthPrice: s.plans.find((p) => p.id === 'month')?.price || 0,
        }),
        () => ({ trial: false, trialDays: 7, monthPrice: 0 }),
      ),
    };
  }
  return offerCache.value;
}

/**
 * Всплывающее окно «нужна подписка Pro»: показывается, когда бесплатный пользователь упёрся
 * в лимит. Называет цену; если пробная неделя ещё доступна — предлагает включить её прямо
 * отсюда, иначе ведёт на /subscriptions. true — пользователь согласился (Pro включён или
 * открыта страница подписки).
 */
export function useProUpgradeDialog() {
  const dlg = useDialog();
  const navigate = useNavigate();
  const { user, updateProfile, refreshUser } = useAuth();

  return useCallback(async (offer: ProUpgradeOffer) => {
    const o: Offer = user ? await loadOffer() : { trial: false, trialDays: 7, monthPrice: 0 };
    const base = offer.message.replace(/\s*Открыть страницу подписки\?\s*$/, '');
    const price = o.monthPrice ? ` Lustre Pro — от ${o.monthPrice} ₽ в месяц.` : '';

    if (o.trial) {
      const go = await dlg.confirm({
        title: offer.title,
        message: `${base}${price} Попробуйте ${o.trialDays} дней бесплатно — без оплаты и автопродления.`,
        confirmText: `${o.trialDays} дней бесплатно`,
        cancelText: offer.cancelText || 'Не сейчас',
      });
      if (!go) return false;
      try {
        const res = await startProTrial();
        offerCache = null;
        if (res.profile) updateProfile(res.profile);
        try { await refreshUser(); } catch { /* обновится позже */ }
        await dlg.alert({
          title: `Lustre Pro включён на ${o.trialDays} дней`,
          message: 'Лимиты Pro уже действуют — можно повторить действие. Когда неделя закончится, Pro отключится сам.',
          tone: 'success',
        });
      } catch (e) {
        offerCache = null;
        await dlg.alert({ title: 'Пробная неделя недоступна', message: apiErrorMessage(e, 'Не удалось включить пробную неделю'), tone: 'info' });
        navigate('/subscriptions');
      }
      return true;
    }

    const go = await dlg.confirm({
      title: offer.title,
      message: `${base}${price} Открыть страницу подписки?`,
      confirmText: offer.confirmText || 'К подписке Pro',
      cancelText: offer.cancelText || 'Не сейчас',
    });
    if (go) navigate('/subscriptions');
    return go;
  }, [dlg, navigate, user, updateProfile, refreshUser]);
}
