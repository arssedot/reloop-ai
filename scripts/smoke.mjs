import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const origin = process.argv[2] || 'http://127.0.0.1:3000';
const get = (path, method = 'GET', redirect = 'follow') => fetch(new URL(path, origin), { method, redirect, signal: AbortSignal.timeout(3000) });

async function waitForHealth() {
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      if ((await get('/healthz')).ok) return;
    } catch (error) {
      if (attempt === 19) throw error;
    }
    await delay(500);
  }
  throw new Error('Сервер не прошёл проверку /healthz');
}

await waitForHealth();
const responses = await Promise.all([
  get('/market'), get('/business', 'GET', 'manual'), get('/demo/pricing'), get('/pricing-model.js'), get('/api/catalog'), get('/food.webp', 'HEAD'), get('/food-extended.webp', 'HEAD'),
  get('/'), get('/manager.js'), get('/manager.css'), get('/history.js'), get('/demo/business'), get('/api/demo/business'), get('/api/insights'),
  get('/demo/business/'), get('/business-history.js'), get('/bakery/croissant.jpg', 'HEAD'), get('/archive'), get('/api/plan'),
]);
const [storefront, dashboard, simulator, model, api, asset, extendedAsset, manager] = responses;
for (const response of responses) {
  if (response !== dashboard) assert.equal(response.status, 200, response.url);
}
const [managerHtml, storefrontHtml] = await Promise.all([manager.text(), storefront.text()]);
assert.match(managerHtml, /план смены/i);
assert.match(storefrontHtml, /ReLoop AI/);
const base = storefrontHtml.match(/src="(\/static\/[\da-f]{16})\/app\.js"/)?.[1];
assert.ok(base, 'Витрина должна загружать скрипты по версионированным адресам');
if (dashboard.status === 302) {
  assert.equal(dashboard.headers.get('location'), '/demo/business');
} else {
  assert.equal(dashboard.status, 200, dashboard.url);
  const dashboardHtml = await dashboard.text();
  assert.match(dashboardHtml, /кабинет кофейни/i);
  assert.ok(dashboardHtml.includes(`src="${base}/business.js"`));
}
assert.ok((await responses[11].text()).includes(`src="${base}/app.js"`));
assert.ok(managerHtml.includes(`src="${base}/manager.js"`));
const assetResponses = await Promise.all([
  get(`${base}/app.js`), get(`${base}/business-history.js`), get(`${base}/style.css`), get(`${base}/bakery/croissant.jpg`, 'HEAD'),
  get(`${base}/shift.js`), get(`${base}/catalog-plan.js`), get(`${base}/pricing-demo.js`),
]);
for (const response of assetResponses) assert.equal(response.status, 200, response.url);
assert.match(assetResponses[3].headers.get('content-type'), /^image\/jpeg$/);
assert.match(await simulator.text(), /как меняется скидка/i);
assert.match(await model.text(), /export function quote/);
assert.match(asset.headers.get('content-type'), /^image\/webp$/);
assert.match(extendedAsset.headers.get('content-type'), /^image\/webp$/);
const catalog = await api.json();
assert.equal(catalog.demo, true);
assert.ok(!catalog.archive && catalog.profile && catalog.shops.length);
assert.ok(catalog.offers.some(offer => offer.available > 0 && offer.price < offer.original));
const dashboardDemo = await responses[12].json();
const insights = await responses[13].json();
assert.deepEqual(dashboardDemo, insights.bakery);
assert.ok(insights.newProducts.metrics.rounded.mae > 0);
assert.ok(insights.freshRetail.metrics.lightgbm);
const bakery = insights.bakery;
assert.ok(bakery.showcaseMetrics[bakery.selection.daily.model].wape < bakery.showcaseMetrics.baseline.wape);
assert.ok(bakery.eveningMetrics[bakery.selection.evening.model].wape < bakery.eveningMetrics.baseline.wape);
assert.ok(bakery.intradayMetrics.recommended.wape < bakery.intradayMetrics.baseline.wape);
assert.equal(bakery.days.at(-1).products[0].intraday.length, 14);
assert.match(await responses[14].text(), /Кофейни/);
assert.match(await responses[17].text(), /business\.js/);
assert.ok((await responses[18].json()).offers.some(row => row.source === 'similar'));
assert.match(await responses[15].text(), /showBusinessHistory/);
assert.match(responses[16].headers.get('content-type'), /^image\/jpeg$/);
console.log('ReLoop AI: health, customer offers, model comparison and markdown dashboard OK');
