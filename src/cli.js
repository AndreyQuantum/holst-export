import fs from 'node:fs/promises';
import path from 'node:path';
import { parseShareUrl, fetchBoard } from './fetch.js';
import { parseBoard } from './parse.js';
import { buildViewerHtml } from './build-viewer.js';
import { buildLinksMd } from './links-md.js';
import { collectImageNames } from './render-html.js';
import { downloadImages, downloadFonts, FONT_FILES } from './assets.js';
import { exportPdfs } from './pdf.js';
import { slugify } from './util.js';

const HELP = `holst-export - выгрузка публичной доски Holst в кликабельный HTML и PDF

Использование:
  holst-export <ссылка> [-o out] [--single-file] [--no-pdf] [--from-bin файл.bin] [--title "Название"]

  <ссылка>        https://app.holst.so/share/b/<uuid>
  -o, --out       папка вывода (по умолчанию ./out)
  --single-file   один html-файл: картинки и шрифты встроены (data URI)
  --no-pdf        не создавать PDF
  --from-bin      взять данные доски из локального .bin вместо сети (картинки всё равно скачиваются)
  --title         название доски (для --from-bin; иначе берётся название корневого фрейма)
`;

export class UsageError extends Error {}

export function parseArgs(argv) {
  const o = { out: 'out', singleFile: false, pdf: true };
  const rest = [];
  const value = (flag, i) => {
    const v = argv[i + 1];
    if (v === undefined || (v.startsWith('-') && v.length > 1)) throw new UsageError(`Для ${flag} нужно значение`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--out') { o.out = value(a, i); i++; }
    else if (a === '--single-file') o.singleFile = true;
    else if (a === '--no-pdf') o.pdf = false;
    else if (a === '--from-bin') { o.fromBin = value(a, i); i++; }
    else if (a === '--title') { o.title = value(a, i); i++; }
    else if (a === '-h' || a === '--help') o.help = true;
    else if (a.startsWith('-') && a.length > 1) throw new UsageError(`Неизвестная опция: ${a}`);
    else rest.push(a);
  }
  if (rest.length > 1) throw new UsageError(`Лишний аргумент: ${rest[1]}`);
  o.url = rest[0];
  return o;
}

const MARKER = '.holst-export';
const OWN_ENTRIES = ['index.html', 'links.md', 'board.pdf', 'assets', 'pdf'];

/** Очищает только то, что создал сам инструмент; чужую непустую папку не трогает. */
export async function prepareOutDir(outDir) {
  let entries = [];
  try { entries = await fs.readdir(outDir); } catch { /* папки нет */ }
  if (entries.length && !entries.includes(MARKER)) {
    throw new Error(`Папка ${outDir} не пуста и не создана holst-export (нет файла ${MARKER}). Укажите другую папку через -o.`);
  }
  for (const e of OWN_ENTRIES) await fs.rm(path.join(outDir, e), { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(path.join(outDir, MARKER), 'Папка создана holst-export; её содержимое можно перезаписывать.\n');
}

export async function main(argv) {
  let opts;
  try { opts = parseArgs(argv); } catch (e) {
    if (e instanceof UsageError) { console.error(`Ошибка: ${e.message}\n`); console.error(HELP); return 1; }
    throw e;
  }
  if (opts.help || (!opts.url && !opts.fromBin)) { console.log(HELP); return opts.help ? 0 : 1; }
  const log = (m) => console.log(m);
  let bytes, title = opts.title, uuid = '';
  if (opts.url) uuid = parseShareUrl(opts.url).uuid;
  if (opts.fromBin) {
    bytes = new Uint8Array(await fs.readFile(opts.fromBin));
  } else {
    const r = await fetchBoard(opts.url, { log });
    bytes = r.bytes; title = title || r.title; uuid = r.uuid;
  }
  let model = parseBoard(bytes, title || '');
  if (!title) {
    title = model.rootFrames[0]?.labelText || uuid || 'board';
    model.title = title;
  }
  const slug = slugify(title) || uuid.slice(0, 8) || 'board';
  const outDir = path.resolve(opts.out, slug);
  await prepareOutDir(outDir);
  for (const d of model.duplicateFrames) log(`Пропущен дубль фрейма "${d.labelText}" (${d.id.slice(0, 8)}): совпадает с другим фреймом в том же месте`);
  log(`Доска "${title}": ${model.objects.length} объектов, ${model.topFrames.length} фреймов верхнего уровня`);

  log('Скачиваю картинки и шрифты...');
  const names = collectImageNames(model);
  const images = await downloadImages(names, outDir, { keepBuffers: opts.singleFile, log });
  const fonts = await downloadFonts(outDir, { log });

  const fileImg = (name) => images.get(name)?.file || '';
  const dataImg = (name) => {
    const im = images.get(name);
    if (!im) return '';
    return im.buf ? `data:${im.mime};base64,${im.buf.toString('base64')}` : im.file;
  };
  const fileFont = (f) => `assets/fonts/${f}`;
  const dataFont = (f) => (fonts.has(f) ? `data:font/ttf;base64,${fonts.get(f).toString('base64')}` : '');

  const viewer = buildViewerHtml(model, {
    imageUrl: opts.singleFile ? dataImg : fileImg,
    fontUrl: opts.singleFile ? dataFont : fileFont,
  });
  await fs.writeFile(path.join(outDir, 'index.html'), viewer);
  await fs.writeFile(path.join(outDir, 'links.md'), buildLinksMd(model));
  log(`index.html (${(viewer.length / 1048576).toFixed(1)} МБ), links.md`);

  if (opts.pdf) {
    log('Генерирую PDF...');
    // в PDF нескачанные картинки не подставляем: печать не должна снова ждать хранилище
    const pdfImg = (name) => (images.get(name)?.remote ? '' : fileImg(name));
    await exportPdfs(model, outDir, { imageUrl: pdfImg, fontUrl: fileFont, log });
  }
  if (opts.singleFile) await fs.rm(path.join(outDir, 'assets'), { recursive: true, force: true });
  if (images.failed.length) {
    console.error(`\nВнимание: не скачано картинок: ${images.failed.length} из ${names.length}. В index.html вместо них стоят ссылки на хранилище Holst (без интернета не покажутся), в PDF их нет. Запустите выгрузку еще раз.`);
    for (const f of images.failed) console.error(`  ${f.name}: ${f.error}`);
    log(`Готово с предупреждениями: ${outDir}`);
    return 2;
  }
  log(`Готово: ${outDir}`);
  return 0;
}
