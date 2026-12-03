import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useDialog } from '../components/Dialogs';
import CrackChoiceDialog, { type CrackOption } from '../components/CrackChoiceDialog';
import ThreatInstallDialog, { type DefenderJournalEntry } from '../pages/market/components/ThreatInstallDialog';
import PathPickerModal from '../pages/market/components/PathPickerModal';
import { applyChosenCrack, askCrackMissing } from '../utils/crackMissing';
import { noDirWizardText } from '../utils/wizardNoDir';
import { nativeNotify } from '../utils/nativeNotify';
import { getAppPaths } from '../utils/appPaths';
import { notifyLibraryChanged } from '../utils/libraryEvents';
import type { Download } from '../pages/market/types';
import { finishItchUpdate } from '../utils/itchUpdate';
import { finishTorrentUpdate } from '../utils/torrentUpdate';
import { isAutoInstallAll, remoteDownloadsChanged, reportRemoteFinished, startRemoteDownloads, type Attention } from '../api/remoteDownloads';

// Установка скачанной игры — одна на весь лаунчер (главное окно): окна «Защитник нашёл угрозу»,
// выбор кряка и папки установки живут здесь, а не на странице «Загрузки». Поэтому установку
// можно начать со страницы игры, а загрузку, начатую со страницы игры, лаунчер ставит сам,
// как только она докачается — без похода в «Загрузки».

const AUTO_KEY = 'lustre_auto_install';

/** id игр каталога, которые поставить сразу после загрузки (загрузку начали со страницы игры) */
function readAuto(): number[] {
  try {
    const v = JSON.parse(localStorage.getItem(AUTO_KEY) || '[]');
    return Array.isArray(v) ? v.filter((x) => Number.isFinite(x) && x > 0) : [];
  } catch { return []; }
}
function writeAuto(ids: number[]) {
  try { localStorage.setItem(AUTO_KEY, JSON.stringify([...new Set(ids)])); } catch { /* ignore */ }
}
/** Игра поставится сама, когда докачается */
export function isAutoInstall(catalogId: number) {
  return readAuto().includes(catalogId);
}
/** Загрузку этой игры поставить автоматически, когда докачается */
export function markAutoInstall(catalogId: number) {
  if (catalogId > 0) writeAuto([...readAuto(), catalogId]);
}

/** Кто запустил установку: с телефона — без окна выбора папки; итог уходит на телефон */
type InstallOrigin = 'remote' | 'auto';

type InstallFlow = {
  /** Поставить скачанную загрузку (id загрузки) со всеми проверками и окнами */
  install: (downloadId: string, name?: string, opts?: { origin?: InstallOrigin }) => Promise<void>;
  /** Ошибки последней установки по id загрузки */
  errors: Record<string, string>;
  /** Установки, запущенные отсюда и ещё не вернувшие результат (до первых событий прогресса) */
  pending: Set<string>;
};

const Ctx = createContext<InstallFlow | null>(null);

export function useInstallFlow() {
  return useContext(Ctx);
}

