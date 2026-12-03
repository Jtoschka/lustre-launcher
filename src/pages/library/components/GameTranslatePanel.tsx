import { useCallback, useEffect, useState } from 'react';
import { KeyRound, Languages, Loader2, RotateCcw, X } from 'lucide-react';
import { useDialog } from '../../../components/Dialogs';

// Автоперевод установленной игры на русский: офлайн-модель Bergamot в главном процессе
// (electron/translator). Ren'Py, RPG Maker MV/MZ, Godot, Unity, Unreal.
// Зашифрованные паки Unreal читаются по AES-ключу: из каталога (serverKey) или введённому здесь.

interface Encryption {
  encrypted: number;
  total: number;
  keyState: 'none' | 'ok' | 'bad';
  keySource: 'manual' | 'server' | null;
}

interface Status {
  supported: boolean;
  engine?: string;
  engineTitle?: string;
  applied?: boolean;
  nativeRussian?: boolean;
  runtime?: boolean;
  backend?: string;
  blocked?: string | null;
  encryption?: Encryption | null;
}

interface Stats {
  runtime?: boolean;
  backend?: string;
  strings: number;
  translated: number;
  failed: number;
  badFonts: string[];
  ms: number;
}

interface Progress {
  id: string;
  phase: 'scan' | 'model' | 'install' | 'translate' | 'apply' | 'done' | 'error';
  done?: number;
  total?: number;
  stats?: Stats;
  error?: string;
}

const PHASE_LABEL: Record<string, string> = {
  scan: 'Поиск текста в игре…',
  model: 'Загрузка модели перевода…',
  install: 'Установка плагина перевода (BepInEx + XUnity)…',
  translate: 'Перевод…',
  apply: 'Установка перевода…',
};

const label = 'tl-head text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--muted)]';

const formatMB = (b = 0) => `${(b / 1048576).toFixed(1)} МБ`;
const formatDuration = (ms: number) => (ms < 60000 ? `${Math.max(1, Math.round(ms / 1000))} с` : `${Math.round(ms / 60000)} мин`);

import { reportDownload } from '../../../api/downloadStats';

/**
 * gameId — id игры в каталоге: готовый перевод засчитывается в значок «Полиглот».
 * serverKey — AES-ключ паков Unreal из карточки игры в каталоге (ключ, введённый здесь, важнее).
 */
