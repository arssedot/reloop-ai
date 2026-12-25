import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { AppError, requireValue } from './store.mjs';

const files = new Map([
  ['/', ['manager.html', 'text/html; charset=utf-8']],
  ['/manager.js', ['manager.js', 'application/javascript; charset=utf-8']],
  ['/catalog-plan.js', ['catalog-plan.js', 'application/javascript; charset=utf-8']],
  ['/shift.js', ['shift.js', 'application/javascript; charset=utf-8']],
  ['/pricing-demo.js', ['pricing-demo.js', 'application/javascript; charset=utf-8']],
  ['/history.js', ['history.js', 'application/javascript; charset=utf-8']],
  ['/manager.css', ['manager.css', 'text/css; charset=utf-8']],
  ['/market', ['index.html', 'text/html; charset=utf-8']],
  ['/business', ['business.html', 'text/html; charset=utf-8']],
  ['/demo/business', ['index.html', 'text/html; charset=utf-8']],
  ['/demo/business/', ['index.html', 'text/html; charset=utf-8']],
  ['/demo/pricing', ['pricing-demo.html', 'text/html; charset=utf-8']],
  ['/demo/pricing/', ['pricing-demo.html', 'text/html; charset=utf-8']],
  ['/archive', ['business.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'application/javascript; charset=utf-8']],
  ['/business.js', ['business.js', 'application/javascript; charset=utf-8']],
  ['/business-history.js', ['business-history.js', 'application/javascript; charset=utf-8']],
  ['/pricing-model.js', ['../src/pricing.mjs', 'application/javascript; charset=utf-8']],
  ['/ui.js', ['ui.js', 'application/javascript; charset=utf-8']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
  ['/food.png', ['assets/food.png', 'image/png']],
  ['/food.webp', ['assets/food.webp', 'image/webp']],
  ['/food-extended.webp', ['assets/food-extended.webp', 'image/webp']],
  ['/brand.png', ['assets/brand.png', 'image/png']],
]);
// Every JPEG in assets/bakery is served under /bakery/ (archive photos and product photos named after item ids).
for (const file of readdirSync(new URL('../public/assets/bakery/', import.meta.url))) {
  if (file.endsWith('.jpg')) files.set(`/bakery/${file}`, [`assets/bakery/${file}`, 'image/jpeg']);
}

export function json(response, data, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

export async function body(request) {
  requireValue(/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || ''), 'Требуется JSON', 415);
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length > 131072) throw new AppError(413, 'Слишком большой запрос');
    chunks.push(chunk);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks));
    requireValue(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
    return parsed;
  } catch { throw new AppError(400, 'Некорректный JSON'); }
}

export function staticContent() {
  const content = new Map([...files].map(([route, [name, type]]) => [route, {
    type,
    data: readFileSync(new URL(`../public/${name}`, import.meta.url)),
    cache: type.startsWith('image/') ? 'public, max-age=3600' : 'no-cache',
  }]));
  const assets = [...content].filter(([, { type }]) => !type.startsWith('text/html'));
  const hash = createHash('sha256');
  for (const [route, { data }] of assets) hash.update(route).update('\0').update(data).update('\0');
  const prefix = `/static/${hash.digest('hex').slice(0, 16)}`;
  const assetPaths = new Set(assets.map(([route]) => route));

  for (const entry of content.values()) {
    if (!entry.type.startsWith('text/html')) continue;
    entry.cache = 'no-store';
    const html = entry.data.toString('utf8').replace(/\b(src|href)="(\/[^"]+)"/g, (original, attribute, route) =>
      assetPaths.has(route) ? `${attribute}="${prefix}${route}"` : original);
    entry.data = Buffer.from(html);
  }
  for (const [route, entry] of assets) {
    content.set(prefix + route, { ...entry, cache: 'public, max-age=31536000, immutable' });
  }
  return content;
}
