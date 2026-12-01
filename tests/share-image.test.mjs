import test from 'node:test';
import assert from 'node:assert/strict';
import { characters } from '../generator.js';
import { wrapImageText, drawResultImage, copyResultImage } from '../share-image.js';

function fakeCanvas({ nullBlob = false } = {}) {
  const text = [];
  const context = {
    font: '24px sans-serif',
    fillStyle: '', textBaseline: '', textAlign: '',
    measureText(value) { return { width: characters(value).length * (Number(this.font.match(/(\d+)px/)?.[1] || 24) * 0.75) }; },
    fillRect() {},
    fillText(value, x, y) { text.push({ value, x, y, font: this.font }); }
  };
  return { width: 0, height: 0, text, getContext: () => context, toBlob(callback, type) { callback(nullBlob ? null : new Blob(['test PNG'], { type })); } };
}
const entry = { word: 'ポケットモンスター', result: 'ポモター', before: 9, after: 4, reduction: 56 };

test('image renderer includes the actual result, statistics and clean site URL', () => {
  const canvas = fakeCanvas();
  drawResultImage(canvas, entry, 'https://example.com/?token=private#result');
  assert.equal(canvas.width, 1200);
  assert.ok(canvas.height >= 630 && canvas.height <= 8192);
  assert.ok(canvas.text.some(item => item.value === 'ポモター'));
  assert.ok(canvas.text.some(item => item.value === '「ポケットモンスター」'));
  assert.ok(canvas.text.some(item => item.value.includes('省略率 56%')));
  assert.ok(canvas.text.some(item => item.value === 'https://example.com/'));
  assert.ok(canvas.text.every(item => !item.value.includes('private')));
  assert.ok(canvas.text.every(item => item.y >= 0 && item.y + Number(item.font.match(/(\d+)px/)[1]) < canvas.height));
});

test('wrapping preserves Unicode graphemes and marks truncated text', () => {
  const context = fakeCanvas().getContext();
  const family = '👨‍👩‍👧‍👦';
  assert.deepEqual(wrapImageText(context, family.repeat(3), 36), [family.repeat(2), family]);
  assert.deepEqual(wrapImageText(context, 'か\u3099き\u3099く\u3099', 36), ['か\u3099き\u3099', 'く\u3099']);
  assert.deepEqual(wrapImageText(context, 'abcdef', 36, 1), ['a…']);
});

test('long results expand the image and extreme lengths stay within canvas bounds', () => {
  for (const count of [60, 2000, 30000]) {
    const canvas = fakeCanvas();
    drawResultImage(canvas, { word: '長'.repeat(count * 2), result: '長'.repeat(count), before: count * 2, after: count, reduction: 50 }, 'https://example.com/');
    assert.ok(canvas.height > 630 && canvas.height <= 8192);
    if (count > 60) assert.ok(canvas.text.some(item => item.value.endsWith('…')));
    assert.ok(canvas.text.every(item => item.y < canvas.height));
  }
});

function environment({ mode = 'copy', nullBlob = false } = {}) {
  const copied = [];
  const downloads = [];
  const canvas = fakeCanvas({ nullBlob });
  globalThis.document = {
    fonts: { ready: Promise.resolve() },
    body: { append() {} },
    createElement(tag) {
      if (tag === 'canvas') return canvas;
      return { href: '', download: '', click() { downloads.push(this.download); }, remove() {} };
    }
  };
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: mode === 'unsupported' ? {} : { write: async items => { if (mode === 'denied') throw Error('denied'); copied.push(items[0]); } } } });
  globalThis.ClipboardItem = class { constructor(data) { this.data = data; } };
  return { copied, downloads, canvas };
}

test('clipboard write starts before asynchronous PNG generation finishes', async () => {
  const env = environment();
  let ready;
  document.fonts.ready = new Promise(resolve => { ready = resolve; });
  const pending = copyResultImage(entry, 'https://example.com/');
  assert.equal(env.copied.length, 1);
  assert.ok(env.copied[0].data['image/png'] instanceof Promise);
  ready();
  assert.equal(await pending, 'copied');
  const png = await env.copied[0].data['image/png'];
  assert.equal(png.type, 'image/png');
  assert.ok(png.size > 0);
  assert.equal(env.downloads.length, 0);
});

test('unsupported or denied image clipboard saves the same PNG instead', async () => {
  for (const mode of ['unsupported', 'denied']) {
    const env = environment({ mode });
    assert.equal(await copyResultImage(entry, 'https://example.com/'), 'downloaded');
    assert.deepEqual(env.downloads, ['katteni-ryakusuna.png']);
  }
});

test('PNG encoding failures do not claim copy or download success', async () => {
  const env = environment({ mode: 'unsupported', nullBlob: true });
  await assert.rejects(copyResultImage(entry, 'https://example.com/'), /PNG creation failed/);
  assert.equal(env.downloads.length, 0);
});
