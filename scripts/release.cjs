#!/usr/bin/env node
/**
 * Сборка и публикация релиза лаунчера в GitHub Releases. Собираются две версии:
 *
 *   public — из открытого кода, БЕЗ закрытого модуля админки (src/pages/admin, src/api/admin.ts
 *            на время сборки убираются из проекта). Обновляется из build.publish в package.json
 *            (открытый репозиторий lustre-launcher), файл обновлений latest.yml.
 *   staff  — с модулем админки, для персонала. Канал обновлений «staff» (staff.yml) в
 *            STAFF_REPO; установщик Lustre-Staff-Setup-<версия>.exe.
 *
 * Куда что выкладывается:
 *   - открытый репозиторий: только public;
 *   - STAFF_REPO (старый репозиторий релизов): public + staff. Public там нужна, пока у
 *     пользователей стоят версии, которые ищут обновления в старом репозитории: они получат
 *     публичную сборку, а она дальше обновляется уже из открытого репозитория.
 *     Персонал после этого один раз ставит Lustre-Staff-Setup вручную.
 *
 * Почему не `electron-builder --publish always`: в electron-builder (проверено на 26.15.3 и 26.18.0)
 * PublishManager.getOrCreatePublisher кэширует публикатор только ПОСЛЕ await createPublisher(),
 * а артефакты (.exe и .blockmap) приходят параллельно. Оба видят пустой кэш → создаются два
 * GitHubPublisher, и каждый создаёт свой релиз (дубли черновиков beta.6–beta.8, релиз без .exe
 * и latest.yml в beta.20). Здесь electron-builder только собирает (--publish never), а публикация
 * последовательная: черновик → файлы по одному (.yml последним) → сверка размеров → публикация.
 *
 * Зеркало: после GitHub файлы копируются на наш сервер (https://lustrehub.pro/updates/public|staff) —
 *   лаунчеры обновляются оттуда (с GitHub у пользователей из России загрузка в разы медленнее),
 *   а при недоступности зеркала сами переключаются на GitHub. Сервер — WEB_SSH или
 *   scripts/deploy.local.json, как у deploy:web. RELEASE_SKIP_MIRROR=1 — не копировать.
 *
 * Требуется GH_TOKEN с правом записи в оба репозитория.
 * RELEASE_PUBLIC_CI=1 — публичную версию не собирать, а взять из GitHub Actions открытого репозитория:
 *   её собирает и подписывает SignPath .github/workflows/release-public.yml по тегу vX.Y.Z
 *   (тег ставит scripts/public-sync.cjs --push). RELEASE_REQUIRE_SIGNED=1 — без подписи не публиковать.
 * RELEASE_SKIP_BUILD=1 — не собирать заново (взять готовые файлы из release/public и release/staff).
 * RELEASE_ONLY=public|staff — собрать и выложить только одну версию.
 * RELEASE_DRY=1 — только собрать и проверить файлы, ничего не публикуя (токен не нужен).
 * RELEASE_RESUME=1 — дозагрузка после обрыва: репозитории, где эта версия уже опубликована,
 *   пропускаются (обычно вместе с RELEASE_SKIP_BUILD=1).
 */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const VERSION = pkg.version;
const TAG = `v${VERSION}`;
const PRODUCT = pkg.build.productName || pkg.productName;
const OUT_ROOT = path.resolve(ROOT, pkg.build.directories?.output || 'release');
const NOTES_FILE = path.join(ROOT, 'build', 'release-notes.md');
const TOKEN = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;

const PUBLIC_REPO = { owner: 'dewesdeveloper', repo: 'lustre-launcher' };
const STAFF_REPO = { owner: 'DewesDeveloper', repo: 'LustreHub-releases' };
// зеркало обновлений на нашем сервере: адрес для лаунчеров и папка на сервере
const MIRROR_URL = 'https://lustrehub.pro/updates';
const MIRROR_DIR = '/var/www/lustre-updates';

// Закрытый модуль: на время публичной сборки переносится сюда (вне src — его не увидят tsc и vite)
const PRIVATE_PATHS = ['src/pages/admin', 'src/api/admin.ts'];
const STASH = path.join(ROOT, '.release-private-stash');

