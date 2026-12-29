/*
 * notice.test.js — 著作権の注意書き（計画 docs/plans/2026-12-25-ip-notice.md）: main が src/licenses/NaTsu.txt を読んで app:version で渡し、
 * ［設定］→［更新］の［著作権と使用について］に全文を出す。読めないときは行を出さず、起動は止めない。
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { load } = require('./helpers/simrun.js');

const SRC = path.join(__dirname, '..', 'src');
const APP = path.join(SRC, 'renderer', 'app.html');
const T = { timeout: 10000 };
const TEXT = fs.readFileSync(path.join(SRC, 'licenses', 'NaTsu.txt'), 'utf8').replace(/\r\n/g, '\n').trim();
const open = (notice) => load(APP, { returns: { pagesSearch: () => [], appVersion: () => ({ version: '0.4.0', repo: '', ...(notice === undefined ? {} : { notice }) }) } });
const $ = (l, id) => l.document.getElementById(id);

test('main は注意書きの全文を読む。読めないときは空の字で、投げない', () => {
  const line = /^function readAppNotice\(\) \{.*\}$/m.exec(fs.readFileSync(path.join(SRC, 'main.js'), 'utf8'));
  assert.ok(line, 'readAppNotice が無い');
  const make = (f) => new Function('fs', 'path', '__dirname', `${line[0]}\nreturn readAppNotice();`)(f, path, SRC);
  assert.strictEqual(make(fs), TEXT);
  assert.strictEqual(make({ readFileSync: () => 'あ\r\nい\r\n' }), 'あ\nい');
  assert.strictEqual(make({ readFileSync: () => { throw new Error('ENOENT'); } }), '');
});

test('［著作権と使用について］は初めは閉じていて、開くと main の字がそのまま出る（HTML として読まない）', T, async () => {
  const text = `${TEXT}\n<b>x</b>`;
  const l = await open(text);
  await l.drain();
  const d = $(l, 'appNotice');
  assert.strictEqual(d.tagName.toLowerCase(), 'details');
  assert.strictEqual(d.hidden, false);
  assert.strictEqual(d.hasAttribute('open'), false);
  assert.strictEqual(d.querySelector('summary').textContent, '著作権と使用について');
  assert.strictEqual($(l, 'appNoticeText').textContent, text);
  assert.strictEqual($(l, 'appNoticeText').children.length, 0);
  assert.deepStrictEqual(l.errors.map((e) => e.message), []);
});

test('字が届かない・空・形が違うときは行を出さない', T, async () => {
  for (const v of [undefined, '', '  \n', null, 5, { a: 1 }]) {
    const l = await open(v);
    await l.drain();
    assert.strictEqual($(l, 'appNotice').hidden, true, JSON.stringify(v));
    assert.deepStrictEqual(l.errors.map((e) => e.message), []);
  }
});

test('設定の検索の「著作権」で、出ている行に当たる', T, async () => {
  const l = await open(TEXT);
  await l.drain();
  const b = $(l, 'setSearch');
  b.value = '著作権';
  b.dispatchEvent({ type: 'input', target: b });
  await l.drain();
  assert.strictEqual($(l, 'setEmpty').hidden, true);
  assert.strictEqual($(l, 'appNotice').classList.contains('set-miss'), false);
});
