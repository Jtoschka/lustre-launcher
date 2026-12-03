import { useEffect, useRef, useState } from 'react';
import { History, ShieldAlert } from 'lucide-react';
import { isLikelyFalsePositive, softThreatKind } from '../../../api/scanReports';

// Слово, которое нужно ввести вручную (как имя репозитория при удалении на GitHub):
// случайный клик или Enter не должны ставить игру, в которой Защитник нашёл угрозу.
const CONFIRM_WORD = 'Установить';

/** Запись журнала защиты Windows о файле раздачи (см. defender.journal в electron/defender.cjs) */
export type DefenderJournalEntry = {
  file: string;
  threat: string;
  action: string;
  at: string;
  missing: boolean;
};

const ACTION_TEXT: Record<string, string> = {
  removed: 'удалён', quarantined: 'в карантине', cleaned: 'вылечен', blocked: 'заблокирован', found: 'обнаружен',
  'quarantine-failed': 'не удалось поместить в карантин', 'remove-failed': 'не удалось удалить',
  'block-failed': 'не удалось заблокировать', abandoned: 'обнаружен, действие отменено',
};

// в моноширинном шрифте лаунчера нет «\» — папки показываем через « / »
const shownPath = (p: string) => p.split(/[\\/]/).join(' / ');

type Props = {
  gameName: string;
  threats: string[];
  /** источник загрузки (btih:… / url:…) — для исключений по отдельным раздачам */
  sourceKey?: string;
  /** что Защитник уже сделал с файлами раздачи во время скачивания (журнал защиты) */
  journal?: DefenderJournalEntry[];
  onCancel: () => void;
  onConfirm: () => void;
};