const FLAVORS = {
  public: {
    outDir: path.join(OUT_ROOT, 'public'),
    exe: `${PRODUCT}-Setup-${VERSION}.exe`,
    yml: 'latest.yml',
    builderArgs: [],
    targets: [PUBLIC_REPO, STAFF_REPO],
  },
  staff: {
    outDir: path.join(OUT_ROOT, 'staff'),
    exe: `${PRODUCT}-Staff-Setup-${VERSION}.exe`,
    yml: 'staff.yml',
    builderArgs: [
      '-c.publish.provider=generic',
      `-c.publish.url=${MIRROR_URL}/staff`,
      '-c.publish.channel=staff',
      `-c.nsis.artifactName=${PRODUCT}-Staff-Setup-\${version}.\${ext}`,
      '-c.extraMetadata.lustreFlavor=staff',
    ],
    targets: [STAFF_REPO],
  },
};

function fail(msg) {
  restorePrivate(); // process.exit не выполняет finally — модуль админки возвращаем здесь
  console.error(`\n  РЕЛИЗ ОСТАНОВЛЕН: ${msg}\n`);
  process.exit(1);
}

// vendor/ не хранится в git, а без встроенного qBittorrent торренты у новых пользователей не заработают
// и без встроенного 7-Zip (7z.exe вместе с 7z.dll) у пользователей без 7-Zip не распакуются игры
for (const f of ['7z.exe', '7z.dll']) {
  if (!fs.existsSync(path.join(ROOT, 'vendor', '7z', f))) fail(`нет vendor/7z/${f}: см. vendor/README.md`);
}
if (!fs.existsSync(path.join(ROOT, 'vendor', 'qbittorrent', 'lustre-torrent.exe'))) {
  fail('нет vendor/qbittorrent/lustre-torrent.exe: см. vendor/README.md');
}

function run(cmd, args) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  // на Windows npm/npx — это .cmd: без shell execFileSync их не находит
  const shell = process.platform === 'win32' && /^(npm|npx)$/.test(cmd);
  execFileSync(cmd, args, { stdio: 'inherit', cwd: ROOT, shell });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const apiOf = ({ owner, repo }) => `https://api.github.com/repos/${owner}/${repo}`;
const nameOf = ({ owner, repo }) => `${owner}/${repo}`;
// Название релиза — из версии: раньше бралось из releaseName в package.json и застряло на «Public 0.1.8»
const releaseTitle = (target) => (nameOf(target) === nameOf(PUBLIC_REPO) ? `Public ${VERSION}` : `Lustre ${VERSION}`);

// ---------- закрытый модуль: убрать на время публичной сборки и обязательно вернуть ----------

function restorePrivate() {
  for (const rel of PRIVATE_PATHS) {
    const from = path.join(STASH, rel);
    if (fs.existsSync(from)) {
      fs.mkdirSync(path.dirname(path.join(ROOT, rel)), { recursive: true });
      fs.renameSync(from, path.join(ROOT, rel));
    }
  }
  fs.rmSync(STASH, { recursive: true, force: true });
}

function stashPrivate() {
  restorePrivate(); // остатки прошлого прерванного запуска
  for (const rel of PRIVATE_PATHS) {
    const src = path.join(ROOT, rel);
    if (!fs.existsSync(src)) continue;
    const to = path.join(STASH, rel);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.renameSync(src, to);
  }
}

for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { restorePrivate(); process.exit(130); });

