import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { buildModel, collectLinks } from '../src/parse.js';
import { renderObjects } from '../src/render-html.js';
import { buildViewerHtml } from '../src/build-viewer.js';
import { buildLinksMd } from '../src/links-md.js';
import { parseArgs, prepareOutDir, UsageError } from '../src/cli.js';

const col = (c) => ({ color: c, opacity: 1 });
const frame = (id, extra = {}) => ({ id, type: 'frame', labelText: id, position: { x: 0, y: 0 }, width: 1000, height: 800, fillColor: col(0xffffff), zIndex: 1, ...extra });
const para = (runs) => [{ type: 'paragraph', depth: 0, runs }];
const noImg = () => '';

test('xss: недопустимые значения в style не выходят из атрибута', () => {
  const evil = 'left"><img src=x onerror=alert(1)>';
  const objects = [
    frame('root', { width: 5000, height: 4000 }),
    frame('f', { parentId: 'root' }),
    { id: 's', type: 'shape', parentId: 'f', documentId: 'd', position: { x: 10, y: 10 }, width: 300, height: 100, horizontalAlign: evil, verticalAlign: evil, fontSize: evil, strokeWidth: evil, rotation: evil, strokeColor: col(0), zIndex: 3 },
    { id: 't', type: 'simple-text', parentId: 'f', documentId: 'd', position: { x: 10, y: 200 }, width: 100, textScale: evil, horizontalAlign: evil, rotation: evil, zIndex: 4 },
    { id: 'a', type: 'arrow', strokeWidth: evil, rotation: evil, start: { point: { x: 0, y: 0 } }, end: { point: { x: 100, y: 100 } }, arrowheadEnd: 'miro', zIndex: 5 },
  ];
  const model = buildModel({ title: 't', objects, docs: { d: para([{ text: 'x' }]) } });
  const html = buildViewerHtml(model, { imageUrl: noImg, fontUrl: () => '' });
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /onerror=alert/);
});

test('ссылки: javascript: превращается в текст и не попадает в список ссылок', () => {
  const objects = [frame('f'), { id: 't', type: 'simple-text', parentId: 'f', documentId: 'd', position: { x: 1, y: 1 }, width: 100, zIndex: 2 }];
  const docs = { d: para([{ text: 'плохая', link: 'javascript:alert(1)' }, { text: ' tel', link: 'tel:+123' }, { text: ' хорошая', link: 'https://ok.example/' }]) };
  const model = buildModel({ title: 't', objects, docs });
  const links = collectLinks(model).flatMap((g) => g.links);
  assert.deepEqual(links.map((l) => l.url), ['https://ok.example/']);
  assert.equal(links[0].objectId, 't');
  const html = buildViewerHtml(model, { imageUrl: noImg, fontUrl: () => '' });
  assert.doesNotMatch(html, /javascript:alert/);
  assert.doesNotMatch(buildLinksMd(model), /javascript:|tel:/);
});

test('links.md: пробелы и скобки в URL не ломают разметку', () => {
  const objects = [frame('f'), { id: 't', type: 'simple-text', parentId: 'f', documentId: 'd', position: { x: 1, y: 1 }, width: 100, zIndex: 2 }];
  const model = buildModel({ title: 't', objects, docs: { d: para([{ text: 'x', link: 'https://a.b/>](evil) c' }]) } });
  const md = buildLinksMd(model);
  assert.match(md, /\(<https:\/\/a\.b\/%3E\]\(evil\)%20c>\)/);
});

test('стрелка без relativePoint крепится к серединам обращённых сторон, а не к центрам', () => {
  const objects = [
    frame('f', { width: 2000 }),
    { id: 'a', type: 'shape', parentId: 'f', position: { x: 0, y: 100 }, width: 200, height: 100, zIndex: 2 },
    { id: 'b', type: 'shape', parentId: 'f', position: { x: 600, y: 100 }, width: 200, height: 100, zIndex: 3 },
    { id: 'ar', type: 'arrow', arrowType: 'straight', start: { objectId: 'a', point: { x: 0, y: 0 } }, end: { objectId: 'b', point: { x: 0, y: 0 } }, strokeWidth: 4, zIndex: 4 },
  ];
  const model = buildModel({ title: 't', objects, docs: {} });
  const { html } = renderObjects(model, model.objects, { ox: 0, oy: 0, imageUrl: noImg });
  assert.match(html, /d="M200 150 L600 150"/);
});

test('открытая стрелка: наконечник рисуется polyline, а не заливкой', () => {
  const objects = [frame('f'), { id: 'ar', type: 'arrow', arrowType: 'straight', arrowheadEnd: 'miro', start: { point: { x: 0, y: 0 } }, end: { point: { x: 300, y: 0 } }, strokeWidth: 4, zIndex: 2 }];
  const model = buildModel({ title: 't', objects, docs: {} });
  const { html } = renderObjects(model, model.objects, { ox: 0, oy: 0, imageUrl: noImg });
  assert.match(html, /<polyline /);
  assert.doesNotMatch(html, /<polygon /);
});

test('дубли фреймов в одном месте с одинаковым содержимым пропускаются', () => {
  const mk = (id) => [frame(id, { labelText: 'Same', parentId: 'root', position: { x: 100, y: 0 } }), { id: id + 't', type: 'simple-text', parentId: id, documentId: 'd', position: { x: 110, y: 10 }, width: 100, zIndex: 3 }];
  const objects = [frame('root', { width: 9000, height: 9000 }), ...mk('f1'), ...mk('f2'), frame('f3', { parentId: 'root', position: { x: 3000, y: 0 } })];
  const model = buildModel({ title: 't', objects, docs: { d: para([{ text: 'x' }]) } });
  assert.deepEqual(model.topFrames.map((f) => f.id), ['f1', 'f3']);
  assert.deepEqual(model.duplicateFrames.map((f) => f.id), ['f2']);
});

test('parseArgs: нет значения у опции, неизвестный флаг и лишний аргумент', () => {
  assert.throws(() => parseArgs(['--from-bin', 'a.bin', '-o']), UsageError);
  assert.throws(() => parseArgs(['--from-bin']), UsageError);
  assert.throws(() => parseArgs(['--wat']), UsageError);
  assert.throws(() => parseArgs(['https://x/share/b/1', 'extra']), UsageError);
  assert.equal(parseArgs(['u', '-o', 'dir']).out, 'dir');
});

test('prepareOutDir: чужую непустую папку не очищает', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'holst-'));
  try {
    await fs.writeFile(path.join(dir, 'mine.txt'), 'x');
    await assert.rejects(prepareOutDir(dir), /не создана holst-export/);
    assert.equal(await fs.readFile(path.join(dir, 'mine.txt'), 'utf8'), 'x');
    const own = path.join(dir, 'new');
    await prepareOutDir(own);
    await fs.writeFile(path.join(own, 'index.html'), 'old');
    await prepareOutDir(own);
    assert.deepEqual((await fs.readdir(own)).sort(), ['.holst-export']);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
});
