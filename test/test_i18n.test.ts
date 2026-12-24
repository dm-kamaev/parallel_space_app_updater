import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { en as coreEn, getLang as coreGetLang, ru as coreRu, setLang as coreSetLang, t as coreT } from '../src/core/i18n.ts';
import { en, getLang, ru, setLang, t } from '../src/desktop/i18n.ts';

function slots(text: string): string[] {
  return [...text.matchAll(/\$\{\w+\}/g)].map((match) => match[0]).sort();
}

test('Russian covers every English key', () => {
  assert.deepEqual(Object.keys(ru).sort(), Object.keys(en).sort());
});

test('placeholders match between languages', () => {
  for (const key of Object.keys(en) as (keyof typeof en)[]) {
    assert.deepEqual(slots(ru[key]), slots(en[key]), key);
  }
});

test('translates with the selected language and params', () => {
  setLang('ru');
  assert.equal(getLang(), 'ru');
  assert.equal(t('saved', { name: 'com.example' }), 'Сохранено com.example');
  setLang('en');
  assert.equal(t('saved', { name: 'com.example' }), 'Saved com.example');
});

test('core Russian covers every English key', () => {
  assert.deepEqual(Object.keys(coreRu).sort(), Object.keys(coreEn).sort());
});

test('core placeholders match between languages', () => {
  for (const key of Object.keys(coreEn) as (keyof typeof coreEn)[]) {
    assert.deepEqual(slots(coreRu[key]), slots(coreEn[key]), key);
  }
});

test('core translates with the selected language and params', () => {
  coreSetLang('ru');
  assert.equal(coreGetLang(), 'ru');
  assert.equal(coreT('checking', { packageName: 'com.example' }), 'Проверяем com.example');
  assert.equal(coreT('toolMissing', { tool: 'adb' }), 'Отсутствует необходимый инструмент: adb');
  coreSetLang('en');
  assert.equal(coreT('checking', { packageName: 'com.example' }), 'Checking com.example');
  assert.equal(coreT('readOnly'), 'Read-only mode; rerun with --apply to update');
});

test('cli speaks the language selected with --lang', (context: TestContext) => {
  const cli = fileURLToPath(new URL('../src/cli/main.ts', import.meta.url));
  // the runner exports NODE_V8_COVERAGE into inherited envs; point the CLI child at a scratch dir
  // so its coverage is not merged into this test run's report
  const scratch = mkdtempSync(join(tmpdir(), 'parallel-child-coverage-'));
  context.after(() => rmSync(scratch, { recursive: true, force: true }));
  const env = { ...process.env, NODE_V8_COVERAGE: scratch };
  const destination = join(scratch, 'out.apk');
  const ruRun = spawnSync(process.execPath, [cli, '--lang', 'ru', '--identify', 'not a url', destination], { encoding: 'utf8', env });
  assert.notEqual(ruRun.status, 0);
  assert.match(ruRun.stderr, /ОШИБКА: Укажите URL загрузки/);
  const enRun = spawnSync(process.execPath, [cli, '--lang', 'en', '--identify', 'not a url', destination], { encoding: 'utf8', env });
  assert.notEqual(enRun.status, 0);
  assert.match(enRun.stderr, /ERROR: Download URL required/);
  const badRun = spawnSync(process.execPath, [cli, '--lang', 'fr', '--device-info'], { encoding: 'utf8', env });
  assert.notEqual(badRun.status, 0);
  assert.match(badRun.stderr, /Unsupported language: fr/);
});
