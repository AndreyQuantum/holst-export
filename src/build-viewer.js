import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderObjects, fontFaceCss, SCENE_CSS, esc } from './render-html.js';
import { collectLinks } from './parse.js';

const dir = path.dirname(fileURLToPath(import.meta.url));
const read = (f) => fs.readFileSync(path.join(dir, 'viewer', f), 'utf8');

export function boardBounds(model) {
  const frames = model.rootFrames.length ? model.rootFrames : model.objects.filter((o) => o.type !== 'arrow');
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const o of frames) {
    const { x, y } = o.position;
    const w = o.width || 0, h = o.height || 0;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x + w); y1 = Math.max(y1, y + h);
  }
  // все объекты тоже могут выходить за рамки корневого фрейма
  for (const o of model.objects) {
    if (o.type === 'arrow' || !o.position) continue;
    x0 = Math.min(x0, o.position.x); y0 = Math.min(y0, o.position.y);
    x1 = Math.max(x1, o.position.x + (o.width || 0) * (o.textScale || 1)); y1 = Math.max(y1, o.position.y + (o.height || 0));
  }
  if (!isFinite(x0)) { x0 = y0 = 0; x1 = y1 = 1000; }
  const margin = Math.max(x1 - x0, y1 - y0) * 0.02;
  return { x: x0 - margin, y: y0 - margin * 2, w: x1 - x0 + margin * 2, h: y1 - y0 + margin * 3 };
}

const LS = new RegExp('[' + String.fromCharCode(0x2028, 0x2029) + ']', 'g');
const json = (v) => JSON.stringify(v).replace(/</g, String.fromCharCode(92) + 'u003c').replace(LS, ' ');

export function buildViewerHtml(model, { imageUrl, fontUrl }) {
  const b = boardBounds(model);
  const { html, labels } = renderObjects(model, model.objects, { ox: b.x, oy: b.y, imageUrl });
  const frames = model.topFrames.map((f) => ({
    id: f.id, title: f.labelText || 'Без названия',
    x: f.position.x - b.x, y: f.position.y - b.y, w: f.width, h: f.height,
  }));
  const links = collectLinks(model).map(({ frame, links: l }) => ({ id: frame.id, title: frame.labelText || 'Без названия', links: l }));
  const data = { title: model.title, bounds: { x: 0, y: 0, w: b.w, h: b.h }, frames, links };
  return `<!doctype html>
<html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(model.title || 'Доска')}</title>
<style>
${fontFaceCss(fontUrl)}
${read('viewer.css')}
${SCENE_CSS}
</style></head>
<body>
<div id="app">
 <aside id="side">
  <h1>${esc(model.title || 'Доска')}</h1>
  <input id="q" type="search" placeholder="Поиск по тексту доски" autocomplete="off">
  <div id="tabs"><button data-tab="frames" class="on">Фреймы</button><button data-tab="search">Поиск</button><button data-tab="links">Ссылки</button></div>
  <div class="pane on" id="pane-frames"></div>
  <div class="pane" id="pane-search"></div>
  <div class="pane" id="pane-links"></div>
 </aside>
 <main id="main" style="visibility:hidden">
  <button id="toggle">Меню</button>
  <div id="world" style="width:${Math.ceil(b.w)}px;height:${Math.ceil(b.h)}px">${html}<div id="labels">${labels}</div></div>
  <div id="ctl"><button id="zout" title="Отдалить">−</button><span id="zoomval">100%</span><button id="zin" title="Приблизить">+</button><button id="zfit" title="Показать всю доску">⤢</button></div>
 </main>
</div>
<script type="application/json" id="board-data">${json(data)}</script>
<script>
${read('fit.js')}
${read('viewer.js')}
</script>
</body></html>`;
}
