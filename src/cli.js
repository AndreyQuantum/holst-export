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

export function parseArgs(argv) {
  const o = { out: 'out', singleFile: false, pdf: true };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-o' || a === '--out') o.out = argv[++i];
    else if (a === '--single-file') o.singleFile = true;
    else if (a === '--no-pdf') o.pdf = false;
    else if (a === '--from-bin') o.fromBin = argv[++i];
    else if (a === '--title') o.title = argv[++i];
    else if (a === '-h' || a === '--help') o.help = true;
    else rest.push(a);
  }
  o.url = rest[0];
  return o;
}

export async function main(argv) {
  const opts = parseArgs(argv);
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
  await fs.rm(outDir, { recursive: true, force: true });
  await fs.mkdir(outDir, { recursive: true });
  log(`Доска "${title}": ${model.objects.length} объектов, ${model.topFrames.length} фреймов верхнего уровня`);

  log('Скачиваю картинки и шрифты...');
  const names = collectImageNames(model);
  const images = await downloadImages(names, outDir, { keepBuffers: opts.singleFile, log });
  const fonts = await downloadFonts(outDir, { log });

  const fileImg = (name) => images.get(name)?.file || '';
  const dataImg = (name) => {
    const im = images.get(name);
    return im ? `data:${im.mime};base64,${im.buf.toString('base64')}` : '';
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
    await exportPdfs(model, outDir, { imageUrl: fileImg, fontUrl: fileFont, log });
  }
  if (opts.singleFile) await fs.rm(path.join(outDir, 'assets'), { recursive: true, force: true });
  log(`Готово: ${outDir}`);
  return 0;
}
