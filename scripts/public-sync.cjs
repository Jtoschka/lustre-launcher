#!/usr/bin/env node
/**
 * Переносит открытый код лаунчера в открытый репозиторий dewesdeveloper/lustre-launcher: в нём
 * GitHub Actions собирает публичную версию, и её подписывает SignPath Foundation
 * (.github/workflows/release-public.yml). Переносится ровно то, что закоммичено (git archive HEAD):
 * закрытый модуль админки, ключи и локальные настройки в git не хранятся и сюда не попадут —
 * это ещё раз проверяется по списку FORBIDDEN.
 *
 *   node scripts/public-sync.cjs           — обновить рабочую копию открытого репозитория и закоммитить
 *   node scripts/public-sync.cjs --push    — то же и отправить на GitHub вместе с тегом vX.Y.Z
 *                                            (тег запускает сборку и подпись)
 * Папка открытого репозитория — PUBLIC_REPO_DIR, по умолчанию ../public/lustre-launcher.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DEST = path.resolve(process.env.PUBLIC_REPO_DIR || path.join(ROOT, '..', 'public', 'lustre-launcher'));
const VERSION = require(path.join(ROOT, 'package.json')).version;
const TAG = `v${VERSION}`;
const PUSH = process.argv.includes('--push');

// не должно оказаться в открытом репозитории ни при каких условиях
const FORBIDDEN = [
  /^src\/pages\/admin\//, /^src\/api\/admin\.ts$/, /(^|\/)config\.env$/, /(^|\/)(oauth|smtp)\.env$/,
  /deploy\.local\.json$/, /^docs\/TECHNICAL\.md$/, /\.(pem|key|pfx|p12)$/i, /^\.release-private-stash\//,
];

const git = (cwd, args, opts = {}) => (execFileSync('git', args, { cwd, encoding: 'utf8', ...opts }) || '').trim();
const fail = (msg) => { console.error(`\n  PUBLIC-SYNC: ${msg}\n`); process.exit(1); };

function main() {
  if (!fs.existsSync(path.join(DEST, '.git'))) fail(`нет открытого репозитория в ${DEST}`);
  if (!/lustre-launcher(\.git)?$/.test(git(DEST, ['remote', 'get-url', 'origin']))) fail(`${DEST}: origin — не lustre-launcher`);
  if (git(DEST, ['status', '--porcelain'])) fail(`в ${DEST} есть незакоммиченные изменения — разберитесь с ними`);
  if (git(ROOT, ['status', '--porcelain', '--untracked-files=no'])) {
    console.warn('  внимание: в проекте есть незакоммиченные изменения — в открытый репозиторий попадёт только закоммиченное');
  }

  const files = git(ROOT, ['ls-tree', '-r', '--name-only', 'HEAD']).split('\n').filter(Boolean);
  const bad = files.filter((f) => FORBIDDEN.some((re) => re.test(f)));
  if (bad.length) fail(`в коммите закрытые файлы: ${bad.join(', ')}`);

  if (PUSH) git(DEST, ['pull', '--ff-only'], { stdio: 'inherit' });

  // всё, что отслеживается в открытом репозитории, но в коде больше нет, — удалить
  const keep = new Set(files);
  for (const f of git(DEST, ['ls-files']).split('\n').filter(Boolean)) {
    if (!keep.has(f)) fs.rmSync(path.join(DEST, f), { force: true });
  }
  // содержимое HEAD как есть (двоичные файлы и окончания строк — без изменений)
  const zip = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'lustre-public-')), 'src.zip');
  try {
    git(ROOT, ['archive', '--format=zip', '-o', zip, 'HEAD']);
    execFileSync(require('7zip-bin').path7za, ['x', '-y', `-o${DEST}`, zip], { stdio: 'ignore' });
  } finally {
    fs.rmSync(path.dirname(zip), { recursive: true, force: true });
  }

  git(DEST, ['add', '-A']);
  const changed = git(DEST, ['status', '--porcelain']);
  if (changed) {
    const src = git(ROOT, ['rev-parse', '--short', 'HEAD']);
    git(DEST, ['commit', '-q', '-m', `Lustre ${VERSION}`, '-m', `Открытый код лаунчера, сборка ${src}.`]);
    console.log(`  закоммичено: Lustre ${VERSION} (${changed.split('\n').length} файлов)`);
  } else {
    console.log('  изменений нет — открытый репозиторий уже совпадает с кодом');
  }

  const head = git(DEST, ['rev-parse', 'HEAD']);
  const tagged = git(DEST, ['tag', '--list', TAG]);
  if (!tagged) git(DEST, ['tag', TAG]);
  else if (git(DEST, ['rev-list', '-n', '1', TAG]) !== head) fail(`тег ${TAG} уже стоит на другом коммите — поднимите версию`);

  if (PUSH) {
    git(DEST, ['push', 'origin', 'HEAD'], { stdio: 'inherit' });
    git(DEST, ['push', 'origin', TAG], { stdio: 'inherit' });
    console.log(`  отправлено: ${TAG} — сборка и подпись: https://github.com/dewesdeveloper/lustre-launcher/actions`);
  } else {
    console.log(`  готово локально (${DEST}); отправить на GitHub: node scripts/public-sync.cjs --push`);
  }
}

main();
