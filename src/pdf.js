import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launchBrowser } from './browser.js';
import { renderObjects, frameSubset, fontFaceCss, SCENE_CSS, esc } from './render-html.js';
import { slugify } from './util.js';

const FIT_JS = fsSync.readFileSync(new URL('./viewer/fit.js', import.meta.url), 'utf8');

/** Максимальная сторона страницы в CSS-пикселях (Chromium: 200 дюймов = 19200 px; берём с запасом). */
export const MAX_SIDE = 18000;
const BAND = 220; // шапка с названием фрейма над каждой страницей

/** Оценка высоты объекта: у simple-text высоты нет, считаем строки по абзацам, переносам и ширине (~0.55 em на символ), минимум 2 строки. Лишний запас безвреден: страница обрезает всё лишнее. */
export function estHeight(model, o) {
  if (o.height) return o.height;
  if (o.type !== 'simple-text') return 0;
  const sc = o.textScale || 1;
  const blocks = model.docs?.[o.documentId] || [];
  const fs = sc * 14;
  const w = (o.width || 0) * sc;
  let lines = 0;
  for (const b of blocks) {
    const hard = 1 + b.runs.filter((r) => r.br).length;
    const chars = b.runs.reduce((a, r) => a + (r.text ? r.text.length : 0), 0);
    const wrapped = o.fixedWidth && w ? Math.ceil((chars * 0.55 * fs) / w) : 1;
    lines += Math.max(hard, wrapped);
  }
  return fs * 1.47 * Math.max(2, lines);
}

