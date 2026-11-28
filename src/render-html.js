import { descendants } from './parse.js';
import { safeUrl } from './util.js';

/** Калибровка текста (см. README): размер шрифта simple-text = BASE_FONT * textScale. */
export const BASE_FONT = 14;
export const TEXT_LINE_HEIGHT = 1.47;
export const SHAPE_LINE_HEIGHT = 1.5;

/** Число из данных доски: нечисловое и бесконечное заменяется на def. */
export const num = (v, def = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : def);
const ALIGN = new Set(['left', 'center', 'right']);
const alignOf = (v, def) => (ALIGN.has(v) ? v : def);

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export { safeUrl };

/** {color:int|null, opacity} | int -> css color | null */
export function css(c) {
  if (c == null) return null;
  let color = c;
  let op = 1;
  if (typeof c === 'object') {
    color = c.color;
    op = c.opacity ?? 1;
  }
  if (typeof color !== 'number' || !Number.isFinite(color)) return null;
  if (typeof op !== 'number' || !Number.isFinite(op)) op = 1;
  const r = (color >> 16) & 255, g = (color >> 8) & 255, b = color & 255;
  return op >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${+op.toFixed(3)})`;
}

const FONT_FAMILIES = { NotoSans: "'Noto Sans'", OpenSans: "'Open Sans'", Inter: "'Inter'" };
const fam = (f) => `${FONT_FAMILIES[f] || "'Noto Sans'"}, 'Noto Sans', Arial, sans-serif`;
const n = (v) => +Number(v).toFixed(2);

/** Блоки rich text -> HTML. */
export function richHtml(blocks) {
  if (!blocks || !blocks.length) return '';
  let out = '';
  let list = null;
  const close = () => { if (list) { out += `</${list}>`; list = null; } };
  for (const b of blocks) {
    const inner = runsHtml(b.runs);
    if (b.type === 'ul-list-item' || b.type === 'ol-list-item') {
      const tag = b.type === 'ul-list-item' ? 'ul' : 'ol';
      if (list !== tag) { close(); out += `<${tag}>`; list = tag; }
      out += `<li${b.depth > 1 ? ` style="margin-left:${(b.depth - 1) * 1.2}em"` : ''}>${inner || '<br>'}</li>`;
    } else {
      close();
      out += `<p>${inner || '<br>'}</p>`;
    }
  }
  close();
  return out;
}

function runsHtml(runs) {
  let html = '';
  for (const r of runs) {
    if (r.br) { html += '<br>'; continue; }
    const st = [];
    const c = css(r.color);
    if (c) st.push(`color:${c}`);
    if (r.bold) st.push('font-weight:700');
    if (r.italic) st.push('font-style:italic');
    const deco = [];
    if (r.underline) deco.push('underline');
    if (r.strike) deco.push('line-through');
    if (deco.length) st.push(`text-decoration:${deco.join(' ')}`);
    const bg = css(r.backgroundColor);
    if (bg) st.push(`background:${bg}`);
    const style = st.length ? ` style="${st.join(';')}"` : '';
    const url = r.link ? safeUrl(r.link) : null;
    if (url) html += `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer"${style}>${esc(r.text)}</a>`;
    else html += `<span${style}>${esc(r.text)}</span>`;
  }
  return html;
}

function box(o) {
  return { x: num(o.position?.x), y: num(o.position?.y), w: num(o.width), h: num(o.height) };
}

function placement(o, ox, oy, z) {
  const { x, y, w, h } = box(o);
  let s = `left:${n(x - ox)}px;top:${n(y - oy)}px;width:${n(w)}px;`;
  if (h) s += `height:${n(h)}px;`;
  if (num(o.rotation)) s += `transform:rotate(${num(o.rotation)}rad);transform-origin:center;`;
  return s + `z-index:${z};`;
}

function objectBBox(o) {
  if (o.type === 'simple-text') {
    const sc = o.textScale || 1;
    return { x: o.position.x, y: o.position.y, w: (o.width || 0) * sc, h: o.height || sc * BASE_FONT * TEXT_LINE_HEIGHT };
  }
  return box(o);
}

function endBox(end, model) {
  const t = end?.objectId ? model.byId.get(end.objectId) : null;
  return t ? objectBBox(t) : null;
}
function anchor(end, other, model) {
  const b = endBox(end, model);
  if (b) {
    let rp = end.relativePoint;
    if (!rp || rp.x == null || rp.y == null) {
      // Без relativePoint Holst крепит линию к середине стороны, обращённой к другому концу.
      const ob = endBox(other, model);
      const ox = ob ? ob.x + ob.w / 2 : num(other?.point?.x);
      const oy = ob ? ob.y + ob.h / 2 : num(other?.point?.y);
      const dx = ox - (b.x + b.w / 2), dy = oy - (b.y + b.h / 2);
      rp = Math.abs(dx) >= Math.abs(dy) ? { x: dx >= 0 ? 1 : 0, y: 0.5 } : { x: 0.5, y: dy >= 0 ? 1 : 0 };
      return { x: b.x + rp.x * b.w, y: b.y + rp.y * b.h, dir: dirOf(rp) };
    }
    return { x: b.x + num(rp.x) * b.w + num(end.point?.x), y: b.y + num(rp.y) * b.h + num(end.point?.y), dir: dirOf(rp) };
  }
  return { x: num(end?.point?.x), y: num(end?.point?.y), dir: null };
}
function dirOf(rp) {
  if (rp.x >= 0.99) return { x: 1, y: 0 };
  if (rp.x <= 0.01) return { x: -1, y: 0 };
  if (rp.y <= 0.01) return { x: 0, y: -1 };
  if (rp.y >= 0.99) return { x: 0, y: 1 };
  return null;
}
const norm = (x, y) => { const l = Math.hypot(x, y) || 1; return { x: x / l, y: y / l }; };

