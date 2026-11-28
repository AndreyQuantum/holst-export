import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBoard, collectLinks, plainText } from '../src/parse.js';
import { makeBoard } from './helpers.js';

const model = () => parseBoard(makeBoard(), 'Тест');

test('parse: объекты, фреймы верхнего уровня', () => {
  const m = model();
  assert.equal(m.objects.length, 8);
  assert.deepEqual(m.topFrames.map((f) => f.labelText), ['Первый фрейм', 'Второй']);
});

test('parse: rich text с вложенными узлами link', () => {
  const m = model();
  const blocks = m.docs.d1;
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].type, 'paragraph');
  assert.equal(plainText(blocks), 'Привет, ссылка в тексте');
  const link = blocks[0].runs.find((r) => r.link);
  assert.equal(link.text, 'ссылка');
  assert.equal(link.link, 'https://example.com/a?x=1&y=2');
  assert.equal(link.color, 0x1a56db);
});

test('parse: форматирование bold', () => {
  const m = model();
  assert.equal(m.docs.d2[0].runs[0].bold, true);
});

test('parse: автоссылка для простого URL без хвостовой точки', () => {
  const m = model();
  const runs = m.docs.d3[0].runs;
  const l = runs.find((r) => r.link);
  assert.equal(l.link, 'https://plain.example.org/docs/page');
  assert.equal(plainText(m.docs.d3), 'Открыть https://plain.example.org/docs/page. Конец');
});

test('collectLinks: ссылки сгруппированы по фреймам', () => {
  const g = collectLinks(model());
  assert.equal(g[0].links.length, 1);
  assert.equal(g[0].links[0].text, 'ссылка');
  assert.equal(g[1].links[0].url, 'https://plain.example.org/docs/page');
});
