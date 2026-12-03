#!/usr/bin/env node
// Проверка перевода Unreal с зашифрованными паками (AES-256 ECB, как в UE) без настоящей игры:
// собирает во временной папке «игру» с зашифрованными паками разных версий, читает текст по ключу,
// собирает незашифрованный патч LustreRu_P.pak и проверяет его; плюс поведение без ключа и с неверным.
// Запуск: node scripts/dev/translator-unreal-aes-test.cjs  (код выхода 1 — есть ошибки)
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const unreal = require('../../electron/translator/unreal.cjs')
const translator = require('../../electron/translator/index.cjs')

const { readPak, readEntry, parseLocres, writePak } = unreal._internal

const KEY = crypto.randomBytes(32)
const WRONG = crypto.randomBytes(32)
const KEY_HEX = '0x' + KEY.toString('hex').toUpperCase()

// --- locres v2 / locmeta ---
const LOCRES_MAGIC = Buffer.from([0x0E, 0x14, 0x74, 0x75, 0x67, 0x4A, 0x03, 0xFC, 0x4A, 0x15, 0x90, 0x9D, 0xC3, 0x37, 0x7F, 0x1B])
const LOCMETA_MAGIC = Buffer.from([0x4F, 0xEE, 0x4C, 0xA1, 0x68, 0x48, 0x55, 0x83, 0x6C, 0x4C, 0x46, 0xBD, 0x70, 0xDA, 0x50, 0x7C])
function fstr(s) {
  const b = Buffer.alloc(4 + s.length + 1)
  b.writeInt32LE(s.length + 1)
  b.write(s, 4, 'latin1')
  return b
}
function locres(strings) {
  const ns = Buffer.from('fake-namespaces-and-keys')
  const head = Buffer.alloc(16 + 1 + 8)
  LOCRES_MAGIC.copy(head)
  head[16] = 2
  head.writeBigUInt64LE(BigInt(head.length + ns.length), 17)
  const arr = [Buffer.alloc(4)]
  arr[0].writeInt32LE(strings.length)
  for (const s of strings) { const rc = Buffer.alloc(4); rc.writeInt32LE(1); arr.push(fstr(s), rc) }
  return Buffer.concat([head, ns, ...arr])
}
const locmeta = (culture) => Buffer.concat([LOCMETA_MAGIC, Buffer.from([1]), fstr(culture)])

const EN = ['New Game', 'Continue', 'Settings', 'Quit to desktop']
const BIG = crypto.randomBytes(200_000) // несколько блоков сжатия по 64 КБ

function gameFiles() {
  return [
    { path: 'Proj/Content/Localization/Game/en/Game.locres', data: locres(EN) },
    { path: 'Proj/Content/Localization/Game/de/Game.locres', data: locres(['Neues Spiel', 'Weiter', 'Einstellungen', 'Beenden']) },
    { path: 'Proj/Content/Localization/Game/Game.locmeta', data: locmeta('en') },
    { path: 'Proj/Content/Movies/intro.bin', data: BIG },
  ]
}

// Папка «игры»: <root>/Game/Proj/Content/Paks/<paks>
function makeGame(name, paks, { iostore = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `lustre-ue-${name}-`))
  const paksDir = path.join(root, 'Game', 'Proj', 'Content', 'Paks')
  fs.mkdirSync(paksDir, { recursive: true })
  for (const [file, buf] of Object.entries(paks)) fs.writeFileSync(path.join(paksDir, file), buf)
  if (iostore) { fs.writeFileSync(path.join(paksDir, 'global.utoc'), ''); fs.writeFileSync(path.join(paksDir, 'global.ucas'), '') }
  return root
}

let failed = 0
const roots = []
async function test(name, fn) {
  try { await fn(); console.log('ok  ', name) } catch (e) { failed++; console.error('FAIL', name, '\n    ', e?.stack || e) }
}

// Полный путь: без ключа — просьба о ключе, неверный — ошибка, верный — текст и патч
async function scenario(name, pakBuf, { iostore = false } = {}) {
  const root = makeGame(name, { 'pakchunk0-Windows.pak': pakBuf }, { iostore })
  roots.push(root)

  await test(`${name}: без ключа панель просит ключ, перевод не начинается`, () => {
    const st = translator.status(root)
    assert.equal(st.supported, true)
    assert.equal(st.engine, 'unreal')
    assert.equal(st.blocked, null)
    assert.equal(st.encryption?.keyState, 'none')
    assert.equal(st.encryption?.encrypted, 1)
    const ctx = translator.detect(root)
    assert.throws(() => ctx.module.extract(ctx), (e) => e.code === 'need-key')
  })

  await test(`${name}: неверный ключ — понятная ошибка`, () => {
    const st = translator.status(root, { aesKey: WRONG, keySource: 'manual' })
    assert.equal(st.encryption?.keyState, 'bad')
    const ctx = { ...translator.detect(root), aesKey: WRONG }
    assert.throws(() => ctx.module.extract(ctx), (e) => e.code === 'bad-key' && /не подходит/.test(e.message))
  })

  await test(`${name}: верный ключ — текст читается, патч собирается`, async () => {
    const st = translator.status(root, { aesKey: KEY, keySource: 'server' })
    assert.equal(st.encryption?.keyState, 'ok')
    assert.equal(st.encryption?.keySource, 'server')
    const ctx = { ...translator.detect(root), aesKey: KEY }
    const ex = ctx.module.extract(ctx)
    assert.deepEqual(ex.segments.map(s => s.text), EN)
    const table = { 'New Game': 'Новая игра', Continue: 'Продолжить', Settings: 'Настройки' }
    await ctx.module.apply(ctx, { table })
    assert.equal(ctx.module.isApplied(ctx), true)
    // патч незашифрован и читается без ключа; оригинальный пак не изменён
    const patchFile = path.join(ctx.paksDir, 'LustreRu_P.pak')
    const patch = readPak(patchFile)
    assert.equal(patch.error, undefined)
    assert.equal(patch.encrypted, false)
    const e = patch.files.get('Proj/Content/Localization/Game/en/Game.locres')
    assert.ok(e, 'в патче есть locres')
    const out = parseLocres(readEntry(patchFile, patch, e)).strings
    assert.deepEqual(out, ['Новая игра', 'Продолжить', 'Настройки', 'Quit to desktop'])
    assert.ok(fs.readFileSync(path.join(ctx.paksDir, 'pakchunk0-Windows.pak')).equals(pakBuf))
    // большой файл в несколько блоков расшифровывается целиком
    const orig = readPak(path.join(ctx.paksDir, 'pakchunk0-Windows.pak'), KEY)
    assert.ok(readEntry(path.join(ctx.paksDir, 'pakchunk0-Windows.pak'), orig, orig.files.get('Proj/Content/Movies/intro.bin')).equals(BIG))
    await ctx.module.revert(ctx)
    assert.equal(ctx.module.isApplied(ctx), false)
  })
}

