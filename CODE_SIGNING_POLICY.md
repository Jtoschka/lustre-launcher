# Политика подписи кода / Code signing policy

Free code signing provided by [SignPath.io](https://about.signpath.io), certificate by [SignPath Foundation](https://signpath.org).

Бесплатная подпись кода — [SignPath.io](https://about.signpath.io), сертификат — [SignPath Foundation](https://signpath.org).

## Что подписывается / What is signed

- `Lustre.exe` — the launcher application built from this repository;
- `Lustre-Setup-<version>.exe` — the NSIS installer built from this repository.

Both are built by GitHub Actions from a tagged commit of this repository
([release-public.yml](.github/workflows/release-public.yml)); nothing built on a personal computer is signed.

Third-party programs shipped inside the installer (Electron runtime files, qBittorrent, 7-Zip,
bergamot-translator — see [vendor/README.md](vendor/README.md)) are **not** signed by this project.
They are downloaded unchanged from their official sources and verified by SHA-256
([vendor/vendor.lock.json](vendor/vendor.lock.json), [scripts/fetch-vendor.cjs](scripts/fetch-vendor.cjs)).

## Роли / Team roles

- Committers and reviewers: [DewesDeveloper](https://github.com/dewesdeveloper)
- Approvers (approve each release signing request in SignPath): [DewesDeveloper](https://github.com/dewesdeveloper)

All team members use multi-factor authentication for GitHub and SignPath.

## Конфиденциальность / Privacy policy

This program will not transfer any information to other networked systems unless specifically
requested by the user or the person installing or operating it.

The launcher connects to the Lustre service (`api.lustrehub.pro`, `lustrehub.pro`) when the user
signs in, browses the catalog, chats or updates the launcher; torrent downloads started by the user
connect to BitTorrent peers and trackers. Details: [privacy policy](https://lustrehub.pro/privacy).

## Сообщить о проблеме / Reporting

Security issues and signing concerns: open an issue in this repository.
