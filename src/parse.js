import * as Y from 'yjs';
import { safeUrl } from './util.js';

const BLOCK_TYPES = new Set(['paragraph', 'ul-list-item', 'ol-list-item']);

/**
 * Разбирает дерево Y.XmlText в плоский список блоков.
 * Блок: { type, depth, runs: [{ text, color, bold, italic, underline, strike, backgroundColor, link }] }
 */
export function parseRichText(root) {
  const blocks = [];
  const walk = (node, ctx, depth) => {
    const attrs = typeof node.getAttributes === 'function' ? node.getAttributes() : {};
    const type = attrs.type;
    if (BLOCK_TYPES.has(type)) {
      const block = { type, depth, runs: [] };
      blocks.push(block);
      ctx = { ...ctx, block };
    } else if (type === 'link') {
      ctx = { ...ctx, link: attrs.link };
    }
    for (const op of node.toDelta()) {
      if (typeof op.insert === 'string') {
        if (!ctx.block) {
          ctx.block = { type: 'paragraph', depth, runs: [] };
          blocks.push(ctx.block);
        }
        const a = op.attributes || {};
        const parts = op.insert.split('\n');
        parts.forEach((part, i) => {
          if (i > 0) ctx.block.runs.push({ br: true });
          if (part === '') return;
          const run = { text: part };
          if (a.color != null) run.color = a.color;
          if (a.bold) run.bold = true;
          if (a.italic) run.italic = true;
          if (a.underline) run.underline = true;
          if (a.strikethrough || a.strike) run.strike = true;
          if (a.backgroundColor != null) run.backgroundColor = a.backgroundColor;
          if (ctx.link) run.link = ctx.link;
          ctx.block.runs.push(run);
        });
      } else if (op.insert instanceof Y.AbstractType) {
        walk(op.insert, ctx, BLOCK_TYPES.has(type) ? depth + 1 : depth);
      }
    }
  };
  walk(root, {}, 0);
  return blocks;
}

export function parseBoard(bytes, title = '') {
  const doc = new Y.Doc();
  Y.applyUpdateV2(doc, bytes);
  const objects = [];
  for (const [, v] of doc.getMap('objects')) objects.push(typeof v.toJSON === 'function' ? v.toJSON() : v);
  const docs = {};
  for (const [id, t] of doc.getMap('documents')) {
    try { docs[id] = parseRichText(t); } catch { docs[id] = []; }
  }
  return buildModel({ title, objects, docs });
}

export function plainText(blocks) {
  return (blocks || []).map((b) => b.runs.map((r) => (r.br ? '\n' : r.text)).join('')).join('\n');
}

const URL_RE = /https?:\/\/[^\s<>"']+/g;

/** Автоссылки: простой URL в тексте без явной ссылки становится ссылкой. */
export function autolink(blocks) {
  for (const b of blocks) {
    const out = [];
    for (const r of b.runs) {
      if (r.br || r.link || !r.text.includes('http')) { out.push(r); continue; }
      let last = 0;
      for (const m of r.text.matchAll(URL_RE)) {
        let url = m[0].replace(/[.,;:!?)»]+$/, '');
        if (m.index > last) out.push({ ...r, text: r.text.slice(last, m.index) });
        out.push({ ...r, text: url, link: url });
        last = m.index + url.length;
      }
      if (last < r.text.length) out.push({ ...r, text: r.text.slice(last) });
    }
    b.runs = out;
  }
  return blocks;
}

/** Небезопасные ссылки (javascript: и т.п.) превращаются в обычный текст. */
function sanitizeLinks(blocks) {
  for (const b of blocks) {
    for (const r of b.runs) {
      if (r.link && !safeUrl(r.link)) delete r.link;
      else if (r.link) r.link = safeUrl(r.link);
    }
  }
  return blocks;
}

export function buildModel({ title, objects, docs }) {
  for (const k of Object.keys(docs)) autolink(sanitizeLinks(docs[k]));
  const byId = new Map();
  for (const o of objects) byId.set(o.id, o);
  const children = new Map();
  for (const o of objects) {
    const p = o.parentId && byId.has(o.parentId) ? o.parentId : null;
    if (!children.has(p)) children.set(p, []);
    children.get(p).push(o);
  }
  for (const list of children.values()) list.sort((a, b) => (a.zIndex || 0) - (b.zIndex || 0));
  const frames = objects.filter((o) => o.type === 'frame');
  const roots = frames.filter((f) => !f.parentId || !byId.has(f.parentId));
  // Верхнеуровневые фреймы: дети корневого фрейма (если корень один и содержит остальные), иначе сами корни.
  let top;
  if (roots.length === 1 && (children.get(roots[0].id) || []).some((c) => c.type === 'frame')) {
    top = (children.get(roots[0].id) || []).filter((c) => c.type === 'frame');
  } else {
    top = roots;
  }
  top = [...top].sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y);
  const topFrameIds = new Set(top.map((f) => f.id));
  const model = { title, objects, byId, children, docs, topFrames: top, topFrameIds, rootFrames: roots, duplicateFrames: [] };
  // Точные дубли (стопка одинаковых фреймов в одном месте) показываются в Holst как один фрейм.
  const seen = new Map();
  model.topFrames = top.filter((f) => {
    const sig = [f.labelText, Math.round(f.position.x), Math.round(f.position.y), Math.round(f.width), Math.round(f.height), frameSignature(model, f)].join('|');
    if (seen.has(sig)) { model.duplicateFrames.push(f); return false; }
    seen.set(sig, f.id);
    return true;
  });
  return model;
}

function frameSignature(model, frame) {
  return descendants(model, frame.id)
    .map((o) => `${o.type}:${plainText(model.docs[o.documentId])}`)
    .sort()
    .join('\n');
}

/** Все потомки объекта (рекурсивно). */
export function descendants(model, id) {
  const out = [];
  const stack = [...(model.children.get(id) || [])];
  while (stack.length) {
    const o = stack.pop();
    out.push(o);
    for (const c of model.children.get(o.id) || []) stack.push(c);
  }
  return out;
}

/** Ссылки по фреймам: [{frame, links:[{text,url}]}] */
export function collectLinks(model) {
  const result = [];
  for (const f of model.topFrames) {
    const objs = descendants(model, f.id);
    objs.sort((a, b) => a.position.y - b.position.y || a.position.x - b.position.x);
    const links = [];
    for (const o of objs) {
      const blocks = model.docs[o.documentId];
      if (!blocks) continue;
      for (const b of blocks) {
        let cur = null;
        for (const r of b.runs) {
          if (r.link && safeUrl(r.link)) {
            if (cur && cur.url === r.link) cur.text += r.text;
            else { cur = { text: r.text, url: r.link, objectId: o.id }; links.push(cur); }
          } else cur = null;
        }
      }
    }
    result.push({ frame: f, links });
  }
  return result;
}