export function InstallFlowProvider({ children }: { children: ReactNode }) {
  const dlg = useDialog();
  const electron = (window as any).electron;
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [crackChoice, setCrackChoice] = useState<{ id: string; name: string; options: CrackOption[] } | null>(null);
  const [threatPrompt, setThreatPrompt] = useState<{ name: string; threats: string[]; sourceKey?: string; journal?: DefenderJournalEntry[]; resolve: (go: boolean) => void } | null>(null);
  const [pathPrompt, setPathPrompt] = useState<{ name: string; resolve: (go: boolean) => void } | null>(null);
  const running = useRef(new Set<string>());
  // загрузки, установка которых ждёт решения игрока в окне лаунчера (видно на телефоне)
  const attention = useRef<Record<string, Attention>>({});
  const setAttention = (id: string, a: Attention | null) => {
    const next = { ...attention.current };
    if (a) next[id] = a;
    else delete next[id];
    attention.current = next;
    remoteDownloadsChanged();
  };

  const setPend = (id: string, on: boolean) => setPending((prev) => {
    const next = new Set(prev);
    if (on) next.add(id); else next.delete(id);
    return next;
  });

  const install = useCallback(async (id: string, name = 'Игра', opts: { origin?: InstallOrigin } = {}) => {
    if (!electron?.installGame || running.current.has(id)) return;
    const origin = opts.origin;
    // папка установки: спрашиваем, пока не отмечено «Не показывать снова»
    // (кроме установки с телефона: за компьютером никого нет — ставим в папку из настроек)
    const paths = await getAppPaths();
    if (paths?.askInstallDir && origin !== 'remote') {
      setAttention(id, 'folder');
      const go = await new Promise<boolean>((resolve) => setPathPrompt({ name, resolve }));
      setPathPrompt(null);
      setAttention(id, null);
      if (!go) return;
    }
    running.current.add(id);
    setPend(id, true);
    setErrors((prev) => ({ ...prev, [id]: '' }));
    try {
      let res = await electron.installGame(id);
      // Защитник Windows нашёл угрозу — решает игрок (антивирусы ошибаются на репаках)
      if (res?.threat) {
        setAttention(id, 'threat');
        const go = await new Promise<boolean>((resolve) => setThreatPrompt({ name, threats: res.threats || [], sourceKey: res.sourceKey, journal: res.journal || [], resolve }));
        setThreatPrompt(null);
        setAttention(id, null);
        if (go) res = await electron.installGame(id, { skipScan: true });
      }
      if (res?.crackApplied) {
        nativeNotify({ title: `Кряк ${res.crackApplied} установлен`, body: 'Лаунчер нашёл кряк в раздаче и поставил его сам — игра запустится без Steam.', kind: 'game' });
      }
      if (res?.crackOptions?.length) { setCrackChoice({ id, name, options: res.crackOptions }); setAttention(id, 'crack'); }
      // итог для телефона: мастер установки ещё идёт — это не итог (телефон видит «открыт мастер»)
      if (origin && !res?.wizard) {
        const err = res?.threat ? 'Защитник Windows нашёл угрозу — установка остановлена' : res?.error || '';
        reportRemoteFinished(id, name, !err, err);
      }
      // мастер, которому нельзя передать папку: подсказываем, какой путь вставить
      if (res?.wizard && res.noDir) void dlg.alert({ title: 'Откроется установщик', message: noDirWizardText(res.suggestedDir) });
      // репак встал без кряка — предложить переустановку с мастером (установщик сохранён)
      if (res?.crackMissing) void askCrackMissing(id, name, dlg).then(() => notifyLibraryChanged());
      if (res?.error) setErrors((prev) => ({ ...prev, [id]: res.error }));
      // это было обновление игры с itch.io — предложить удалить старую версию
      else if (!res?.wizard) {
        void finishItchUpdate(res, dlg, electron).then((removed) => { if (removed) notifyLibraryChanged(); });
        // обновление раздачи: новая версия встала — удаляем старую (utils/torrentUpdate.ts)
        void finishTorrentUpdate(res, dlg, electron).then((removed) => { if (removed) notifyLibraryChanged(); });
      }
      notifyLibraryChanged();
    } catch (e: any) {
      setErrors((prev) => ({ ...prev, [id]: e?.message || 'Не удалось установить игру' }));
      if (origin) reportRemoteFinished(id, name, false, e?.message || 'Не удалось установить игру');
    } finally {
      running.current.delete(id);
      setPend(id, false);
    }
  }, [electron, dlg]);

  // Автоустановка: загрузка игры из списка докачалась — ставим её сами. Либо игра отмечена
  // (загрузку начали со страницы игры), либо включено «Устанавливать после скачивания» — тогда
  // только то, что докачалось при запущенном лаунчере (старые скачанные раздачи не трогаем).
  const lastStatus = useRef(new Map<string, string>());
  useEffect(() => {
    if (!electron?.onTorrentUpdate) return;
    const check = (list: Download[] | null) => {
      if (!Array.isArray(list)) return;
      const auto = readAuto();
      const prevStatus = lastStatus.current;
      lastStatus.current = new Map(list.map((d) => [d.id, d.status]));
      const all = isAutoInstallAll();
      if (!auto.length && !all) return;
      for (const d of list) {
        const cid = Number(d.gameId) || 0;
        if (d.status !== 'completed') continue;
        const marked = cid > 0 && auto.includes(cid);
        const justFinished = all && prevStatus.has(d.id) && prevStatus.get(d.id) !== 'completed';
        if (!marked && !justFinished) continue;
        if (marked) writeAuto(readAuto().filter((x) => x !== cid));
        nativeNotify({ title: 'Загрузка завершена', body: `«${d.gameTitle}» — начинаем установку`, tag: `lh-auto-install-${d.id}`, kind: 'game' });
        void install(d.id, d.gameTitle || 'Игра', { origin: 'auto' });
      }
    };
    electron.torrentList?.().then(check).catch(() => {});
    const off = electron.onTorrentUpdate(check);
    return () => { if (typeof off === 'function') off(); };
  }, [electron, install]);

  // Загрузки видны на телефоне: снимок уходит на сервер, команды с телефона приходят сюда
  // Подписка одна на всё время работы: снимок шлётся после device.hello (по __open WS),
  // и переподписка посреди соединения оставила бы мост ждать __open, которого уже не будет
  const installRef = useRef(install);
  installRef.current = install;
  useEffect(() => startRemoteDownloads({
    install: (id, title) => { void installRef.current(id, title, { origin: 'remote' }); },
    attention: () => attention.current,
    isAuto: (d) => isAutoInstallAll() || readAuto().includes(Number(d.gameId) || 0),
  }), []);

  return (
    <Ctx.Provider value={{ install, errors, pending }}>
      {children}
      <PathPickerModal
        open={!!pathPrompt}
        kind="install"
        gameTitle={pathPrompt?.name}
        onClose={() => pathPrompt?.resolve(false)}
        onConfirm={() => pathPrompt?.resolve(true)}
      />
      {crackChoice && (
        <CrackChoiceDialog
          gameName={crackChoice.name}
          options={crackChoice.options}
          onClose={() => { setAttention(crackChoice.id, null); setCrackChoice(null); }}
          onPick={async (o) => {
            const err = await applyChosenCrack(crackChoice.id, o.id);
            if (err) return err;
            nativeNotify({ title: `Кряк ${o.label} установлен`, body: crackChoice.name, kind: 'game' });
            setAttention(crackChoice.id, null);
            setCrackChoice(null);
            notifyLibraryChanged();
          }}
        />
      )}
      {threatPrompt && (
        <ThreatInstallDialog
          gameName={threatPrompt.name}
          threats={threatPrompt.threats}
          sourceKey={threatPrompt.sourceKey}
          journal={threatPrompt.journal}
          onCancel={() => threatPrompt.resolve(false)}
          onConfirm={() => threatPrompt.resolve(true)}
        />
      )}
    </Ctx.Provider>
  );
}