function build(flavor) {
  const f = FLAVORS[flavor];
  const hasAdmin = fs.existsSync(path.join(ROOT, 'src/pages/admin/module.tsx')) || fs.existsSync(path.join(STASH, 'src/pages/admin/module.tsx'));
  if (flavor === 'staff' && !hasAdmin) fail('для сборки персонала нет модуля админки — выполните npm run admin:pull');
  if (flavor === 'public') stashPrivate();
  try {
    run('npm', ['run', 'build']);
    if (flavor === 'public') {
      // защита от ошибки: в публичной сборке не должно остаться кода админки
      const leaked = fs.readdirSync(path.join(ROOT, 'dist', 'assets'))
        .filter((n) => n.endsWith('.js'))
        .some((n) => fs.readFileSync(path.join(ROOT, 'dist', 'assets', n), 'utf8').includes('/admin/stats'));
      if (leaked) fail('в публичную сборку попал код админки');
    }
    fs.rmSync(f.outDir, { recursive: true, force: true });
    run('npx', ['electron-builder', '--publish', 'never', `-c.directories.output=${path.relative(ROOT, f.outDir)}`, ...f.builderArgs]);
  } finally {
    if (flavor === 'public') restorePrivate();
  }
}

// ---------- публичная версия из GitHub Actions (подписанная SignPath) ----------

async function fetchPublicFromCI() {
  const f = FLAVORS.public;
  const target = PUBLIC_REPO;
  const runs = await gh(target, 'GET', `/actions/workflows/release-public.yml/runs?per_page=30`);
  const run = (runs?.workflow_runs || []).find((r) => r.head_branch === TAG && r.status === 'completed' && r.conclusion === 'success');
  if (!run) fail(`в ${nameOf(target)} нет успешной сборки ${TAG} (Actions → Release (public, signed)): node scripts/public-sync.cjs --push и дождитесь подписи`);
  const arts = await gh(target, 'GET', `/actions/runs/${run.id}/artifacts?per_page=100`);
  const art = (arts?.artifacts || []).find((a) => a.name === `lustre-public-${VERSION}` && !a.expired);
  if (!art) fail(`у сборки ${run.html_url} нет артефакта lustre-public-${VERSION}`);

  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'lustre-ci-'));
  const zip = path.join(tmp, 'public.zip');
  const hdr = path.join(tmp, 'auth.hdr');
  fs.writeFileSync(hdr, `Authorization: Bearer ${TOKEN}\nAccept: application/vnd.github+json\n`, { mode: 0o600 });
  try {
    console.log(`> артефакт ${art.name} из ${run.html_url}`);
    execFileSync('curl', ['-sSL', '--fail', '-H', `@${hdr}`, '-o', zip, art.archive_download_url], { stdio: 'inherit' });
    fs.rmSync(f.outDir, { recursive: true, force: true });
    fs.mkdirSync(f.outDir, { recursive: true });
    execFileSync(require('7zip-bin').path7za, ['x', '-y', `-o${f.outDir}`, zip], { stdio: 'ignore' });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  // подписан ли установщик: без подписи — предупреждение (или стоп при RELEASE_REQUIRE_SIGNED=1)
  const exe = path.join(f.outDir, f.exe);
  let status = '';
  try {
    status = execFileSync('powershell', ['-NoProfile', '-Command', `(Get-AuthenticodeSignature -LiteralPath '${exe.replace(/'/g, "''")}').Status`], { encoding: 'utf8' }).trim();
  } catch { /* не Windows — проверить нечем */ }
  if (status === 'Valid') console.log(`  ${f.exe}: подпись действительна`);
  else if (process.env.RELEASE_REQUIRE_SIGNED === '1') fail(`${f.exe} не подписан (${status || 'проверка недоступна'})`);
  else console.warn(`  внимание: ${f.exe} не подписан (${status || 'проверка недоступна'}) — SignPath ещё не подключён?`);
}

// ---------- GitHub ----------

// Запрос к GitHub с повторами: сеть/прокси иногда рвут соединение или отдают пустое тело
async function gh(target, method, url, { body, headers = {}, okStatuses = [200, 201], attempts = 4 } = {}) {
  let lastErr;
  for (let i = 1; i <= attempts; i++) {
    try {
      const res = await fetch(url.startsWith('http') ? url : `${apiOf(target)}${url}`, {
        method,
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          ...headers,
        },
        body,
      });
      const text = await res.text();
      if (res.status === 404 && okStatuses.includes(404)) return null;
      if (!okStatuses.includes(res.status)) {
        const err = new Error(`${method} ${url}: HTTP ${res.status} ${text.slice(0, 300)}`);
        err.status = res.status;
        if (res.status < 500 && res.status !== 429) throw err; // 4xx — повтор не поможет
        throw Object.assign(err, { retry: true });
      }
      if (!text) {
        if (res.status === 204) return null;
        throw Object.assign(new Error(`${method} ${url}: пустой ответ`), { retry: true });
      }
      return JSON.parse(text);
    } catch (e) {
      lastErr = e;
      if (e.status && !e.retry) throw e;
      if (i < attempts) {
        console.warn(`  повтор ${i}/${attempts - 1}: ${e.message}`);
        await sleep(2000 * i);
      }
    }
  }
  throw lastErr;
}