export default function GameTranslatePanel({ installedId, gameId, serverKey }: { installedId: string; gameId?: number; serverKey?: string }) {
  const electron = (window as any).electron;
  const dlg = useDialog();
  const [status, setStatus] = useState<Status | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [result, setResult] = useState<Stats | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  // Ввод AES-ключа: открыт ли, текст, ошибка проверки, идёт ли сохранение
  const [keyOpen, setKeyOpen] = useState(false);
  const [keyText, setKeyText] = useState('');
  const [keyError, setKeyError] = useState('');
  const [keySaving, setKeySaving] = useState(false);

  const opts = { serverKey: serverKey || '' };
  const refresh = useCallback(() => {
    electron?.translatorStatus?.(installedId, { serverKey: serverKey || '' }).then((s: Status) => setStatus(s)).catch(() => setStatus(null));
  }, [electron, installedId, serverKey]);

  useEffect(() => { refresh(); }, [refresh]);

  useEffect(() => {
    const off = electron?.onTranslatorProgress?.((p: Progress) => {
      if (p.id !== installedId) return;
      setProgress(p);
      if (p.phase !== 'done' && p.phase !== 'error') setBusy(true);
      if (p.phase === 'done' && gameId) reportDownload(gameId, 'translated');
    });
    return () => { if (typeof off === 'function') off(); };
  }, [electron, installedId, gameId]);

  if (!electron?.translatorStatus || !status?.supported) return null;

  const run = async () => {
    setError('');
    setResult(null);
    setBusy(true);
    setProgress({ id: installedId, phase: 'scan' });
    const res = await electron.translatorRun(installedId, opts);
    setBusy(false);
    setProgress(null);
    if (res?.error) {
      if (res.error !== 'Отменено') setError(res.error);
      // текст оказался в зашифрованных паках или ключ не подошёл — сразу предлагаем ввести ключ
      if (res.code === 'need-key' || res.code === 'bad-key') setKeyOpen(true);
    } else {
      setResult(res.stats);
    }
    refresh();
  };

  const saveKey = async (value: string) => {
    setKeyError('');
    setKeySaving(true);
    const res = await electron.translatorSetKey(installedId, value).catch((e: unknown) => ({ error: String((e as Error)?.message || e) }));
    setKeySaving(false);
    if (res?.error) { setKeyError(res.error); return; }
    setKeyText('');
    setKeyOpen(false);
    setError('');
    refresh();
  };

  const revert = async () => {
    const ok = await dlg.confirm({
      title: 'Откатить перевод?',
      message: 'Игра вернётся к оригинальному тексту. Перевести её заново можно в любой момент.',
      confirmText: 'Откатить',
    });
    if (!ok) return;
    setError('');
    setResult(null);
    const res = await electron.translatorRevert(installedId);
    if (res?.error) setError(res.error);
    refresh();
  };

  const pct = progress?.total ? Math.min(100, Math.round(((progress.done || 0) / progress.total) * 100)) : 0;

  const enc = status.encryption || null;
  const blocked = !!status.blocked && !status.applied;
  // Все паки зашифрованы, а подходящего ключа нет — переводить нечего: вместо кнопки просим ключ
  const needKey = !!enc && enc.encrypted === enc.total && enc.keyState !== 'ok';
  const canRun = !blocked && !needKey;
  const showKeyForm = !blocked && (needKey || keyOpen);
  // Причина, по которой перевод сейчас невозможен, — одной строкой
  const reason = blocked
    ? `Перевод для этой игры недоступен: ${status.blocked}`
    : needKey
      ? enc?.keyState === 'bad'
        ? enc.keySource === 'manual'
          ? 'Сохранённый ключ не подходит к пакам игры (возможно, игра обновилась). Введите другой ключ.'
          : 'Ключ из каталога не подходит к этой версии игры. Введите другой ключ.'
        : 'Паки игры зашифрованы (AES): без ключа игры текст не прочитать. Введите ключ — перевод соберётся в отдельный патч, зашифрованные паки останутся как есть.'
      : '';
  const shownError = error && error !== reason && !needKey ? error : '';

  return (
    <div className="tl-panel p-5">
      <div className="tl-sec-head">
        <span className="bar" />
        <h2>Перевод</h2>
        <span className="line" />
      </div>

      <div className="tl-srow">
        <span className="k">Движок</span>
        <span className="v text-right">{status.engineTitle}</span>
      </div>
      <div className="tl-srow">
        <span className="k">Русский</span>
        <span className={`tl-st ${status.applied ? 'ok' : 'no'}`}>
          <span className="led" />
          {status.applied ? 'Установлен' : 'Нет'}
        </span>
      </div>

      {reason && <p className="text-[12px] text-[#ff5b8a] mt-3 leading-relaxed">{reason}</p>}

      {status.nativeRussian && (
        <p className="text-[12px] text-[var(--green2)] mt-3 leading-relaxed">
          В игре уже есть русский перевод от авторов — он лучше машинного. Включите его в настройках игры (Язык / Language).
        </p>
      )}

      {busy && progress ? (
        <div className="mt-3">
          <p className={label}>{PHASE_LABEL[progress.phase] || 'Подготовка…'}</p>
          {(progress.phase === 'model' || progress.phase === 'translate' || progress.phase === 'install') && progress.total ? (
            <>
              <div className="tl-prog mt-2"><div className="t"><div className="f" style={{ width: `${pct}%` }} /></div></div>
              <p className="tl-term text-[13px] tl-muted mt-1">
                {progress.phase === 'model'
                  ? `${formatMB(progress.done)} из ${formatMB(progress.total)}`
                  : progress.phase === 'install'
                    ? `${Math.min(progress.total, Math.floor(progress.done || 0) + 1)} из ${progress.total} пакетов`
                    : `${progress.done} из ${progress.total} строк`}
              </p>
            </>
          ) : (
            <Loader2 size={14} className="animate-spin text-accent mt-2" />
          )}
          <button onClick={() => electron.translatorCancel()} className="tl-btn ghost mt-3 w-full justify-center">
            <X size={13} /> Остановить
          </button>
        </div>
      ) : (
        <div className="mt-3 flex flex-col gap-2">
          {showKeyForm && (
            <div className="flex flex-col gap-2">
              <label htmlFor={`aes-key-${installedId}`} className={label}>AES-ключ игры</label>
              <input
                id={`aes-key-${installedId}`}
                value={keyText}
                onChange={(e) => { setKeyText(e.target.value); setKeyError(''); }}
                onKeyDown={(e) => { if (e.key === 'Enter' && keyText.trim() && !keySaving) void saveKey(keyText); }}
                placeholder="0x и 64 символа 0–9, A–F"
                spellCheck={false}
                autoComplete="off"
                className="tl-field dense font-mono text-[12px]"
              />
              {keyError && <p className="text-[12px] text-[#ff5b8a] leading-relaxed">{keyError}</p>}
              <button
                onClick={() => void saveKey(keyText)}
                disabled={!keyText.trim() || keySaving}
                className="tl-btn solid w-full justify-center disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {keySaving ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
                Проверить и сохранить ключ
              </button>
              <p className="text-[11px] text-[var(--muted-2)] leading-relaxed">
                Ключ проверяется по пакам игры и запоминается для неё. Его обычно публикуют моддеры игры.
              </p>
              {(enc?.keySource === 'manual' || !needKey) && (
                <div className="flex gap-2">
                  {enc?.keySource === 'manual' && (
                    <button onClick={() => void saveKey('')} disabled={keySaving} className="tl-btn ghost flex-1 justify-center">Удалить свой ключ</button>
                  )}
                  {!needKey && (
                    <button onClick={() => { setKeyOpen(false); setKeyError(''); }} className="tl-btn ghost flex-1 justify-center">Отмена</button>
                  )}
                </div>
              )}
            </div>
          )}
          {canRun && (
            <button onClick={run} disabled={busy} className="tl-btn solid w-full justify-center disabled:opacity-40 disabled:cursor-not-allowed">
              <Languages size={14} />
              {status.applied ? 'Перевести заново' : 'Перевести на русский'}
            </button>
          )}
          {status.applied && (
            <button onClick={revert} disabled={busy} className="tl-btn ghost w-full justify-center">
              <RotateCcw size={13} /> Откатить перевод
            </button>
          )}
          {enc && canRun && !keyOpen && (
            <p className="text-[11px] text-[var(--muted-2)] leading-relaxed">
              {enc.keyState === 'ok'
                ? `Паки зашифрованы — используется ${enc.keySource === 'manual' ? 'ваш ключ' : 'ключ из каталога'}. `
                : 'Часть паков игры зашифрована: если текст окажется в них, понадобится ключ. '}
              <button onClick={() => setKeyOpen(true)} className="underline hover:text-[var(--muted)]">
                {enc.keyState === 'ok' ? 'Изменить ключ' : 'Указать ключ'}
              </button>
            </p>
          )}
        </div>
      )}

      {result?.runtime && (
        <p className="text-[12px] tl-muted mt-3 leading-relaxed">
          Плагин перевода установлен. Запустите игру — тексты переводятся на лету, пока Lustre открыт,
          и запоминаются в игре.
          {result.backend === 'il2cpp' && ' Первый запуск займёт 1–3 минуты: BepInEx готовит игру (нужен интернет).'}
        </p>
      )}
      {result && !result.runtime && (
        <p className="text-[12px] tl-muted mt-3 leading-relaxed">
          Готово за {formatDuration(result.ms)}: переведено {result.translated} из {result.strings} строк
          {result.failed > 0 && `, не удалось ${result.failed}`}.
          {result.badFonts?.length > 0 && ' Шрифты без кириллицы заменены на стандартный.'}
        </p>
      )}
      {shownError && <p className="text-[12px] text-[#ff5b8a] mt-3 leading-relaxed">{shownError}</p>}

      <p className="text-[11px] text-[var(--muted-2)] mt-3 leading-relaxed">
        {status.runtime
          ? 'Unity: ставится плагин XUnity.AutoTranslator (BepInEx), он переводит текст во время игры через офлайн-модель в Lustre. Откат удаляет плагин.'
          : 'Машинный перевод прямо на компьютере, без интернета (нужен один раз, чтобы скачать модель ~21 МБ). Файлы оригинала сохраняются, перевод можно откатить.'}
      </p>
    </div>
  );
}
