import { useState } from 'react';
import SettingsToggle from './SettingsToggle';
import { isAutoInstallAll, isRemoteDownloadsEnabled, setAutoInstallAll, setRemoteDownloadsEnabled } from '../../../api/remoteDownloads';

/** Настройки «после скачивания»: автоустановка и управление загрузками с телефона */
export default function RemoteDownloadsSettings() {
  const [autoAll, setAutoAll] = useState(isAutoInstallAll);
  const [remote, setRemote] = useState(isRemoteDownloadsEnabled);
  return (
    <div className="pt-4 border-t border-[rgb(var(--accent-rgb)/.12)] space-y-2">
      <SettingsToggle
        label="Устанавливать игры сразу после скачивания"
        checked={autoAll}
        onChange={() => { setAutoInstallAll(!autoAll); setAutoAll(!autoAll); }}
      />
      <p className="tl-term text-[14px] text-[var(--muted-2)]">
        Загрузка, которая докачалась при запущенном лаунчере, ставится без нажатия «Установить».
        Игры, загрузку которых начали со страницы игры, ставятся сами и без этой настройки.
      </p>
      <SettingsToggle
        label="Загрузки на телефоне"
        checked={remote}
        onChange={() => { setRemoteDownloadsEnabled(!remote); setRemote(!remote); }}
      />
      <p className="tl-term text-[14px] text-[var(--muted-2)]">
        В приложении Lustre на телефоне видно, как идут загрузки на этом компьютере, а скачанную игру можно
        поставить, приостановить или продолжить загрузку. Удалить загрузку с телефона нельзя.
        Окно запроса прав администратора Windows (его показывают почти все установщики репаков) подтверждается
        только за компьютером — телефон предупредит, что установка ждёт вас.
      </p>
    </div>
  );
}
