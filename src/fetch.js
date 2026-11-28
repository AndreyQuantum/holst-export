import { launchBrowser } from './browser.js';

export function parseShareUrl(url) {
  const m = /^https?:\/\/([^/]+)\/share\/b\/([0-9a-f-]{36})/i.exec(String(url).trim());
  if (!m) throw new Error('Ожидается ссылка вида https://app.holst.so/share/b/<uuid>');
  return { host: m[1], uuid: m[2].toLowerCase() };
}

/** Открывает публичную доску в headless-браузере и перехватывает бинарный Yjs-снимок. */
export async function fetchBoard(shareUrl, { timeout = 90000, log = () => {} } = {}) {
  const { uuid } = parseShareUrl(shareUrl);
  const browser = await launchBrowser();
  try {
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
    let blob = null;
    let title = null;
    const pending = [];
    page.on('response', (resp) => {
      const u = resp.url();
      if (/\/gapi\/hud\/download\//.test(u)) {
        pending.push(
          resp.body().then((b) => {
            if (!blob || b.length > blob.length) blob = b;
          }).catch(() => {})
        );
      } else if (/\/gapi\/channel\//.test(u) && resp.request().method() === 'GET') {
        pending.push(
          resp.json().then((j) => {
            if (j && typeof j.name === 'string' && !title) title = j.name;
          }).catch(() => {})
        );
      }
    });
    log('Открываю доску в браузере...');
    await page.goto(shareUrl, { waitUntil: 'domcontentloaded', timeout });
    const t0 = Date.now();
    while (!blob && Date.now() - t0 < timeout) {
      await page.waitForTimeout(500);
    }
    await Promise.all(pending);
    if (!blob) throw new Error('Не удалось получить данные доски (запрос /gapi/hud/download/ не замечен).');
    if (!title) {
      const dt = await page.title();
      title = dt.replace(/\s*-\s*Holst\s*$/i, '').trim() || uuid;
    }
    return { bytes: new Uint8Array(blob), title, uuid };
  } finally {
    await browser.close();
  }
}
