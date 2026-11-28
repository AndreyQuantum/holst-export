import { chromium } from 'playwright-core';

export async function launchBrowser() {
  const errs = [];
  for (const opts of [{ channel: 'chrome' }, { channel: 'msedge' }, {}]) {
    try {
      return await chromium.launch({ headless: true, ...opts });
    } catch (e) {
      errs.push(`${opts.channel || 'bundled chromium'}: ${String(e.message).split('\n')[0]}`);
    }
  }
  throw new Error(
    'Не удалось запустить браузер. Установите Google Chrome или выполните `npx playwright-core install chromium`.\n' + errs.join('\n')
  );
}
