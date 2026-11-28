import { descendants } from './parse.js';

/** Калибровка текста (см. README): размер шрифта simple-text = BASE_FONT * textScale. */
export const BASE_FONT = 14;
export const TEXT_LINE_HEIGHT = 1.47;
export const SHAPE_LINE_HEIGHT = 1.3;

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function safeUrl(u) {
  const s = String(u || '').trim();
  return /^(https?:|mailto:|tel:)/i.test(s) ? s : null;
}

/** {color:int|null, opacity} | int -> css color | null */
export function css(c) {
  if (c == null) return null;
  let color = c;
  let op = 1;
  if (typeof c === 'object') {
    color = c.color;
    op = c.opacity ?? 1;
  }
  if (color == null) return null;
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
  return { x: o.position?.x ?? 0, y: o.position?.y ?? 0, w: o.width ?? 0, h: o.height ?? 0 };
}

function placement(o, ox, oy, z) {
  const { x, y, w, h } = box(o);
  let s = `left:${n(x - ox)}px;top:${n(y - oy)}px;width:${n(w)}px;`;
  if (h) s += `height:${n(h)}px;`;
  if (o.rotation) s += `transform:rotate(${o.rotation}rad);transform-origin:center;`;
  return s + `z-index:${z};`;
}

function objectBBox(o) {
  if (o.type === 'simple-text') {
    const sc = o.textScale || 1;
    return { x: o.position.x, y: o.position.y, w: (o.width || 0) * sc, h: o.height || sc * BASE_FONT * TEXT_LINE_HEIGHT };
  }
  return box(o);
}

function anchor(end, model) {
  const t = end?.objectId ? model.byId.get(end.objectId) : null;
  if (t) {
    const b = objectBBox(t);
    const rp = end.relativePoint || { x: 0.5, y: 0.5 };
    return { x: b.x + rp.x * b.w + (end.point?.x || 0), y: b.y + rp.y * b.h + (end.point?.y || 0), dir: dirOf(rp) };
  }
  return { x: end?.point?.x || 0, y: end?.point?.y || 0, dir: null };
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
  const a = anchor(o.start, model), b = anchor(o.end, model);
  const mids = (o.midwayControls || []).filter((p) => p && p.x != null);
  const sc = css(o.strokeColor) || '#333';
  const sw = o.strokeWidth || 3;
  const P = (p) => `${n(p.x - ox)} ${n(p.y - oy)}`;
  const pts = [a, ...mids, b];
  let d;
  let endDir;
  if (o.arrowType === 'straight') {
    d = 'M' + pts.map(P).join(' L');
    const prev = pts[pts.length - 2];
    endDir = norm(b.x - prev.x, b.y - prev.y);
  } else {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    const k = Math.max(40, dist * 0.35);
    const da = a.dir || norm(pts[1].x - a.x, pts[1].y - a.y);
    const db = b.dir || norm(pts[pts.length - 2].x - b.x, pts[pts.length - 2].y - b.y);
    d = `M${P(a)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i], p1 = pts[i + 1];
      const t0 = i === 0 ? { x: da.x * k, y: da.y * k } : { x: (p1.x - pts[i - 1].x) / 6, y: (p1.y - pts[i - 1].y) / 6 };
      const t1 = i === pts.length - 2 ? { x: db.x * k, y: db.y * k } : { x: -(pts[i + 2].x - p0.x) / 6, y: -(pts[i + 2].y - p0.y) / 6 };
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
  const L = Math.max(sw * 4, 16), W = L * 0.7;
  const bx = p.x - dir.x * L, by = p.y - dir.y * L;
  const nx = -dir.y, ny = dir.x;
  const pts = [[p.x, p.y], [bx + (nx * W) / 2, by + (ny * W) / 2], [bx - (nx * W) / 2, by - (ny * W) / 2]]
    .map(([x, y]) => `${n(x - ox)},${n(y - oy)}`).join(' ');
  return `<polygon points="${pts}" fill="${color}"/>`;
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
          labels += `<div class="flabel" data-id="${esc(o.id)}" style="left:${n(o.position.x - ox)}px;top:${n(o.position.y - oy)}px;max-width:${n(o.width)}px">${esc(o.labelText)}</div>`;
        }
        break;
      }
      case 'shape': {
        const fill = css(o.fillColor);
        const sc = css(o.strokeColor);
        const sw = o.strokeWidth ?? 0;
        const fs = o.fontSize || 24;
        const rad = o.shapeType === 'roundedRectangle' ? `border-radius:${n(Math.min(o.width, o.height) * 0.1)}px;` : '';
        const justify = o.verticalAlign === 'top' ? 'flex-start' : o.verticalAlign === 'bottom' ? 'flex-end' : 'center';
        const st = `${placement(o, ox, oy, z)}${fill ? `background:${fill};` : ''}${sc && sw ? `border:${sw}px solid ${sc};` : ''}${rad}font:${fs}px/${SHAPE_LINE_HEIGHT} ${fam(o.fontFamily)};color:${css(o.textColor) || '#1a1a1a'};text-align:${o.horizontalAlign || 'center'};justify-content:${justify};padding:${n(fs * 0.5)}px;`;
        html += `<div class="o shape" ${data} style="${st}"><div class="txt">${richHtml(model.docs[o.documentId])}</div></div>`;
        break;
      }
      case 'simple-text': {
        const sc = o.textScale || 1;
        const fs = BASE_FONT * sc;
        const w = (o.width || 0) * sc;
        const bg = css(o.textBackgroundColor);
        const { x, y } = o.position;
        const st = `left:${n(x - ox)}px;top:${n(y - oy)}px;${o.fixedWidth ? `width:${n(w)}px;` : 'white-space:nowrap;'}z-index:${z};font:${n(fs)}px/${TEXT_LINE_HEIGHT} ${fam(o.fontFamily)};color:${css(o.textColor) || '#1a1a1a'};text-align:${o.horizontalAlign || 'left'};${bg ? `background:${bg};` : ''}${o.rotation ? `transform:rotate(${o.rotation}rad);transform-origin:top left;` : ''}`;
        html += `<div class="o text txt" ${data} style="${st}">${richHtml(model.docs[o.documentId])}</div>`;
        break;
      }
      case 'image': {
        const src = imageUrl ? imageUrl(o.name) : '';
        const sc = css(o.strokeColor);
        const br = o.borderRadius ? `border-radius:${n(o.borderRadius)}px;` : '';
        const border = sc && o.strokeWidth && (o.strokeColor?.opacity ?? 1) > 0 ? `border:${o.strokeWidth}px solid ${sc};` : '';
        html += `<img class="o image" ${data} alt="" loading="lazy" decoding="async" src="${esc(src)}" style="${placement(o, ox, oy, z)}${br}${border}">`;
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
