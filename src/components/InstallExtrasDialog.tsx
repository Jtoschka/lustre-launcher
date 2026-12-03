import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, BookOpen, ExternalLink, FileText, Folder, FolderOpen, Loader2, PackagePlus, Play, X } from 'lucide-react';
import { openExtra, openExtrasFolder, readInstruction, type InstallExtrasInfo } from '../utils/installExtras';

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;
// в моноширинном шрифте лаунчера нет «\» — папки показываем через « / »
const dirName = (p: string) => p.split(/[\\/]/).slice(0, -1).join(' / ');

/** «FAQ\Инструкция.txt» → приглушённая папка и имя файла */
function FileName({ path }: { path: string }) {
  const dir = dirName(path);
  return (
    <span className="min-w-0 flex-1 truncate tl-term text-[14px] text-white" title={path}>
      {dir && <span className="text-[var(--muted-2)]">{dir} / </span>}
      {baseName(path)}
    </span>
  );
}

/**
 * Дополнения раздачи, которые лаунчер не ставит сам (DLC, патчи, русификаторы, отдельные
 * установщики), и инструкции репакера. Установщик можно запустить отсюда, архив или папку —
 * показать в проводнике, инструкцию — прочитать прямо в лаунчере (в правильной кодировке).
 * Сам лаунчер ничего не ставит: инструкции — свободный текст, у каждого репакера своя схема.
 */
export default function InstallExtrasDialog({ info, onClose }: { info: InstallExtrasInfo; onClose: () => void }) {
  const files = info.files?.length ? info.files : info.items.map((name) => ({ name, type: 'file' as const, runnable: false }));
  const instructions = info.instructions || [];
  const [reading, setReading] = useState<{ name: string; text: string } | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (reading) setReading(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [reading, onClose]);

  const run = async (key: string, action: () => Promise<string | null>) => {
    setBusy(key);
    setError('');
    const err = await action();
    setBusy('');
    if (err) setError(err);
  };

  const read = (index: number, name: string) => run(`i${index}`, async () => {
    const res = await readInstruction(info.id, index);
    if (res.error) return res.error;
    if (res.external || res.text == null) return openExtra(info.id, 'instruction', index);
    setReading({ name, text: res.text || '(файл пустой)' });
    return null;
  });

  return createPortal(
    <div className="fixed inset-0 z-[9998] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm" onMouseDown={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-extras-title"
        className="flex max-h-[86vh] w-full max-w-[640px] flex-col border border-[var(--line-2)] bg-[var(--panel)] shadow-[0_0_36px_rgb(var(--accent-rgb)/.25)]"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-4 p-6 pb-3">
          <div className="flex min-w-0 gap-4">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center border border-[var(--line-2)] bg-[rgb(var(--accent-rgb)/.1)] text-accent">
              {reading ? <BookOpen size={20} /> : <PackagePlus size={20} />}
            </span>
            <div className="min-w-0">
              <h3 id="install-extras-title" className="tl-head text-[11px] font-bold uppercase tracking-[0.15em] text-white">
                {reading ? baseName(reading.name) : 'В раздаче есть дополнительные файлы'}
              </h3>
              <p className="tl-term mt-1.5 text-[15px] leading-relaxed text-pearl/75">
                {reading
                  ? <span className="block truncate" title={reading.name}>Инструкция из раздачи «{info.name || 'Игра'}»{dirName(reading.name) ? ` · ${dirName(reading.name)}` : ''}</span>
                  : <>«{info.name || 'Игра'}» установлена. Эти файлы лаунчер не ставит сам — как их установить, автор сборки пишет в инструкциях ниже.</>}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} aria-label="Закрыть" className="tl-btn ghost"><X size={14} /></button>
        </header>

        {reading ? (
          <pre className="mx-6 min-h-[200px] flex-1 overflow-auto whitespace-pre-wrap break-words border border-[var(--line)] bg-black/40 p-4 font-mono text-[12.5px] leading-[1.45] text-pearl/90">
            {reading.text}
          </pre>
        ) : (
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6">
            {instructions.length > 0 && (
              <section>
                <h4 className="tl-head mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--muted-2)]">Инструкции</h4>
                <ul className="space-y-1.5">
                  {instructions.map((ins, i) => (
                    <li key={ins.name} className="flex items-center gap-3 border border-[var(--line)] p-2.5">
                      <FileText size={15} className="shrink-0 text-[var(--muted)]" />
                      <FileName path={ins.name} />
                      <button type="button" disabled={!!busy} onClick={() => void read(i, ins.name)} className="tl-btn ghost !py-1">
                        {busy === `i${i}` ? <Loader2 size={12} className="animate-spin" /> : ins.readable ? <BookOpen size={12} /> : <ExternalLink size={12} />}
                        {ins.readable ? 'Читать' : 'Открыть'}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <h4 className="tl-head mb-2 text-[10px] font-bold uppercase tracking-[0.14em] text-[var(--muted-2)]">Дополнения</h4>
              <ul className="space-y-1.5">
                {files.map((f, i) => (
                  <li key={f.name} className="flex items-center gap-3 border border-[var(--line)] p-2.5">
                    {f.type === 'folder' ? <Folder size={15} className="shrink-0 text-[var(--muted)]" /> : <PackagePlus size={15} className="shrink-0 text-[var(--muted)]" />}
                    <FileName path={f.name} />
                    {info.files?.length ? (
                      <button type="button" disabled={!!busy} onClick={() => void run(`f${i}`, () => openExtra(info.id, 'file', i))} className="tl-btn ghost !py-1"
                        title={f.runnable ? 'Запустить установщик — дальше по его шагам' : 'Показать в папке'}>
                        {busy === `f${i}` ? <Loader2 size={12} className="animate-spin" /> : f.runnable ? <Play size={12} /> : <FolderOpen size={12} />}
                        {f.runnable ? 'Запустить' : 'Показать'}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
            <p className="tl-term text-[13px] leading-relaxed text-[var(--muted-2)]">
              {info.keptDistribution
                ? 'Скачанная раздача сохранена, чтобы их можно было установить. Когда закончите, её можно удалить в «Загрузках».'
                : 'Они лежат в папке игры, в подпапке _extras.'}
            </p>
          </div>
        )}

        {error && <p className="tl-term px-6 pt-2 text-[14px] text-[#ff5b8a]" role="alert">{error}</p>}
        <div className="flex gap-2 p-6 pt-4">
          {reading ? (
            <button type="button" onClick={() => setReading(null)} className="tl-btn ghost flex-1 justify-center"><ArrowLeft size={14} /> К списку</button>
          ) : (
            <button type="button" disabled={!!busy} onClick={() => void run('folder', () => openExtrasFolder(info.id))} className="tl-btn ghost flex-1 justify-center">
              <FolderOpen size={14} /> Открыть папку
            </button>
          )}
          <button type="button" onClick={onClose} className="tl-btn solid flex-1 justify-center">Готово</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
