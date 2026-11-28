import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { downloadImages, remoteImageUrl } from '../src/assets.js';
import { buildModel } from '../src/parse.js';
import { renderObjects } from '../src/render-html.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');
const okResponse = () => new Response(PNG, { status: 200 });

async function withFetch(t, impl) {
  const orig = globalThis.fetch;
  globalThis.fetch = impl;
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'hx-'));
  t.after(async () => {
    globalThis.fetch = orig;
    await fs.rm(dir, { recursive: true, force: true });
  });
  return dir;
}

test('assets: если картинка не скачалась, вместо пустого src - ссылка на хранилище Holst, а сбой попадает в failed', async (t) => {
  const dir = await withFetch(t, async (url) => {
    if (String(url).includes('bad')) throw new TypeError('fetch failed');
    return okResponse();
  });
  const map = await downloadImages(['good.png', 'bad.png'], dir, { retryDelayMs: 0 });
  assert.equal(map.get('good.png').file, 'assets/good.png');
  assert.equal(map.get('bad.png').file, remoteImageUrl('bad.png'));
  assert.match(map.get('bad.png').file, /^https:\/\/storage-edge\.app\.holst\.so\/storage\/bad\.png$/);
  assert.equal(map.get('bad.png').remote, true);
  assert.deepEqual(map.failed.map((f) => f.name), ['bad.png']);
});

test('assets: сбой сети повторяется, четвертая попытка проходит', async (t) => {
  let calls = 0;
  const dir = await withFetch(t, async () => {
    calls++;
    if (calls < 4) throw new TypeError('fetch failed');
    return okResponse();
  });
  const map = await downloadImages(['a.png'], dir, { retryDelayMs: 0 });
  assert.equal(calls, 4);
  assert.equal(map.get('a.png').file, 'assets/a.png');
  assert.equal(map.failed.length, 0);
});

test('assets: 404 не повторяется', async (t) => {
  let calls = 0;
  const dir = await withFetch(t, async () => { calls++; return new Response('no', { status: 404 }); });
  const map = await downloadImages(['gone.png'], dir, { retryDelayMs: 0 });
  assert.equal(calls, 1);
  assert.equal(map.failed.length, 1);
});

test('assets: 503 повторяется', async (t) => {
  let calls = 0;
  const dir = await withFetch(t, async () => { calls++; return calls < 2 ? new Response('busy', { status: 503 }) : okResponse(); });
  const map = await downloadImages(['a.png'], dir, { retryDelayMs: 0 });
  assert.equal(calls, 2);
  assert.equal(map.failed.length, 0);
});

test('render: картинка без адреса не выводится как <img src="">, а с адресом - корректный тег', () => {
  const objects = [
    { id: 'f', type: 'frame', labelText: 'f', position: { x: 0, y: 0 }, width: 1000, height: 800, zIndex: 1 },
    { id: 'i', type: 'image', parentId: 'f', name: 'x.png', position: { x: 10, y: 10 }, width: 100, height: 100, zIndex: 2 },
  ];
  const model = buildModel({ title: 't', objects, docs: {} });
  assert.doesNotMatch(renderObjects(model, model.objects, { ox: 0, oy: 0, imageUrl: () => '' }).html, /src=""/);
  assert.match(renderObjects(model, model.objects, { ox: 0, oy: 0, imageUrl: () => 'assets/x.png' }).html, /<img class="o image" data-id="i"/);
});
