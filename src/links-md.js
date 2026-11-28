import { collectLinks } from './parse.js';

const mdEsc = (s) => String(s).replace(/[\[\]\\]/g, '\\$&').replace(/\s+/g, ' ').trim();

export function buildLinksMd(model) {
  const groups = collectLinks(model);
  const total = groups.reduce((a, g) => a + g.links.length, 0);
  let out = `# Ссылки: ${model.title || 'доска'}\n\nВсего ссылок: ${total}\n`;
  for (const { frame, links } of groups) {
    if (!links.length) continue;
    out += `\n## ${mdEsc(frame.labelText || 'Без названия')}\n\n`;
    for (const l of links) out += `- [${mdEsc(l.text || l.url)}](<${l.url}>)\n`;
  }
  return out;
}
