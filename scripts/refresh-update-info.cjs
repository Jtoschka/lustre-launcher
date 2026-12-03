#!/usr/bin/env node
/**
 * После подписи установщика (SignPath, см. .github/workflows/release-public.yml) файл меняется, а
 * latest.yml и .blockmap electron-builder посчитал для неподписанного: апдейтер у пользователей
 * отклонил бы обновление по sha512. Скрипт заново строит .blockmap тем же кодом electron-builder и
 * переписывает sha512 и size в .yml.
 *
 *   node scripts/refresh-update-info.cjs <папка сборки> [latest.yml]
 */
const fs = require('fs');
const path = require('path');
const { buildBlockMap } = require('app-builder-lib/out/targets/blockmap/blockmap');

async function main() {
  const dir = path.resolve(process.argv[2] || 'release/public');
  const ymlFile = path.join(dir, process.argv[3] || 'latest.yml');
  let yml = fs.readFileSync(ymlFile, 'utf8');
  const exeName = yml.match(/^path:\s*(.+)$/m)?.[1]?.trim();
  if (!exeName) throw new Error(`в ${ymlFile} нет path:`);
  const exe = path.join(dir, exeName);
  const oldSha = yml.match(/^sha512:\s*(.+)$/m)?.[1]?.trim();

  const info = await buildBlockMap(exe, 'gzip', `${exe}.blockmap`);
  // sha512 встречается дважды (files[0] и верхний уровень), size — в files[0]
  yml = yml.split(oldSha).join(info.sha512).replace(/^(\s+size:\s*)\d+$/m, `$1${info.size}`);
  fs.writeFileSync(ymlFile, yml);
  console.log(`${path.basename(ymlFile)}: ${exeName} ${info.size} байт, sha512 ${oldSha === info.sha512 ? 'не изменился' : 'обновлён'}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