function arrowSvg(o, model, ox, oy, z, dataAttrs) {
  const a = anchor(o.start, o.end, model), b = anchor(o.end, o.start, model);
  const mids = (o.midwayControls || []).filter((p) => p && Number.isFinite(p.x) && Number.isFinite(p.y));
  const sc = css(o.strokeColor) || '#333';
  const sw = num(o.strokeWidth, 3) || 3;
  const P = (p) => `${n(p.x - ox)} ${n(p.y - oy)}`;
  const pts = [a, ...mids, b];
  let d;
  let endDir;
  if (o.arrowType === 'straight') {
    d = 'M' + pts.map(P).join(' L');
    const prev = pts[pts.length - 2];
    endDir = norm(b.x - prev.x, b.y - prev.y);
  } else {
    const seg = (p, q) => Math.hypot(q.x - p.x, q.y - p.y);
    const kA = Math.max(10, seg(pts[0], pts[1]) * 0.4);
    const kB = Math.max(10, seg(pts[pts.length - 2], pts[pts.length - 1]) * 0.4);
    const da = a.dir || norm(pts[1].x - a.x, pts[1].y - a.y);
    const db = b.dir || norm(pts[pts.length - 2].x - b.x, pts[pts.length - 2].y - b.y);
    d = `M${P(a)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      const t0 = i === 0 ? { x: da.x * kA, y: da.y * kA } : { x: (p1.x - pts[i - 1].x) / 6, y: (p1.y - pts[i - 1].y) / 6 };
      const t1 = i === pts.length - 2 ? { x: db.x * kB, y: db.y * kB } : { x: -(pts[i + 2].x - p0.x) / 6, y: -(pts[i + 2].y - p0.y) / 6 };
      d += ` C${P({ x: p0.x + t0.x, y: p0.y + t0.y })} ${P({ x: p1.x + t1.x, y: p1.y + t1.y })} ${P(p1)}`;
    }
    endDir = norm(-db.x, -db.y);
  }
  let head = '';
  if (o.arrowheadEnd && o.arrowheadEnd !== 'none') head += arrowHead(b, endDir, sw, sc, ox, oy);
  if (o.arrowheadStart && o.arrowheadStart !== 'none') head += arrowHead(a, norm(-endDir.x, -endDir.y), sw, sc, ox, oy);
  const dash = o.strokeStyle === 'dashed' ? ` stroke-dasharray="${sw * 3} ${sw * 2}"` : '';
  return `<svg class="arrow" ${dataAttrs} style="z-index:${z}" width="1" height="1" overflow="visible"><path d="${d}" fill="none" stroke="${sc}" stroke-width="${sw}" stroke-linecap="round"${dash}/>${head}</svg>`;
}
function arrowHead(p, dir, sw, color, ox, oy) {
  const L = Math.max(sw * 6, 24), W = L * 0.6;
  const bx = p.x - dir.x * L, by = p.y - dir.y * L;
  const nx = -dir.y, ny = dir.x;
  const pts = [[bx + nx * W, by + ny * W], [p.x, p.y], [bx - nx * W, by - ny * W]]
    .map(([x, y]) => `${n(x - ox)},${n(y - oy)}`).join(' ');
  return `<polyline points="${pts}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
}

/**
 * Рендер объектов в плоский список абсолютно позиционированных элементов.
 * ox/oy — начало координат в единицах доски. Возвращает { html, labels }.
 */
export function renderObjects(model, objects, { ox, oy, imageUrl }) {
  const sorted = [...objects].sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
  let html = '';
  let labels = '';
  let z = 0;
  const frameOf = (o) => {
    let cur = o;
    while (cur) {
      if (cur.type === 'frame' && model.topFrameIds.has(cur.id)) return cur.id;
      cur = model.byId.get(cur.parentId);
    }
    return '';
  };
  for (const o of sorted) {
    z++;
    const data = `data-id="${esc(o.id)}" data-frame="${esc(frameOf(o))}"`;
    switch (o.type) {
      case 'frame': {
        const bg = css(o.fillColor);
        html += `<div class="o frame" ${data} style="${placement(o, ox, oy, z)}${bg ? `background:${bg};` : ''}"></div>`;
        if (o.labelText) {
          labels += `<div class="flabel" data-id="${esc(o.id)}" style="left:${n(num(o.position?.x) - ox)}px;top:${n(num(o.position?.y) - oy)}px;max-width:${n(num(o.width))}px">${esc(o.labelText)}</div>`;
        }
        break;
      }
      case 'shape': {
        const fill = css(o.fillColor);
        const sc = css(o.strokeColor);
        const sw = num(o.strokeWidth);
        const fs = num(o.fontSize, 24) || 24;
        const rad = o.shapeType === 'roundedRectangle' ? `border-radius:${n(Math.min(num(o.width), num(o.height)) * 0.1)}px;` : '';
        const justify = o.verticalAlign === 'top' ? 'flex-start' : o.verticalAlign === 'bottom' ? 'flex-end' : 'center';
        const st = `${placement(o, ox, oy, z)}${fill ? `background:${fill};` : ''}${sc && sw ? `border:${sw}px solid ${sc};` : ''}${rad}font:${fs}px/${SHAPE_LINE_HEIGHT} ${fam(o.fontFamily)};color:${css(o.textColor) || '#1a1a1a'};text-align:${alignOf(o.horizontalAlign, 'center')};justify-content:${justify};padding:${n(Math.min(20, fs * 0.12))}px;`;
        html += `<div class="o shape" ${data} style="${st}"><div class="txt">${richHtml(model.docs[o.documentId])}</div></div>`;
        break;
      }
      case 'simple-text': {
        const sc = num(o.textScale, 1) || 1;
        const fs = BASE_FONT * sc;
        const w = num(o.width) * sc;
        const bg = css(o.textBackgroundColor);
        const x = num(o.position?.x), y = num(o.position?.y);
        const st = `left:${n(x - ox)}px;top:${n(y - oy)}px;${o.fixedWidth ? `width:${n(w)}px;` : 'white-space:nowrap;'}z-index:${z};font:${n(fs)}px/${TEXT_LINE_HEIGHT} ${fam(o.fontFamily)};color:${css(o.textColor) || '#1a1a1a'};text-align:${alignOf(o.horizontalAlign, 'left')};${bg ? `background:${bg};` : ''}${num(o.rotation) ? `transform:rotate(${num(o.rotation)}rad);transform-origin:top left;` : ''}`;
        html += `<div class="o text txt" ${data} style="${st}">${richHtml(model.docs[o.documentId])}</div>`;
        break;
      }
      case 'image': {
        const src = imageUrl ? imageUrl(o.name) : '';
        const sc = css(o.strokeColor);
        const br = num(o.borderRadius) ? `border-radius:${n(num(o.borderRadius))}px;` : '';
        const border = sc && num(o.strokeWidth) && (o.strokeColor?.opacity ?? 1) > 0 ? `border:${num(o.strokeWidth)}px solid ${sc};` : '';
        if (src) html += `<img class="o image" ${data} alt="" loading="lazy" decoding="async" src="${esc(src)}" style="${placement(o, ox, oy, z)}${br}${border}">`;
        break;
      }
      case 'arrow':
        html += arrowSvg(o, model, ox, oy, z, data);
        break;
      default:
        break;
    }
  }
  return { html, labels };
}

export function collectImageNames(model) {
  return [...new Set(model.objects.filter((o) => o.type === 'image' && o.name).map((o) => o.name))];
}

/** Объекты поддерева фрейма (включая сам фрейм) + стрелки, у которых конец внутри. */
export function frameSubset(model, frame) {
  const objs = [frame, ...descendants(model, frame.id)];
  const ids = new Set(objs.map((o) => o.id));
  for (const o of model.objects) {
    if (o.type === 'arrow' && !ids.has(o.id) && ((o.start?.objectId && ids.has(o.start.objectId)) || (o.end?.objectId && ids.has(o.end.objectId)))) objs.push(o);
  }
  return objs;
}

export function fontFaceCss(urlFor) {
  const faces = [
    ['Noto Sans', 'NotoSans-Regular.ttf'],
    ['Open Sans', 'OpenSans-Regular.ttf'],
  ];
  return faces
    .map(([f, file]) => `@font-face{font-family:'${f}';src:url("${urlFor(file)}") format('truetype');font-weight:400;font-style:normal}`)
    .join('\n');
}

export const SCENE_CSS = `
.world{position:absolute;left:0;top:0;transform-origin:0 0}
.o{position:absolute;box-sizing:border-box}
.frame{border:3px solid #d3d6dc}
.shape{display:flex;flex-direction:column;overflow:hidden}
.shape .txt{width:100%;overflow-wrap:anywhere}
.txt p{margin:0;min-height:1em}
.txt ul,.txt ol{margin:0;padding-left:1.3em}
.txt a{color:#1a56db;text-decoration:underline;text-underline-offset:.12em}
.text{overflow-wrap:break-word}
.image{object-fit:fill;user-select:none;-webkit-user-drag:none}
.arrow{position:absolute;left:0;top:0;pointer-events:none}
.flabel{position:absolute;transform:translateY(-100%);font:600 var(--lbl,120px)/1.2 'Noto Sans',Arial,sans-serif;color:#3a3f4b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding:0 0 .15em .1em}
`;
