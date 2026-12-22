import assert from 'node:assert/strict';
import test from 'node:test';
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
