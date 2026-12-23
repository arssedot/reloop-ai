import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

const origin = process.argv[2] || 'http://127.0.0.1:3000';
const get = (path, method = 'GET') => fetch(new URL(path, origin), { method, signal: AbortSignal.timeout(3000) });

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
  get('/market'), get('/business'), get('/demo/pricing'), get('/pricing-model.js'), get('/api/catalog'), get('/food.webp', 'HEAD'), get('/food-extended.webp', 'HEAD'),
  get('/'), get('/manager.js'), get('/manager.css'), get('/shift.js'), get('/demo/business'), get('/api/demo/business'),
]);
for (const response of responses) assert.equal(response.status, 200, response.url);
const [storefront, dashboard, simulator, model, api, asset, extendedAsset, manager] = responses;
assert.match(await manager.text(), /план смены/i);
assert.match(await storefront.text(), /ReLoop AI/);
assert.match(await dashboard.text(), /кабинет кофейни/i);
assert.match(await simulator.text(), /Как меняется скидка/);
assert.match(await model.text(), /export function quote/);
assert.match(asset.headers.get('content-type'), /^image\/webp$/);
assert.match(extendedAsset.headers.get('content-type'), /^image\/webp$/);
const catalog = await api.json();
assert.equal(catalog.demo, true);
assert.equal(catalog.shops.length, 6);
const dashboardDemo = await responses[12].json();
assert.equal(dashboardDemo.demo, true);
assert.equal(dashboardDemo.shops.length, 6);
assert.deepEqual(dashboardDemo.orders, []);
console.log('ReLoop AI: health, shift planner, storefront, business dashboard, pricing demo, images and demo catalog OK');
