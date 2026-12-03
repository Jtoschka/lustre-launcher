#!/usr/bin/env node
/**
 * Скачивает бинарники из vendor/ (см. vendor/README.md) с официальных источников и сверяет каждый
 * файл с vendor/vendor.lock.json (размер и SHA-256). Нужен для сборки в GitHub Actions: в
 * репозитории бинарников нет, а сборка должна получиться побайтно такой же, как локальная.
 *
 *   node scripts/fetch-vendor.cjs            — скачать в vendor/ (уже совпадающие файлы не трогает)
 *   node scripts/fetch-vendor.cjs --out DIR  — скачать в другую папку (проверка, не трогая vendor/)
 *
 * Источники:
 *   7-Zip 26.04 x64      — https://www.7-zip.org (установщик — архив 7z, распаковывается 7za из 7zip-bin)
 *   qBittorrent 5.1.4    — SourceForge, официальный установщик NSIS (распаковывается полным 7z из шага выше);
 *                          qbittorrent.exe кладётся как lustre-torrent.exe; лицензии COPYING* — из исходников
 *                          на GitHub (тег release-5.1.4)
 *   bergamot-translator  — npm, @browsermt/bergamot-translator@0.4.9, папка worker/
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const LOCK = JSON.parse(fs.readFileSync(path.join(ROOT, 'vendor', 'vendor.lock.json'), 'utf8'));
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? path.resolve(process.argv[outArg + 1]) : path.join(ROOT, 'vendor');

const SEVENZIP_URL = 'https://www.7-zip.org/a/7z2604-x64.exe';
const QBT_URL = 'https://downloads.sourceforge.net/project/qbittorrent/qbittorrent-win32/qbittorrent-5.1.4/qbittorrent_5.1.4_x64_setup.exe';
const QBT_SRC = 'https://raw.githubusercontent.com/qbittorrent/qBittorrent/release-5.1.4';
const BERGAMOT = '@browsermt/bergamot-translator@0.4.9';

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const okFile = (rel) => {
  const f = path.join(OUT, rel);
  return fs.existsSync(f) && fs.statSync(f).size === LOCK[rel].size && sha256(f) === LOCK[rel].sha256;
};
const fail = (msg) => { console.error(`\n  VENDOR: ${msg}\n`); process.exit(1); };

async function download(url, to) {
  console.log(`> ${url}`);
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { redirect: 'follow', headers: { 'User-Agent': 'lustre-launcher-build' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      fs.writeFileSync(to, Buffer.from(await res.arrayBuffer()));
      return;
    } catch (e) {
      if (attempt >= 3) fail(`не скачался ${url}: ${e.message}`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

function put(from, rel) {
  const to = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

async function main() {
  const need = (prefix) => Object.keys(LOCK).filter((r) => r.startsWith(prefix)).some((r) => !okFile(r));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lustre-vendor-'));
  try {
    // 7-Zip: установщик — архив 7z, его открывает 7za из 7zip-bin
    const sevenDir = path.join(tmp, '7z');
    if (need('7z/') || need('qbittorrent/')) {
      const za = require('7zip-bin').path7za;
      const setup = path.join(tmp, '7z-setup.exe');
      await download(SEVENZIP_URL, setup);
      execFileSync(za, ['x', '-y', `-o${sevenDir}`, setup, '7z.exe', '7z.dll', 'License.txt'], { stdio: 'ignore' });
      for (const n of ['7z.exe', '7z.dll', 'License.txt']) put(path.join(sevenDir, n), `7z/${n}`);
    }

    // qBittorrent: установщик NSIS открывает только полный 7z
    if (need('qbittorrent/')) {
      const setup = path.join(tmp, 'qbt-setup.exe');
      const dir = path.join(tmp, 'qbt');
      await download(QBT_URL, setup);
      execFileSync(path.join(sevenDir, '7z.exe'), ['x', '-y', `-o${dir}`, setup], { stdio: 'ignore' });
      put(path.join(dir, 'qbittorrent.exe'), 'qbittorrent/lustre-torrent.exe');
      put(path.join(dir, 'qt.conf'), 'qbittorrent/qt.conf');
      // лицензии в установщик не входят — берём из исходников той же версии
      for (const n of ['COPYING', 'COPYING.GPLv2', 'COPYING.GPLv3']) {
        const f = path.join(tmp, n);
        await download(`${QBT_SRC}/${n}`, f);
        put(f, `qbittorrent/${n}`);
      }
      put(path.join(dir, 'translations', 'qtbase_ru.qm'), 'qbittorrent/translations/qtbase_ru.qm');
    }

    // bergamot: файлы worker/ из npm-пакета без изменений
    if (need('bergamot/')) {
      console.log(`> npm pack ${BERGAMOT}`);
      const file = execFileSync('npm', ['pack', BERGAMOT, '--silent', '--pack-destination', tmp], { encoding: 'utf8', shell: true }).trim().split(/\r?\n/).pop();
      const dir = path.join(tmp, 'bergamot');
      fs.mkdirSync(dir);
      // .tgz — тем же 7za (у tar из Git для Windows путь «C:\…» — это «удалённый хост»)
      const za = require('7zip-bin').path7za;
      execFileSync(za, ['x', '-y', `-o${tmp}`, path.join(tmp, file)], { stdio: 'ignore' });
      execFileSync(za, ['x', '-y', `-o${dir}`, path.join(tmp, file.replace(/\.tgz$/, '.tar'))], { stdio: 'ignore' });
      for (const n of ['bergamot-translator-worker.js', 'bergamot-translator-worker.wasm']) put(path.join(dir, 'package', 'worker', n), `bergamot/${n}`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  const bad = Object.keys(LOCK).filter((r) => !okFile(r));
  if (bad.length) fail(`не совпали с vendor.lock.json: ${bad.join(', ')}`);
  console.log(`vendor: ${Object.keys(LOCK).length} файлов на месте, SHA-256 совпадают (${OUT})`);
}

main().catch((e) => fail(e.stack || e.message));