function leafIntervals(model, objs, frame, limit) {
  const out = [];
  for (const o of objs) {
    if (o === frame || o.type === 'frame' || o.type === 'arrow') continue;
    const y0 = o.position.y - frame.position.y;
    const h = estHeight(model, o);
    if (h > limit) continue; // фоновые панели не мешают выбору разреза
    out.push([y0, y0 + h]);
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/**
 * Делит фрейм высоты h на куски не выше maxH. Режет по зазорам между объектами, если они есть
 * в последних 40% допустимого окна. Возвращает [[y0, y1], ...] в координатах фрейма.
 */
export function splitRanges(h, maxH, intervals) {
  if (h <= maxH) return [[0, h]];
  const ranges = [];
  let y = 0;
  while (h - y > maxH) {
    const lo = y + maxH * 0.6, hi = y + maxH;
    // свободные зазоры в [lo, hi]
    let cut = hi;
    let cursor = lo;
    const gaps = [];
    for (const [a, b] of intervals) {
      if (b < lo) continue;
      if (a > hi) break;
      if (a > cursor) gaps.push([cursor, a]);
      cursor = Math.max(cursor, b);
    }
    if (cursor < hi) gaps.push([cursor, hi]);
    if (gaps.length) {
      const g = gaps[gaps.length - 1];
      cut = (g[0] + g[1]) / 2;
    }
    ranges.push([y, cut]);
    y = cut;
  }
  ranges.push([y, h]);
  return ranges;
}

/** Планирует страницы фрейма: масштаб и список срезов. */
export function planFrame(model, frame, subset) {
  const w = frame.width, h = frame.height;
  const s = Math.min(1, (MAX_SIDE - 0) / w);
  const maxH = (MAX_SIDE - BAND) / s;
  const ranges = splitRanges(h, maxH, leafIntervals(model, subset, frame, maxH * 0.5));
  return { scale: s, ranges };
}

function intersects(model, o, y0, y1, frame) {
  if (o.type === 'arrow') return true;
  const top = o.position.y - frame.position.y;
  const hh = estHeight(model, o);
  return top < y1 && top + hh > y0;
}

export function buildPagesHtml(model, frames, { imageUrl, fontUrl }) {
  const pageCss = [];
  let body = '';
  let pn = 0;
  const pages = [];
  for (const frame of frames) {
    const subset = frameSubset(model, frame);
    const plan = planFrame(model, frame, subset);
    plan.ranges.forEach(([y0, y1], i) => {
      pn++;
      const s = plan.scale;
      const pw = Math.ceil(frame.width * s), ph = Math.ceil((y1 - y0) * s + BAND);
      pageCss.push(`@page p${pn}{size:${pw}px ${ph}px;margin:0}`);
      const objs = subset.filter((o) => intersects(model, o, y0, y1, frame));
      const { html, labels } = renderObjects(model, objs, { ox: frame.position.x, oy: frame.position.y + y0, imageUrl });
      const lab = labels.replace(new RegExp(`<div class="flabel" data-id="${frame.id}"[^>]*>.*?</div>`), '');
      const title = (frame.labelText || 'Без названия') + (plan.ranges.length > 1 ? ` (${i + 1}/${plan.ranges.length})` : '');
      body += `<section class="pg" style="page:p${pn};width:${pw}px;height:${ph}px"><div class="band">${esc(title)}</div>` +
        `<div class="clip" style="top:${BAND}px;height:${ph - BAND}px"><div class="world" style="transform:scale(${s})">${html}<div class="lbls">${lab}</div></div></div></section>`;
      pages.push({ frame, w: pw, h: ph, index: i, count: plan.ranges.length });
    });
  }
  const html = `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>${esc(model.title || '')}</title><style>
${fontFaceCss(fontUrl)}
${SCENE_CSS}
html,body{margin:0;padding:0;background:#fff}
.pg{position:relative;overflow:hidden;break-after:page;break-inside:avoid;background:#fff}
.pg:last-child{break-after:auto}
.band{position:absolute;left:0;top:0;right:0;height:${BAND}px;padding:50px 60px 0;font:600 110px/1.2 'Noto Sans',Arial,sans-serif;color:#222;white-space:nowrap;overflow:hidden;box-sizing:border-box;background:#f4f5f7}
.clip{position:absolute;left:0;right:0;overflow:hidden}
.lbls{--lbl:90px}
${pageCss.join('\n')}
</style></head><body>${body}<script>${FIT_JS}</script></body></html>`;
  return { html, pages };
}

async function renderToPdf(browser, htmlPath, pdfPath) {
  const page = await browser.newPage();
  try {
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: 'load', timeout: 120000 });
    await page.evaluate(() => document.querySelectorAll('img[loading=lazy]').forEach((i) => i.setAttribute('loading', 'eager')));
    await page.evaluate(async () => {
      await document.fonts.ready;
      holstFitShapes(document);
      await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; }))));
      await Promise.all([...document.images].map((i) => (i.decode ? i.decode().catch(() => {}) : 0)));
    });
    await page.pdf({ path: pdfPath, printBackground: true, preferCSSPageSize: true, margin: { top: 0, right: 0, bottom: 0, left: 0 }, timeout: 300000 });
  } finally {
    await page.close();
  }
}

export async function exportPdfs(model, outDir, { imageUrl, fontUrl, log = () => {} }) {
  const browser = await launchBrowser();
  const pdfDir = path.join(outDir, 'pdf');
  await fs.mkdir(pdfDir, { recursive: true });
  const tmp = path.join(outDir, '.pdf-tmp.html');
  const result = [];
  try {
    const frames = model.topFrames;
    let i = 0;
    const used = new Set();
    for (const frame of frames) {
      i++;
      let slug = slugify(frame.labelText || 'frame') || 'frame';
      slug = slug.slice(0, 60);
      while (used.has(slug)) slug += '-2';
      used.add(slug);
      const name = `${String(i).padStart(2, '0')}-${slug}.pdf`;
      const { html, pages } = buildPagesHtml(model, [frame], { imageUrl, fontUrl });
      await fs.writeFile(tmp, html);
      log(`  PDF ${name} (${pages.length} стр.)`);
      await renderToPdf(browser, tmp, path.join(pdfDir, name));
      result.push({ file: `pdf/${name}`, pages });
    }
    const all = buildPagesHtml(model, frames, { imageUrl, fontUrl });
    await fs.writeFile(tmp, all.html);
    log(`  board.pdf (${all.pages.length} стр.)`);
    await renderToPdf(browser, tmp, path.join(outDir, 'board.pdf'));
    result.push({ file: 'board.pdf', pages: all.pages });
  } finally {
    await browser.close();
    await fs.rm(tmp, { force: true });
  }
  return result;
}