/** Подтверждение установки, когда Защитник Windows нашёл угрозу в скачанных файлах */
export default function ThreatInstallDialog({ gameName, threats, sourceKey, journal = [], onCancel, onConfirm }: Props) {
  const [understood, setUnderstood] = useState(false);
  const [typed, setTyped] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const soft = softThreatKind(threats, sourceKey);
  // жёлтое окно: PUA или известные ложные срабатывания на кряки — без галочки и ввода слова
  const pua = soft !== null;
  const ready = pua || (understood && typed.trim() === CONFIRM_WORD);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="threat-title"
        className={`w-full ${journal.length ? "max-w-[540px]" : "max-w-[460px]"} select-none border bg-[var(--panel)] ${pua ? 'border-amber-400/60 shadow-[0_0_36px_rgba(251,191,36,.22)]' : 'border-red-500/50 shadow-[0_0_36px_rgba(239,68,68,.25)]'}`}
        onClick={(e) => e.stopPropagation()}
        // слово нужно набрать руками: текст окна нельзя выделить, скопировать, вырезать или перетащить
        onCopy={(e) => e.preventDefault()}
        onCut={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        onContextMenu={(e) => e.preventDefault()}
      >
        <div className="flex gap-4 p-6">
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center border ${pua ? 'border-amber-400/60 bg-amber-400/10 text-amber-300' : 'border-red-500/50 bg-red-500/10 text-red-400'}`}>
            <ShieldAlert size={20} />
          </span>
          <div className="min-w-0">
            <h3 id="threat-title" className="tl-head text-[11px] font-bold uppercase tracking-[0.15em] text-white">
              {soft === 'pua' ? 'Защитник Windows нашёл нежелательную программу' : soft === 'likely-fp' ? 'Защитник Windows отметил файлы кряка' : 'Защитник Windows нашёл угрозу'}
            </h3>
            <p className="tl-term mt-1.5 text-[15px] leading-relaxed text-pearl/75">
              В скачанных файлах игры «{gameName}» обнаружено:{' '}
              {threats.length ? threats.map((t, i) => (<span key={t}>{i > 0 && ', '}<span className={`break-words ${pua || /^PUA:/i.test(t) || isLikelyFalsePositive(t, sourceKey) ?'text-amber-300' : 'text-red-300'}`}>{t}</span></span>)) : <span className='text-red-300'>угроза без названия</span>}.
            </p>
            {soft === 'pua' && (
              <p className="tl-term mt-2 text-[14px] leading-relaxed text-amber-200/80">
                PUA — не вирус: так Защитник отмечает упаковщики и утилиты, которыми часто собраны кряки и установщики репаков.
              </p>
            )}
            {soft === 'likely-fp' && (
              <p className="tl-term mt-2 text-[14px] leading-relaxed text-amber-200/80">
                Скорее всего, это ложное срабатывание: Защитник отмечает кряки и кейгены, которые подменяют
                файлы Steam или активируют игру. Если Защитник удалит файл после установки, игра может не запуститься.
              </p>
            )}
            {journal.length > 0 && (
              <div className="mt-3 border border-red-500/30 bg-red-500/5 p-3">
                <p className="tl-term text-[14px] leading-relaxed text-pearl/85">
                  По журналу защиты Windows Защитник уже обработал файлы раздачи, пока она скачивалась:
                </p>
                <ul className="mt-2 max-h-[150px] space-y-1.5 overflow-y-auto">
                  {journal.map((j) => (
                    <li key={`${j.file}|${j.threat}`} className="tl-term text-[13px] leading-snug">
                      <span className="block truncate text-white" title={j.file}>{shownPath(j.file)}</span>
                      <span className="text-red-300">{ACTION_TEXT[j.action] || j.action}</span>
                      {j.threat && <span className="text-[var(--muted)]"> · {j.threat}</span>}
                    </li>
                  ))}
                </ul>
                <p className="tl-term mt-2 text-[13px] leading-relaxed text-[var(--muted)]">
                  Без этих файлов игра может не запуститься. Вернуть их можно в журнале защиты Windows —
                  но только если доверяете раздаче.
                </p>
                <button
                  type="button"
                  onClick={() => void (window as any).electron?.openDefenderHistory?.()}
                  className="tl-btn ghost mt-2 !py-1 text-[11px]"
                >
                  <History size={12} /> Открыть журнал защиты
                </button>
              </div>
            )}
            <p className="tl-term mt-2 text-[14px] leading-relaxed text-[var(--muted)]">
              {journal.some((j) => j.missing)
                ? 'Антивирусы иногда ошибаются на репаках, но устанавливайте игру, только если доверяете источнику.'
                : 'Файлы не удалены и не помещены в карантин. Антивирусы иногда ошибаются на репаках, но устанавливайте игру, только если доверяете источнику.'}
            </p>
          </div>
        </div>

        {!pua && <div className="space-y-3 border-t border-[var(--line)] px-6 py-4">
          <label className="flex cursor-pointer items-start gap-2.5">
            <input
              type="checkbox"
              checked={understood}
              onChange={(e) => { setUnderstood(e.target.checked); if (e.target.checked) setTimeout(() => inputRef.current?.focus(), 0); }}
              className="tl-check mt-1"
            />
            <span className="tl-term text-[14px] leading-snug text-pearl/85">
              Я понимаю риск и устанавливаю игру под свою ответственность
            </span>
          </label>
          <div>
            <label htmlFor="threat-confirm" className="tl-term mb-1.5 block text-[14px] text-[var(--muted)]">
              Чтобы продолжить, введите <span className="font-bold text-white">{CONFIRM_WORD}</span>
            </label>
            <input
              id="threat-confirm"
              ref={inputRef}
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && ready) onConfirm(); }}
              onPaste={(e) => e.preventDefault()}
              onDrop={(e) => e.preventDefault()}
              disabled={!understood}
              autoComplete="off"
              spellCheck={false}
              className="tl-field w-full disabled:opacity-40"
            />
          </div>
        </div>}

        <div className="flex gap-2 px-6 pb-6">
          <button type="button" onClick={onCancel} className="tl-btn ghost flex-1 justify-center">Отмена</button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!ready}
            className={`tl-btn flex-1 justify-center disabled:cursor-not-allowed disabled:opacity-35 ${pua ? 'solid' : 'border-red-500/60 bg-red-600 text-white hover:bg-red-500 disabled:hover:bg-red-600'}`}
          >
            Установить
          </button>
        </div>
      </div>
    </div>
  );
}