;(async () => {
  await scenario('v11-ue5-zlib', writePak(gameFiles(), 11, false, { key: KEY, compress: true }), { iostore: true })
  await scenario('v11-ue5-plain', writePak(gameFiles(), 11, false, { key: KEY }), { iostore: true })
  await scenario('v8-ue4-zlib', writePak(gameFiles(), 8, false, { key: KEY, compress: true }))
  await scenario('v8a-ue4', writePak(gameFiles(), 8, true, { key: KEY }))
  await scenario('v4-ue4-zlib', writePak(gameFiles(), 4, false, { key: KEY, compress: true }))

  // Индекс открыт, зашифрованы только данные записей: без ключа — просьба о ключе, с ключом — текст
  await test('индекс открыт, данные зашифрованы', () => {
    const pak = writePak(gameFiles(), 11, false, { key: KEY, compress: true })
    // расшифровываем индексы обратно и снимаем флаг шифрования индекса в футере
    const root = makeGame('entry-only', { 'a.pak': pak })
    roots.push(root)
    const file = path.join(root, 'Game', 'Proj', 'Content', 'Paks', 'a.pak')
    const p = readPak(file, KEY)
    const buf = Buffer.from(fs.readFileSync(file))
    const decIdx = unreal._internal.aesDecrypt(buf.subarray(p.indexOffset, buf.length - (16 + 1 + 44 + 160)), KEY)
    decIdx.copy(buf, p.indexOffset)
    buf[p.footerPos - 1] = 0
    fs.writeFileSync(file, buf)
    const ctx = translator.detect(root)
    assert.equal(translator.status(root).encryption, null)
    assert.throws(() => ctx.module.extract(ctx), (e) => e.code === 'need-key')
    const ctx2 = { ...translator.detect(root), aesKey: KEY }
    assert.deepEqual(ctx2.module.extract(ctx2).segments.map(s => s.text), EN)
    const ctx3 = { ...translator.detect(root), aesKey: WRONG }
    assert.throws(() => ctx3.module.extract(ctx3), (e) => e.code === 'bad-key')
  })

  await test('незашифрованный пак читается как раньше', () => {
    const root = makeGame('plain', { 'a.pak': writePak(gameFiles(), 11) })
    roots.push(root)
    assert.equal(translator.status(root).encryption, null)
    const ctx = translator.detect(root)
    assert.deepEqual(ctx.module.extract(ctx).segments.map(s => s.text), EN)
  })

  await test('формат ключа: 0x-hex, hex, base64; мусор отклоняется', () => {
    assert.ok(unreal.parseAesKey(KEY_HEX).equals(KEY))
    assert.ok(unreal.parseAesKey(KEY.toString('hex')).equals(KEY))
    assert.ok(unreal.parseAesKey(KEY.toString('base64')).equals(KEY))
    assert.equal(unreal.parseAesKey('0x1234'), null)
    assert.equal(unreal.parseAesKey('z'.repeat(64)), null)
    assert.equal(unreal.formatAesKey(KEY), KEY_HEX)
  })

  await test('ручной ключ: проверка по пакам, сохранение, приоритет над ключом каталога', async () => {
    const root = roots[0]
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lustre-tr-data-'))
    roots.push(dataDir)
    assert.match((await translator.setKey({ dataDir, id: 'g1', installPath: root, key: '0x12' })).error, /64/)
    assert.match((await translator.setKey({ dataDir, id: 'g1', installPath: root, key: WRONG.toString('hex') })).error, /не подходит/)
    assert.equal(translator.resolveKey(dataDir, 'g1', KEY_HEX).source, 'server')
    assert.deepEqual(await translator.setKey({ dataDir, id: 'g1', installPath: root, key: KEY.toString('base64') }), { ok: true })
    const r = translator.resolveKey(dataDir, 'g1', WRONG.toString('hex'))
    assert.equal(r.source, 'manual')
    assert.ok(r.key.equals(KEY))
    assert.deepEqual(await translator.setKey({ dataDir, id: 'g1', installPath: root, key: '' }), { ok: true })
    assert.equal(translator.resolveKey(dataDir, 'g1', '').source, null)
  })

  for (const r of roots) fs.rmSync(r, { recursive: true, force: true })
  if (failed) { console.error(`\n${failed} проверок не прошло`); process.exit(1) }
  console.log('\nвсе проверки прошли')
})()