// Загрузка файла через curl: Node fetch (undici) через HTTP-прокси рвёт соединение на больших
// телах (установщик ~150 МБ — «fetch failed» на каждой попытке), curl отправляет файл потоком.
// Токен — во временном файле заголовков, а не в аргументах (их видно в списке процессов).
function curlUpload(url, filePath) {
  const hdr = path.join(require('os').tmpdir(), `lustre-release-${process.pid}.hdr`);
  fs.writeFileSync(hdr, `Authorization: Bearer ${TOKEN}\nAccept: application/vnd.github+json\nContent-Type: application/octet-stream\n`, { mode: 0o600 });
  try {
    const out = execFileSync('curl', [
      '-sS', '--fail-with-body', '-X', 'POST', '-H', `@${hdr}`,
      '--data-binary', `@${filePath}`, '--retry', '0', '--max-time', '3600', url,
    ], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
    return JSON.parse(out);
  } catch (e) {
    const detail = (e.stdout || '').toString().slice(0, 300) || e.message;
    throw new Error(`curl: ${detail}`);
  } finally {
    fs.rmSync(hdr, { force: true });
  }
}

async function uploadAsset(target, release, filePath) {
  const name = path.basename(filePath);
  const size = fs.statSync(filePath).size;
  for (let i = 1; i <= 3; i++) {
    // оборванная загрузка оставляет битый ассет с тем же именем — убираем перед повтором
    const current = await gh(target, 'GET', `/releases/${release.id}/assets?per_page=100`);
    const stale = current.find((a) => a.name === name);
    if (stale) await gh(target, 'DELETE', `/releases/assets/${stale.id}`, { okStatuses: [204] });
    try {
      console.log(`  ${nameOf(target)}: загрузка ${name} (${(size / 1024 / 1024).toFixed(1)} МБ)…`);
      const asset = curlUpload(
        `https://uploads.github.com/repos/${target.owner}/${target.repo}/releases/${release.id}/assets?name=${encodeURIComponent(name)}`,
        filePath,
      );
      if (asset.size !== size) throw new Error(`размер не совпал: ${asset.size} ≠ ${size}`);
      return asset;
    } catch (e) {
      if (i === 3) throw e;
      console.warn(`  повтор загрузки ${name}: ${e.message}`);
      await sleep(3000 * i);
    }
  }
}

/** Файлы версии: установщик, blockmap и .yml (последним — он делает версию видимой апдейтеру) */
function artifacts(flavor) {
  const f = FLAVORS[flavor];
  const exe = path.join(f.outDir, f.exe);
  const yml = path.join(f.outDir, f.yml);
  for (const p of [exe, `${exe}.blockmap`, yml]) if (!fs.existsSync(p)) fail(`нет файла сборки ${p}`);
  const text = fs.readFileSync(yml, 'utf8');
  const version = text.match(/^version:\s*(.+)$/m)?.[1]?.trim();
  const sha = text.match(/^sha512:\s*(.+)$/m)?.[1]?.trim();
  if (version !== VERSION) fail(`${f.yml} описывает версию ${version}, а собирается ${VERSION}`);
  if (!text.includes(f.exe)) fail(`${f.yml} ссылается не на ${f.exe}`);
  const exeSha = crypto.createHash('sha512').update(fs.readFileSync(exe)).digest('base64');
  if (sha !== exeSha) fail(`sha512 в ${f.yml} не совпадает с установщиком`);
  return [exe, `${exe}.blockmap`, yml];
}

// ---------- зеркало на нашем сервере ----------

function mirrorTarget() {
  let local = {};
  try { local = JSON.parse(fs.readFileSync(path.join(__dirname, 'deploy.local.json'), 'utf8')); } catch { /* нет файла */ }
  const ssh = process.env.WEB_SSH || local.ssh;
  const key = process.env.WEB_SSH_KEY || path.join(require('os').homedir(), '.ssh', 'id_ed25519');
  return ssh ? { ssh, key } : null;
}

/**
 * Скопировать сборку на сервер: установщик и blockmap, последним — .yml (лаунчеры видят версию
 * только когда файлы уже на месте). Хранятся текущая и предыдущая версии — остальные удаляются.
 */
function mirror(flavor) {
  const t = mirrorTarget();
  if (!t) {
    console.warn('  зеркало пропущено: не задан сервер (WEB_SSH или scripts/deploy.local.json)');
    return;
  }
  const [exe, blockmap, yml] = artifacts(flavor);
  const dir = `${MIRROR_DIR}/${flavor}`;
  const base = ['-i', t.key, '-o', 'StrictHostKeyChecking=no', '-o', 'ConnectTimeout=25'];
  const rel = (f) => path.relative(ROOT, f); // scp из Git Bash принимает «C:\…» за адрес хоста
  const sshRun = (cmd) => run('ssh', [...base, t.ssh, cmd]);
  const scp = (files, dest) => {
    for (let i = 1; i <= 4; i++) {
      try { return run('scp', [...base, ...files.map(rel), `${t.ssh}:${dest}`]); } catch (e) {
        if (i === 4) throw e;
        console.warn(`  повтор копирования на сервер (${i}/3)`);
      }
    }
  };
  console.log(`> зеркало ${flavor}: ${MIRROR_URL}/${flavor}/`);
  sshRun(`mkdir -p ${dir}/.incoming`);
  scp([exe, blockmap, yml], `${dir}/.incoming/`);
  const keep = [path.basename(exe), `${path.basename(exe)}.blockmap`];
  // переносим установщик, потом .yml; из старых версий оставляем одну предыдущую
  sshRun([
    `cd ${dir}`,
    `mv -f .incoming/${keep[0]} .incoming/${keep[1]} .`,
    `mv -f .incoming/${path.basename(yml)} ${path.basename(yml)}`,
    `ls -1t *.exe | tail -n +3 | while read f; do rm -f "$f" "$f.blockmap"; done`,
    'chmod -R a+rX .',
  ].join(' && '));
}

/** Проверки до сборки: права на репозиторий, версия ещё не выпущена, текст релиза новый */
async function preflight(target, notes) {
  const repoInfo = await gh(target, 'GET', '', { okStatuses: [200, 404] });
  if (!repoInfo) fail(`нет доступа к ${nameOf(target)}: токену нужен доступ к репозиторию (Contents: Read and write)`);
  if (repoInfo.private) console.warn(`  ВНИМАНИЕ: ${nameOf(target)} приватный — лаунчеры не смогут скачать из него обновление`);
  const releases = await gh(target, 'GET', '/releases?per_page=100');
  const sameTag = releases.filter((r) => r.tag_name === TAG);
  if (sameTag.some((r) => !r.draft)) {
    if (process.env.RELEASE_RESUME === '1') {
      console.log(`  ${nameOf(target)}: ${TAG} уже опубликован — пропускаю`);
      return { done: true, staleDrafts: [] };
    }
    fail(`релиз ${TAG} в ${nameOf(target)} уже опубликован — поднимите версию в package.json`);
  }
  // created_at у релизов ненадёжен (совпадает у разных версий) — берём по публикации
  const previous = releases
    .filter((r) => !r.draft && r.tag_name !== TAG && r.published_at)
    .sort((a, b) => b.published_at.localeCompare(a.published_at))[0];
  if (previous && previous.body && previous.body.includes(notes)) {
    fail(`build/release-notes.md совпадает с текстом прошлого релиза ${previous.tag_name} — обновите его`);
  }
  return { done: false, staleDrafts: sameTag };
}

async function publish(target, files, body, staleDrafts) {
  for (const r of staleDrafts) {
    console.log(`  ${nameOf(target)}: удаляю старый черновик ${TAG} (id ${r.id})`);
    await gh(target, 'DELETE', `/releases/${r.id}`, { okStatuses: [204] });
  }
  console.log(`> создаю черновик ${TAG} в ${nameOf(target)}`);
  const release = await gh(target, 'POST', '/releases', {
    body: JSON.stringify({ tag_name: TAG, name: releaseTitle(target), body, draft: true, prerelease: false }),
    headers: { 'Content-Type': 'application/json' },
    okStatuses: [201],
    attempts: 1, // повтор создания мог бы сделать второй черновик
  });

  for (const f of files) await uploadAsset(target, release, f);

  const assets = await gh(target, 'GET', `/releases/${release.id}/assets?per_page=100`);
  for (const f of files) {
    const a = assets.find((x) => x.name === path.basename(f));
    if (!a || a.state !== 'uploaded' || a.size !== fs.statSync(f).size) {
      fail(`файл ${path.basename(f)} не загрузился целиком — черновик ${TAG} в ${nameOf(target)} оставлен неопубликованным`);
    }
  }
  await gh(target, 'PATCH', `/releases/${release.id}`, {
    body: JSON.stringify({ draft: false, make_latest: 'true' }),
    headers: { 'Content-Type': 'application/json' },
  });
  console.log(`  опубликован: https://github.com/${target.owner}/${target.repo}/releases/tag/${TAG}`);
}

(async () => {
  const dry = process.env.RELEASE_DRY === '1';
  if (!TOKEN && !dry) fail('не задан GH_TOKEN');
  const only = process.env.RELEASE_ONLY;
  if (only && !FLAVORS[only]) fail(`RELEASE_ONLY может быть public или staff, а не ${only}`);
  const flavors = only ? [only] : ['public', 'staff'];

  const notes = fs.existsSync(NOTES_FILE) ? fs.readFileSync(NOTES_FILE, 'utf8').trim() : '';
  if (!notes) fail(`пустой ${path.relative(ROOT, NOTES_FILE)} — его увидят пользователи в «Что нового»`);
  const body = `## Что нового в ${VERSION}\n\n${notes}\n`;

  // куда и какие версии выкладываем
  const plan = new Map(); // "owner/repo" → { target, flavors[] }
  for (const fl of flavors) {
    for (const t of FLAVORS[fl].targets) {
      const key = nameOf(t).toLowerCase();
      if (!plan.has(key)) plan.set(key, { target: t, flavors: [] });
      plan.get(key).flavors.push(fl);
    }
  }
  if (!dry) for (const p of plan.values()) Object.assign(p, await preflight(p.target, notes));

  const publicFromCI = process.env.RELEASE_PUBLIC_CI === '1' && flavors.includes('public');
  if (publicFromCI && process.env.RELEASE_SKIP_BUILD !== '1') await fetchPublicFromCI();
  if (process.env.RELEASE_SKIP_BUILD !== '1') {
    run('node', ['scripts/check-api-url.cjs']);
    for (const fl of flavors) if (!(publicFromCI && fl === 'public')) build(fl);
  }

  if (dry) {
    for (const fl of flavors) console.log(`  ${fl}: ${artifacts(fl).map((f) => path.relative(ROOT, f)).join(', ')}`);
    console.log('\nПробная сборка готова, ничего не опубликовано.');
    return;
  }
  for (const p of plan.values()) {
    if (p.done) continue;
    // staff.yml и latest.yml в одном релизе: публичные лаунчеры читают latest.yml, персонал — staff.yml
    const files = p.flavors.flatMap(artifacts);
    const ymls = files.filter((f) => f.endsWith('.yml'));
    await publish(p.target, [...files.filter((f) => !f.endsWith('.yml')), ...ymls], body, p.staleDrafts);
  }
  if (process.env.RELEASE_SKIP_MIRROR !== '1') for (const fl of flavors) mirror(fl);
  console.log(`\nГотово: ${TAG} опубликован.`);
})().catch((e) => fail(e.message));
