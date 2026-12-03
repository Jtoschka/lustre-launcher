# Подпись установщика через SignPath Foundation

Бесплатная подпись для открытых проектов: сертификат выдан SignPath Foundation, издателем в окне
Windows будет «SignPath Foundation». Подписывается только то, что собрано в GitHub Actions из
открытого репозитория [dewesdeveloper/lustre-launcher](https://github.com/dewesdeveloper/lustre-launcher).

## Как устроено

1. `node scripts/public-sync.cjs --push` — закоммиченный код (без модуля админки) уходит в открытый
   репозиторий, ставится тег `vX.Y.Z`.
2. Тег запускает [release-public.yml](../.github/workflows/release-public.yml): сборка, подпись
   `Lustre.exe`, сборка установщика, его подпись, пересчёт `latest.yml` и `.blockmap`.
   Каждый запрос на подпись нужно одобрить в SignPath (письмо или страница запроса).
3. `RELEASE_PUBLIC_CI=1 npm run release` — staff собирается локально, публичная версия берётся из
   Actions (подписанная), дальше всё как раньше: GitHub-релизы и зеркало lustrehub.pro/updates.
   `RELEASE_REQUIRE_SIGNED=1` — не публиковать без подписи.

Пока SignPath не подключён, Actions собирает неподписанную версию — так видно, что открытый код
собирается, а релизы можно выпускать по-старому (`npm run release`).

## Подключение (один раз)

1. Включить двухфакторный вход на GitHub (обязательно для всех участников).
2. Подать заявку на https://signpath.org (раздел для open source; данные для формы — ниже).
3. После одобрения в SignPath:
   - установить SignPath GitHub App на репозиторий `lustre-launcher`;
   - в проекте создать конфигурации артефактов `app` и `installer` — содержимое из
     [.signpath/app.xml](../.signpath/app.xml) и [.signpath/installer.xml](../.signpath/installer.xml);
   - добавить GitHub как trusted build system для проекта;
   - создать API-токен пользователя с правом submitter.
4. В репозитории `lustre-launcher` → Settings → Secrets and variables → Actions:
   - Secret `SIGNPATH_API_TOKEN` — токен из шага 3;
   - Variables `SIGNPATH_ORGANIZATION_ID`, `SIGNPATH_PROJECT_SLUG`, `SIGNPATH_SIGNING_POLICY_SLUG`
     (для релизов — политика `release-signing`).

## Данные для заявки

- **Project name:** Lustre (game launcher)
- **Repository:** https://github.com/dewesdeveloper/lustre-launcher
- **License:** GPL-3.0-or-later
- **Homepage:** https://lustrehub.pro
- **Description:** Desktop game launcher for Windows (Electron + React): game catalog and library,
  downloads through an embedded qBittorrent, chat, voice calls, profiles and achievements.
  Installers are built by GitHub Actions from tagged commits; third-party binaries (qBittorrent,
  7-Zip, bergamot-translator) are fetched unchanged from official sources and verified by SHA-256.
- **Artifacts to sign:** `Lustre.exe` and the NSIS installer `Lustre-Setup-<version>.exe`.
- **Code signing policy:** [CODE_SIGNING_POLICY.md](../CODE_SIGNING_POLICY.md)
- **Release cadence:** about 2–4 releases a month.
