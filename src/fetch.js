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
    let chanStatus = null;
    let chanAt = 0;
    let anonStatus = null;
    const pending = [];
    page.on('response', (resp) => {
      const u = resp.url();
      if (/\/gapi\/hud\/download\//.test(u)) {
        pending.push(
          resp.body().then((b) => {
            if (!blob || b.length > blob.length) blob = b;
          }).catch(() => {})
        );
      } else if (/\/gapi\/register_anonymous/.test(u)) {
        anonStatus = resp.status();
      } else if (/\/gapi\/channel\//.test(u) && resp.request().method() === 'GET') {
        chanStatus = resp.status();
        chanAt = Date.now();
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
    const NO_DATA_GRACE = 30000; // канал ответил, а данных доски нет
    while (!blob && Date.now() - t0 < timeout) {
      await page.waitForTimeout(500);
      if (anonStatus && anonStatus >= 400) throw new Error(`Доска не найдена или закрыта для просмотра по ссылке: анонимный доступ отклонён (HTTP ${anonStatus}). Проверьте ссылку.`);
      if (chanStatus === 401 || chanStatus === 403) throw new Error('Доска закрыта или требует входа (HTTP ' + chanStatus + ').');
      if (chanStatus === 404) throw new Error('Доска не найдена (HTTP 404): проверьте ссылку.');
      if (chanStatus && chanStatus >= 400) throw new Error(`Сервер Holst ответил HTTP ${chanStatus} на запрос доски.`);
      if (!blob && chanAt && Date.now() - chanAt > NO_DATA_GRACE) {
        throw new Error('Доска найдена, но её данные не загрузились за 30 с. Возможно, доска закрыта для просмотра по ссылке или удалена.');
      }
    }
    await Promise.all(pending);
    if (!blob) throw new Error('Не удалось получить данные доски (запрос /gapi/hud/download/ не замечен). Возможно, доска закрыта, удалена или ссылка неверна.');
    if (!title) {
      const dt = await page.title();
      title = dt.replace(/\s*-\s*Holst\s*$/i, '').trim() || uuid;
    }
    return { bytes: new Uint8Array(blob), title, uuid };
  } finally {
    await browser.close();
  }
}
