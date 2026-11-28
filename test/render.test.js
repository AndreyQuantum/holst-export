import test from 'node:test';
import assert from 'node:assert/strict';
import { parseBoard } from '../src/parse.js';
import { renderObjects, richHtml, frameSubset, safeUrl } from '../src/render-html.js';
import { buildViewerHtml } from '../src/build-viewer.js';
import { buildLinksMd } from '../src/links-md.js';
import { splitRanges, planFrame } from '../src/pdf.js';
import { makeBoard } from './helpers.js';

const model = () => parseBoard(makeBoard(), 'Тест');

test('render: ссылка превращается в <a href target=_blank rel=noopener>', () => {
  const m = model();
  const html = richHtml(m.docs.d1);
  assert.match(html, /<a href="https:\/\/example\.com\/a\?x=1&amp;y=2" target="_blank" rel="noopener noreferrer"/);
  assert.match(html, />ссылка<\/a>/);
});

test('render: автоссылка из простого URL', () => {
  const html = richHtml(model().docs.d3);
  assert.match(html, /<a href="https:\/\/plain\.example\.org\/docs\/page"/);
});

test('render: javascript-ссылки не выводятся как <a>', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  const html = richHtml([{ type: 'paragraph', depth: 0, runs: [{ text: 'x', link: 'javascript:alert(1)' }] }]);
  assert.doesNotMatch(html, /<a /);
});

test('render: HTML экранируется', () => {
  const html = richHtml([{ type: 'paragraph', depth: 0, runs: [{ text: '<script>x</script>' }] }]);
  assert.doesNotMatch(html, /<script>/);
});

test('render: подмножество одного фрейма', () => {
  const m = model();
  const f1 = m.topFrames[0];
  const subset = frameSubset(m, f1);
  const { html } = renderObjects(m, subset, { ox: f1.position.x, oy: f1.position.y, imageUrl: () => '' });
  assert.match(html, /example\.com/);
  assert.doesNotMatch(html, /plain\.example\.org/);
  assert.match(html, /class="arrow"/); // стрелка с концом внутри фрейма
});

test('viewer: содержит ссылки, список фреймов и данные', () => {
  const html = buildViewerHtml(model(), { imageUrl: () => 'assets/x.webp', fontUrl: (f) => 'assets/fonts/' + f });
  assert.match(html, /<a href="https:\/\/example\.com\/a\?x=1&amp;y=2"/);
  assert.match(html, /id="board-data"/);
  assert.match(html, /Первый фрейм/);
  assert.match(html, /assets\/x\.webp/);
});

test('links.md: группировка по фреймам', () => {
  const md = buildLinksMd(model());
  assert.match(md, /## Первый фрейм\n\n- \[ссылка\]\(<https:\/\/example\.com\/a\?x=1&y=2>\)/);
  assert.match(md, /## Второй/);
});

test('pdf: высокий фрейм делится по зазору между объектами', () => {
  const ranges = splitRanges(30000, 12000, [[0, 5000], [5100, 7000], [8000, 9500], [9600, 11000], [11500, 20000], [20300, 29000]]);
  assert.ok(ranges.length >= 3);
  for (const [a, b] of ranges) assert.ok(b - a <= 12000 + 1e-6);
  assert.equal(ranges[0][0], 0);
  assert.equal(ranges.at(-1)[1], 30000);
  assert.ok(ranges[0][1] >= 11000 && ranges[0][1] <= 11500, String(ranges[0][1]));
});

test('pdf: небольшой фрейм - одна страница в масштабе 1', () => {
  const m = model();
  const f = m.topFrames[0];
  const plan = planFrame(m, f, frameSubset(m, f));
  assert.equal(plan.scale, 1);
  assert.equal(plan.ranges.length, 1);
});

test('viewer: слой доски без постоянного will-change (иначе Chrome замораживает масштаб растра и теряет тайлы при отдалении)', () => {
  const html = buildViewerHtml(model(), { imageUrl: () => 'assets/x.webp', fontUrl: (f) => 'assets/fonts/' + f });
  const rule = /#world\{[^}]*\}/.exec(html);
  assert.ok(rule, 'нет CSS-правила для #world');
  assert.doesNotMatch(rule[0], /will-change/);
});

test('viewer: в темной теме фон выделенных элементов (--bg) контрастирует с текстом (--ink)', () => {
  const html = buildViewerHtml(model(), { imageUrl: () => 'assets/x.webp', fontUrl: (f) => 'assets/fonts/' + f });
  const vars = (block) => Object.fromEntries([...block.matchAll(/--([\w-]+):\s*(#[0-9a-f]{3}(?:[0-9a-f]{3})?)\b/gi)].map((m) => [m[1], m[2]]));
  const light = vars(/:root\{[^}]*\}/.exec(html)[0]);
  const dark = { ...light, ...vars(/prefers-color-scheme:\s*dark\)\s*\{\s*:root\{[^}]*\}/.exec(html)[0]) };
  const full = (h) => (h.length === 4 ? "#" + [...h.slice(1)].map((c) => c + c).join("") : h);
  const lum = (hex) => {
    hex = full(hex);
    const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  };
  const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
  for (const [name, t] of [['светлая', light], ['темная', dark]]) {
    assert.ok(contrast(t.bg, t.ink) >= 4.5, `${name} тема: контраст --ink на --bg ${contrast(t.bg, t.ink).toFixed(2)} < 4.5`);
    assert.ok(contrast(t.panel, t.ink) >= 4.5, `${name} тема: контраст --ink на --panel ${contrast(t.panel, t.ink).toFixed(2)} < 4.5`);
  }
});
