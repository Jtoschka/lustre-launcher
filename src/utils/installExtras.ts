// После установки: в раздаче нашлись DLC, «Addition», бонусы или отдельные установщики, которые
// лаунчер сам не ставит (у каждого репака своя схема), и инструкции репакера (readme, F.A.Q.).
// Окно — src/components/InstallExtrasDialog.tsx. Пути файлов знает только main-процесс:
// отсюда файл открывается по его номеру в списке.

export type InstallExtrasFile = { name: string; type: 'file' | 'folder'; runnable: boolean };
export type InstallExtrasInstruction = { name: string; readable: boolean };

export type InstallExtrasInfo = {
  id: string;
  name: string;
  items: string[];
  /** те же дополнения, что items, с типом (у записей старых версий лаунчера их нет) */
  files?: InstallExtrasFile[];
  instructions?: InstallExtrasInstruction[];
  keptDistribution: boolean;
};

const electron = () => (window as any).electron;

/** Запустить установщик, показать файл в папке или открыть инструкцию во внешней программе */
export async function openExtra(id: string, list: 'file' | 'instruction', index: number): Promise<string | null> {
  const res = await electron()?.openGameExtra?.({ id, list, index }).catch((e: any) => ({ error: e?.message }));
  return res?.error || null;
}

/** Текст инструкции для просмотра в лаунчере ({ external } — открыть во внешней программе) */
export async function readInstruction(id: string, index: number): Promise<{ text?: string; external?: boolean; error?: string }> {
  return (await electron()?.readGameInstruction?.({ id, index }).catch((e: any) => ({ error: e?.message }))) || { error: 'Недоступно' };
}

export async function openExtrasFolder(id: string): Promise<string | null> {
  const res = await electron()?.openGameExtras?.(id).catch((e: any) => ({ error: e?.message }));
  return res?.error || null;
}

/** Дополнения уже установленной игры (для кнопки на странице игры в библиотеке) */
export async function getGameExtras(id: string): Promise<InstallExtrasInfo | null> {
  return (await electron()?.getGameExtras?.(id).catch(() => null)) || null;
}
