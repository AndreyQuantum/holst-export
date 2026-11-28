import fs from 'node:fs/promises';
import path from 'node:path';

const STORAGE = 'https://storage-edge.app.holst.so/storage';
export const FONT_FILES = ['NotoSans-Regular.ttf', 'OpenSans-Regular.ttf'];

export function sniffImage(buf) {
  const b = buf;
  if (b.length > 12 && b.toString('ascii', 0, 4) === 'RIFF' && b.toString('ascii', 8, 12) === 'WEBP') return { ext: 'webp', mime: 'image/webp' };
  if (b[0] === 0x89 && b.toString('ascii', 1, 4) === 'PNG') return { ext: 'png', mime: 'image/png' };
  if (b[0] === 0xff && b[1] === 0xd8) return { ext: 'jpg', mime: 'image/jpeg' };
  if (b.toString('ascii', 0, 3) === 'GIF') return { ext: 'gif', mime: 'image/gif' };
  if (b.toString('utf8', 0, 200).includes('<svg')) return { ext: 'svg', mime: 'image/svg+xml' };
  return { ext: 'bin', mime: 'application/octet-stream' };
}

async function pool(items, limit, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

async function get(url, tries = 3) {
  let err;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) { err = e; }
  }
  throw err;
}

/**
 * Скачивает картинки в dir/assets. Возвращает Map name -> { file, mime, buf? } (buf только при keepBuffers).
 */
export async function downloadImages(names, outDir, { keepBuffers = false, log = () => {} } = {}) {
  const dir = path.join(outDir, 'assets');
  await fs.mkdir(dir, { recursive: true });
  const map = new Map();
  let done = 0;
  await pool(names, 6, async (name) => {
    try {
      const buf = await get(`${STORAGE}/${encodeURIComponent(name)}`);
      const { ext, mime } = sniffImage(buf);
      const base = path.basename(String(name)).replace(/\.[^.]+$/, '').replace(/[^A-Za-z0-9._-]/g, '_').replace(/^\.+/, '_') || 'img';
      const file = `${base}.${ext}`;
      await fs.writeFile(path.join(dir, file), buf);
      map.set(name, { file: `assets/${file}`, mime, buf: keepBuffers ? buf : undefined });
    } catch (e) {
      log(`  не удалось скачать картинку ${name}: ${e.message}`);
    }
    done++;
    if (done % 10 === 0 || done === names.length) log(`  картинки: ${done}/${names.length}`);
  });
  return map;
}

export async function downloadFonts(outDir, { log = () => {} } = {}) {
  const dir = path.join(outDir, 'assets', 'fonts');
  await fs.mkdir(dir, { recursive: true });
  const res = new Map();
  for (const f of FONT_FILES) {
    try {
      const buf = await get(`${STORAGE}/fonts/${f}`);
      await fs.writeFile(path.join(dir, f), buf);
      res.set(f, buf);
    } catch (e) {
      log(`  шрифт ${f} не скачан (${e.message}), будет системный`);
    }
  }
  return res;
}
