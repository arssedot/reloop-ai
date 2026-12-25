import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { fitWriteOff, quote, salesRate, similarDemand, scoreTrees } from '../src/pricing.mjs';
import demand from '../fixtures/demand.json' with { type: 'json' };
import { mapWidget } from '../public/ui.js';
import { createApp } from '../src/server.mjs';
import { verifyInitData } from '../src/telegram.mjs';

const catalogPath = new URL('../fixtures/catalog.json', import.meta.url);

const at = Date.parse('2026-11-29T15:30:00Z');
const token = 'test-fixture';
const publicUrl = 'https://example.invalid';
const adminKey = 'test-admin-key';
const posKey = 'test-pos-key';
const webhookSecret = 'test-telegram-secret';

function initData(user, now = at) {
  const values = new URLSearchParams({ auth_date: String(Math.floor(now / 1000)), user: JSON.stringify({ id:user, first_name:'Тест' }) });
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  const canonical = [...values].map(([key,val]) => `${key}=${val}`).join('\n');
  values.set('hash', createHmac('sha256', key).update(canonical).digest('hex'));
  return values.toString();
}

async function fixture(t, options = {}) {
  let now = at;
  const botCalls = [];
  const { server, notify } = createApp({ demo:true, catalogPath, dbPath:':memory:', username:'reloopaibot', posKey, clock:() => now, alerts:false,
    callBot:async (method, fields) => { botCalls.push({ method, ...fields }); }, ...options });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const base = `http://127.0.0.1:${server.address().port}`;
  function client(headers = {}) {
    let cookie = '';
    return async (path, { method = 'GET', body } = {}) => {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: { ...headers, ...(cookie && { Cookie: cookie }), ...(body !== undefined && { 'Content-Type': 'application/json' }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      cookie = response.headers.get('set-cookie')?.split(';')[0] || cookie;
      const isJson = response.headers.get('content-type')?.includes('application/json');
      const data = await (isJson ? response.json() : response.text());
      return { status: response.status, data };
    };
  }
  return { client, advance:ms => { now += ms; }, notify, botCalls };
}

test('Прогноз и ступени скидок сохраняют нижнюю границу цены', () => {
  const item = { stock:20, reserved:2, price:300, floor:170 };
  const shop = { closing:22 };
  const baseline = salesRate([]);
  const afternoon = { weekday:2, hour:14 };
  assert.equal(quote(item, shop, afternoon, baseline).discount,0);
  assert.equal(quote(item, shop, afternoon, baseline, { discountStart:7, discountWindow:24 }).discount,0);
  assert.equal(quote(item, shop, { weekday:2, hour:16 }, baseline).discount,19);
  assert.equal(quote(item, shop, { weekday:2, hour:18.5 }, baseline).discount,32);
  assert.equal(quote(item, shop, { weekday:2, hour:18.5 }, baseline, { nearby:5 }).discount,27);
  assert.equal(quote(item, shop, { weekday:2, hour:20.5 }, baseline).discount,43);
  assert.equal(quote(item, shop, { weekday:2, hour:22 }, baseline).discount,0);
  assert.equal(quote({ ...item, price:2, floor:1 }, shop, { weekday:2, hour:16 }, baseline).discount,0);
  assert.deepEqual(baseline({ hours:4 }), { demand:null, source:'stock-only' });
  const predict = salesRate([{ hours:2, sold:3 }, { hours:4, sold:9 }]);
  assert.deepEqual(predict({ hours:3 }), { demand:6, source:'pos-rate' });
});

test('При одинаковом времени более быстрые продажи уменьшают излишек и скидку', () => {
  const item = { stock:10, reserved:2, price:290, floor:145 };
  const shop = { closing:22 };
  const time = { weekday:2, hour:18.5 };
  const estimate = demand => quote(item, shop, time, () => ({ demand, source:'model' }));
  const slow = estimate(3);
  const steady = estimate(6);
  const fast = estimate(8);
  assert.deepEqual([slow.surplus, steady.surplus, fast.surplus], [5, 2, 0]);
  assert.deepEqual([slow.discount, steady.discount, fast.discount], [21, 13, 0]);
  assert.deepEqual([slow.price, steady.price, fast.price], [229, 252, 290]);
});

test('Прогноз списаний повышает скидку на излишек с учётом времени и минимальной цены', () => {
  const history = Array.from({ length: 12 }, () => ({ weekday:2, rain:true, event:false, hours:3.5, available:20, quantity:12 }));
  const item = { stock:8, reserved:0, price:290, floor:145 };
  const shop = { closing:22 };
  const time = { weekday:2, hour:18.5 };
  const predict = () => ({ demand:3, source:'model' });
  const writeOff = fitWriteOff(history);
  assert.ok(writeOff({ weekday:2, rain:true, hours:3.5 }).rate > writeOff({ weekday:6, rain:false, hours:6 }).rate);
  assert.equal(quote(item, shop, time, predict, { writeOff:fitWriteOff(history.slice(0, 3)) }).discount,21);
  const high = quote(item, shop, time, predict, { rain:true, writeOff });
  assert.equal(high.discount,33);
  assert.equal(high.writeOff.extraDiscount,12);
  assert.equal(high.writeOff.samples,12);
  assert.ok(high.writeOff.expected > 0 && high.writeOff.expected <= high.surplus);
  assert.equal(quote(item, shop, { ...time, hour:20.5 }, predict, { writeOff }).discount,41);
  assert.equal(quote({ ...item, floor:200 }, shop, time, predict, { writeOff }).price,200);
  assert.equal(quote({ ...item, reserved:6 }, shop, time, predict, { writeOff }).discount,0);
});

test('Telegram initData: срок, подпись и подмена пользователя', () => {
  const signed = initData(42);
  assert.equal(verifyInitData(signed, token, at),'42');
  assert.equal(verifyInitData(signed, 'wrong', at),null);
  assert.equal(verifyInitData(signed, token, at + 86401000),null);
  const changed = new URLSearchParams(signed);
  changed.set('user','{"id":43}');
  assert.equal(verifyInitData(changed.toString(), token, at),null);
});

test('Демо: бронь, идемпотентный повтор, защита остатка и выдача', async t => {
  const { client } = await fixture(t);
  const buyer = client();
  const other = client();
  const admin = client();
  assert.deepEqual((await buyer('/healthz')).data, { ok:true });
  assert.match((await buyer('/')).data,/ReLoop AI/);
  assert.match((await admin('/business')).data,/кабинет кофейни/i);
  assert.equal((await buyer('/food.png', { method:'HEAD' })).status,200);
  const { offers, shops } = (await buyer('/api/catalog')).data;
  assert.equal(shops.length,6);
  assert.equal(offers.length,42);
  assert.equal(new Set(offers.map(row => row.shop)).size,shops.length);
  assert.equal(new Set(offers.map(row => row.category)).size,3);
  const offer = offers[0];
  const publicBefore = await other('/api/demo/business');
  assert.equal(publicBefore.status,200);
  const payload = { item:offer.id, quantity:offer.available, expected:offer.price, requestId:'reserve-test', payment:'demo_sbp' };
  assert.equal((await buyer('/api/orders',{method:'POST',body:{...payload, expected:offer.price-1}})).status,409);
  const reserve = await buyer('/api/orders',{method:'POST',body:payload});
  assert.equal(reserve.status,201);
  assert.equal(reserve.data.state,'demo_paid');
  assert.equal((await buyer('/api/orders',{method:'POST',body:payload})).data.id,reserve.data.id);
  assert.deepEqual((await other('/api/orders')).data,[]);
  assert.equal((await other('/api/orders',{method:'POST',body:payload})).status,409);
  const pickup = { method:'POST',body:{ id:reserve.data.id.toLowerCase() } };
  assert.equal((await admin('/api/business/pickup',pickup)).status,200);
  assert.equal((await admin('/api/business/pickup',pickup)).status,200);
  assert.equal((await buyer('/api/orders')).data[0].state,'picked_up');
  const demo = await other('/api/demo/business');
  assert.equal(demo.status,200);
  assert.deepEqual(demo.data,publicBefore.data);
  assert.equal(demo.data.name,'French Bakery Daily Sales');
  assert.ok(demo.data.days.length > 0);
  const report = (await admin('/api/business/dashboard')).data;
  assert.equal(report.totals.revenue,offer.price * offer.available);
  assert.equal(report.totals.grams,offer.grams * offer.available);
});

test('Кабинет и аналитика используют общий результат обучения и кассовый архив', async t => {
  const { client } = await fixture(t, { catalogPath: undefined });
  const guest = client();
  const { data: report } = await guest('/api/insights');
  const { data: bakery } = await guest('/api/demo/business');
  const { data: dashboard } = await guest('/api/business/dashboard');
  assert.ok(dashboard.offers.length && !dashboard.history);
  assert.deepEqual(bakery, report.bakery);
  assert.ok(report.freshRetail.test.start > report.freshRetail.train.end);
  assert.ok(report.bakery.test.start > report.bakery.train.end);
  assert.ok(report.freshRetail.metrics.catboost.wape < report.freshRetail.metrics.baseline.wape);
  assert.ok(report.bakery.metrics.catboost.wape < report.bakery.metrics.baseline.wape);
  for (const [horizon, scores] of Object.entries({ daily: report.bakery.showcaseMetrics, evening: report.bakery.eveningMetrics })) {
    const choice = report.bakery.selection[horizon];
    const other = choice.model === 'lightgbm' ? 'catboost' : 'lightgbm';
    assert.ok(choice.end < report.bakery.test.start);
    assert.ok(choice.wape[choice.model] <= choice.wape[other]);
    assert.ok(scores[choice.model].wape < scores.baseline.wape);
  }
  assert.equal((await guest('/demo/business/')).status, 200);
  assert.equal((await guest('/bakery/croissant.jpg', { method:'HEAD' })).status, 200);
  const sample = bakery.days.at(-1);
  const product = sample.products.find(row => row.name === 'PAIN AU CHOCOLAT');
  assert.deepEqual(product.intraday.map(row => row.hour), Array.from({length:14}, (_, i) => i + 7));
  assert.equal(product.intraday[0].soldBefore, 0);
  assert.equal(product.intraday[0].actual, product.actual);
  assert.ok(product.intraday.find(row => row.hour === 12).soldBefore > 0);
  const chocolateAt17 = product.intraday.find(row => row.hour === 17);
  assert.equal(chocolateAt17.soldBefore, 29);
  assert.equal(chocolateAt17.actual, 3);
  assert.ok(bakery.intradayMetrics.recommended.wape < bakery.intradayMetrics.baseline.wape);
  assert.ok(bakery.eveningMetrics.recommended.wape < bakery.eveningMetrics.baseline.wape);
  assert.ok(product.market.sales > 0);
  assert.equal((await guest('/api/business/stock', {method:'POST', body:{item:'almond',quantity:0}})).status,200);
  assert.ok(!(await guest('/api/catalog')).data.offers.some(item => item.id === 'almond'));
  assert.deepEqual((await guest('/api/demo/business')).data, bakery);
});

test('Витрина по умолчанию показывает предложения и позволяет забронировать самовывоз', async t => {
  const { client } = await fixture(t, { catalogPath:undefined });
  const buyer = client();
  const catalog = async () => (await buyer('/api/catalog')).data;
  const { demo, shops, offers, profile, archive } = await catalog();
  assert.equal(demo,true);
  assert.equal(archive,undefined);
  assert.ok(profile && offers.length > 0);
  for (const offer of offers) {
    assert.ok(shops.some(shop => shop.id === offer.shop && shop.address));
    assert.ok(offer.available > 0 && offer.price < offer.original && offer.discount > 0);
    for (const field of ['receipts','sales','onHand','reserved','floor','writeOff','ladder']) {
      assert.ok(!Object.hasOwn(offer, field));
    }
  }
  const offer = offers.find(row => row.available >= 2 && row.allergens.includes('nuts'));
  const available = async () => (await catalog()).offers.find(row => row.id === offer.id)?.available;
  const body = { item:offer.id, quantity:2, expected:offer.price, requestId:'demo-order', payment:'pickup' };
  const order = await buyer('/api/orders', {method:'POST',body});
  assert.equal(order.status,201);
  assert.equal(order.data.state,'reserved');
  assert.equal(order.data.price * order.data.quantity, offer.price * 2);
  assert.equal(await available(),offer.available - 2);
  assert.deepEqual((await buyer('/api/orders')).data,[order.data]);
  assert.deepEqual((await client()('/api/orders')).data,[]);
  assert.equal((await buyer('/api/orders/cancel',{method:'POST',body:{id:order.data.id}})).status,200);
  assert.equal(await available(),offer.available);
  assert.equal((await buyer('/api/profile',{method:'PUT',body:{allergens:['nuts'],categories:[]}})).status,200);
  assert.equal(await available(),undefined);
});

test('Прогноз для новинок учитывает вид товара и время до закрытия', async t => {
  const { client } = await fixture(t, { catalogPath:undefined });
  const guest = client();
  const { data: plan } = await guest('/api/plan');
  const { data: catalog } = await guest('/api/catalog');
  assert.ok(demand.info.train.end < (await guest('/api/insights')).data.bakery.test.start);
  assert.deepEqual((await guest('/api/insights')).data.newProducts,demand.info);
  const newItem = { name:'Фисташковый круассан', category:'bakery' };
  for (let weekday = 0; weekday < 7; weekday++) {
    const profile = { ...plan.profiles, weekday };
    assert.equal(similarDemand(newItem, profile, 0).demand,0);
    assert.ok(similarDemand(newItem, profile, 10).demand > similarDemand(newItem, profile, 1).demand);
    assert.notEqual(similarDemand(newItem, profile, 14).demand,similarDemand({ name:'Бриошь',category:'bakery' },profile,14).demand);
  }
  for (const offer of catalog.offers) {
    const row = plan.offers.find(item => item.id === offer.id);
    assert.equal(row.source,'similar');
    assert.equal(offer.price,row.price);
    assert.equal(offer.available,row.stock - row.demand);
    assert.ok(!('demand' in offer) && !('sales' in offer));
  }
  const map = new URL(mapWidget(undefined,catalog.shops));
  assert.equal(map.hostname,'yandex.ru');
  assert.equal(map.searchParams.get('pt').split('~').length,catalog.shops.length);
  for (const shop of catalog.shops) {
    assert.ok(catalog.offers.some(item => item.shop === shop.id));
    assert.ok(map.searchParams.get('pt').includes(`${shop.lon},${shop.lat},`));
  }
});

test('Деревья в JavaScript воспроизводят прогнозы Python для обеих моделей', () => {
  assert.equal(demand.checks.length, 24);
  for (const [features, cat, light] of demand.checks) {
    const values = scoreTrees(demand, features);
    assert.ok(Math.abs(values[0]-cat)<1e-8);
    assert.ok(Math.abs(values[1]-light)<1e-8);
  }
});

test('Собственная история продаж заменяет прогноз по аналогам только у нужного товара', async t => {
  const { client } = await fixture(t, { demo:false, token, publicUrl, webhookSecret, adminKey });
  const guest = client();
  const admin = client({Authorization:`Bearer ${adminKey}`});
  const pos = client({Authorization:`Bearer ${posKey}`});
  assert.equal((await guest('/api/plan')).status,401);
  const sample = { item:'almond', id:'local-history', weekday:0, rain:false, event:false, hours:2, sold:4 };
  const body = { id:'item-sales', shop:'crumb', observedAt:new Date(at).toISOString(), samples:[sample] };
  assert.equal((await pos('/api/pos/events',{method:'POST',body})).status,200);
  const { offers } = (await admin('/api/plan')).data;
  const row = offers.find(item => item.id === 'almond');
  assert.equal(row.source,'pos-rate');
  assert.equal(row.demand,7);
  assert.ok(offers.filter(item => item.id !== 'almond').every(item => item.source === 'similar'));
  assert.equal((await guest('/api/catalog')).data.offers.find(item => item.id === 'almond').available,1);
});

test('Без каталога пилот не публикует демонстрационные товары', async t => {
  const { client } = await fixture(t, { demo:false, catalogPath:undefined, token, publicUrl, webhookSecret, adminKey });
  const guest = client();
  const { data } = await guest('/api/catalog');
  assert.equal(data.demo,false);
  assert.deepEqual(data.offers,[]);
  assert.deepEqual(data.shops,[]);
  assert.equal((await guest('/api/orders')).status,401);
});

test('Истечение брони освобождает остаток, аллергены фильтруют каталог', async t => {
  const { client, advance } = await fixture(t);
  const buyer = client();
  const offer = (await buyer('/api/catalog')).data.offers.find(row => row.id === 'almond');
  const order = await buyer('/api/orders',{method:'POST',body:{ item:offer.id, quantity:1, expected:offer.price, requestId:'expire-me', payment:'pickup' }});
  assert.equal(order.status,201);
  advance(46 * 60000);
  assert.equal((await buyer('/api/orders')).data[0].state,'expired');
  assert.equal((await buyer('/api/catalog')).data.offers.find(row => row.id === offer.id).available,offer.available);
  assert.equal((await buyer('/api/profile',{method:'PUT',body:{allergens:['nuts'],categories:[]}})).status,200);
  assert.ok(!(await buyer('/api/catalog')).data.offers.some(row => row.id === offer.id));
});

test('POS принимает историю списаний и меняет цену только для нужного товара', async t => {
  const { client } = await fixture(t, { demo:false, catalogPath, token, publicUrl, webhookSecret, adminKey });
  const admin = client({ Authorization:`Bearer ${adminKey}` });
  const pos = client({ Authorization:`Bearer ${posKey}` });
  const buyer = client({ 'X-Telegram-Init-Data':initData(42) });
  const report = async () => (await admin('/api/business/dashboard')).data.offers.find(row => row.id === 'almond');
  assert.equal((await report()).writeOff.expected,null);
  const writeOffs = Array.from({ length: 12 }, (_, i) => ({ item:'almond', id:`off-${i}`, weekday:0, rain:false, event:false, hours:3.5, available:20, quantity:12 }));
  const save = body => pos('/api/pos/events',{method:'POST',body});
  const event = { id:'waste-report', shop:'crumb', observedAt:new Date(at).toISOString(), writeOffs };
  assert.equal((await save(event)).status,200);
  assert.equal((await save(event)).data.duplicate,true);
  assert.equal((await save({ ...event, id:'repeat-rows' })).status,200);
  const quote = await report();
  assert.equal(quote.writeOff.samples,12);
  assert.equal(quote.writeOff.extraDiscount,12);
  assert.ok(quote.discount > 25 && quote.discount <= 50);
  assert.equal((await admin('/api/business/dashboard')).data.offers.find(row => row.id === 'cinnamon-roll').writeOff.samples,0);
  assert.equal((await save({ ...event, id:'different-quantity', stock:[{ item:'almond', quantity:1 }], writeOffs:[{ ...writeOffs[0], quantity:13 }] })).status,409);
  assert.equal((await save({ ...event, id:'invalid-quantity', writeOffs:[{ ...writeOffs[0], quantity:21 }] })).status,400);
  assert.equal((await report()).onHand,8);
  const offer = (await buyer('/api/catalog')).data.offers.find(row => row.id === 'almond');
  assert.equal(offer.price,quote.price);
  assert.equal((await buyer('/api/orders',{method:'POST',body:{ item:offer.id, quantity:1, expected:offer.price, requestId:'waste-price', payment:'pickup' }})).status,201);
});

test('Пилот: защита кабинета, вход через Telegram, POS и уведомления', async t => {
  const { client, notify, botCalls } = await fixture(t, { demo:false, catalogPath, token, publicUrl, webhookSecret, adminKey });
  const guest = client();
  const buyer = client({ 'X-Telegram-Init-Data':initData(42) });
  const admin = client({ Authorization:`Bearer ${adminKey}` });
  const pos = client({ Authorization:`Bearer ${posKey}` });
  const bot = client({ 'X-Telegram-Bot-Api-Secret-Token':webhookSecret });
  assert.equal((await guest('/api/business/dashboard')).status,401);
  assert.equal((await guest('/api/orders')).status,401);
  const event = { id:'fresh', shop:'crumb', observedAt:new Date(at).toISOString(), stock:[{ item:'almond',quantity:12 }] };
  assert.equal((await guest('/api/pos/events',{method:'POST',body:event})).status,401);
  assert.equal((await pos('/api/pos/events',{method:'POST',body:event})).data.updated,1);
  assert.equal((await pos('/api/pos/events',{method:'POST',body:event})).data.duplicate,true);
  const { id, shop, observedAt, stock } = event;
  assert.equal((await pos('/api/pos/events',{method:'POST',body:{ stock, observedAt, shop, id }})).data.duplicate,true);
  assert.equal((await pos('/api/pos/events',{method:'POST',body:{...event,stock:[]}})).status,409);
  assert.equal((await pos('/api/pos/events',{method:'POST',body:{...event,id:'stale',observedAt:new Date(at-3000).toISOString(),stock:[{ item:'almond',quantity:1 }]}})).data.updated,0);
  assert.equal((await admin('/api/business/dashboard')).data.offers[0].onHand,12);
  assert.equal((await buyer('/api/subscriptions',{method:'PUT',body:{shop:'crumb',threshold:20}})).status,200);
  const webhook = { message:{ chat:{ id:42,type:'private' }, from:{ id:42 }, text:'/start' } };
  assert.equal((await guest('/api/telegram/webhook',{method:'POST',body:webhook})).status,401);
  assert.equal((await bot('/api/telegram/webhook',{method:'POST',body:webhook})).status,200);
  const { offers } = (await admin('/api/business/dashboard')).data;
  const eligible = offers.filter(row => row.shop === 'crumb' && row.discount >= 20);
  await notify();
  await notify();
  const notifications = botCalls.slice(1);
  assert.equal(notifications.length,eligible.length);
  assert.ok(notifications.some(call => call.text.includes('Миндальный круассан')));
  for (const offer of eligible) assert.equal(notifications.filter(call => call.text.includes(`· ${offer.name}\n`)).length,1);
  await pos('/api/pos/events',{method:'POST',body:{...event,id:'full-price',stock:[],purchases:[{user:'tg:42',day:'2026-11-29'}]}});
  assert.ok(!(await buyer('/api/catalog')).data.offers.some(row => row.shop === 'crumb'));
  assert.ok((await guest('/api/catalog')).data.offers.some(row => row.shop === 'crumb'));
});

test('POS: старый снимок не возвращает выданную порцию, неверный снимок откатывается', async t => {
  const { client, advance } = await fixture(t);
  const buyer = client();
  const admin = client();
  const pos = client({ Authorization:`Bearer ${posKey}` });
  const { offers } = (await buyer('/api/catalog')).data;
  const offer = offers.find(row => row.id === 'almond');
  const booking = { item:offer.id, quantity:1, expected:offer.price, requestId:'late-pos', payment:'pickup' };
  const order = (await buyer('/api/orders',{method:'POST',body:booking})).data;
  advance(3000);
  assert.equal((await admin('/api/business/pickup',{method:'POST',body:{id:order.id}})).status,200);
  const post = body => pos('/api/pos/events',{method:'POST',body});
  const event = { id:'delayed', shop:'crumb', observedAt:new Date(at + 1000).toISOString(), stock:[{item:'almond',quantity:8}] };
  assert.equal((await post(event)).data.updated,0);
  const stock = [{item:'almond',quantity:5}, {item:'almond',quantity:6}];
  assert.equal((await post({...event,id:'new',observedAt:new Date(at + 4000).toISOString(),stock})).status,400);
  assert.equal((await admin('/api/business/dashboard')).data.offers[0].onHand,7);
  assert.equal((await post({...event,id:'new',observedAt:new Date(at + 4000).toISOString(),stock:stock.slice(0,1)})).data.updated,1);
  assert.equal((await admin('/api/business/dashboard')).data.offers[0].onHand,5);
});

test('Отменённую бронь можно повторно отменить после истечения исходного срока', async t => {
  const { client, advance } = await fixture(t);
  const buyer = client();
  const other = client();
  const { offers } = (await buyer('/api/catalog')).data;
  const offer = offers[0];
  const booking = { item:offer.id, quantity:1, expected:offer.price, requestId:'cancel-me', payment:'pickup' };
  const order = (await buyer('/api/orders',{method:'POST',body:booking})).data;
  const cancel = user => user('/api/orders/cancel',{method:'POST',body:{id:order.id}});
  assert.equal((await cancel(other)).status,409);
  assert.equal((await cancel(buyer)).status,200);
  advance(46 * 60000);
  assert.equal((await cancel(buyer)).status,200);
});

test('Демо-время: до 15:00 все товары без скидки, с 15:00 скидки индивидуальны', async t => {
  const { client } = await fixture(t);
  const guest = client();
  const count = async () => (await guest('/api/catalog')).data.offers.length;
  const atHour = async hour => (await guest('/api/catalog?demo_hour=' + hour)).data.offers;
  const morning = await atHour(9);
  assert.equal(morning.length, 42);
  assert.ok(morning.every(row => row.discount === 0 && row.available === 0 && row.price === row.original));
  const preMarkdown = await atHour(14.5);
  assert.equal(preMarkdown.length, 42);
  assert.ok(preMarkdown.every(row => row.discount === 0 && row.available === 0));
  const at15 = await atHour(15);
  assert.equal(at15.length, 42);
  const disc15 = at15.filter(row => row.discount > 0);
  assert.ok(disc15.length > 0);
  assert.ok(new Set(disc15.map(row => row.discount)).size >= 5, 'Скидки в 15:00 должны быть индивидуальными');
  const evening = await atHour(18.5);
  assert.ok(new Set(evening.filter(row => row.discount > 0).map(row => row.discount)).size >= 8, 'Скидки вечером должны различаться между товарами');
  const late = await atHour(20);
  assert.ok(late.reduce((s, r) => s + r.discount, 0) > evening.reduce((s, r) => s + r.discount, 0));
  assert.equal(await count(), 42);
  assert.equal((await guest('/api/catalog?demo_hour=bad')).data.offers.length, 42);
  const pilot = await fixture(t, { demo:false, catalogPath, token, publicUrl, webhookSecret, adminKey });
  const real = pilot.client();
  assert.deepEqual((await real('/api/catalog?demo_hour=10')).data.offers, (await real('/api/catalog')).data.offers);
});

test('Товар без истории берёт скорость продаж похожих товаров кофейни', async t => {
  const { client } = await fixture(t, { demo:false, catalogPath, token, publicUrl, webhookSecret, adminKey });
  const admin = client({ Authorization:`Bearer ${adminKey}` });
  const pos = client({ Authorization:`Bearer ${posKey}` });
  const samples = Array.from({ length: 5 }, (_, i) => ({ item:'almond', id:`s-${i}`, weekday:0, rain:false, event:false, hours:2, sold:4 }));
  const body = { id:'bakery-sales', shop:'crumb', observedAt:new Date(at).toISOString(), samples };
  assert.equal((await pos('/api/pos/events', { method:'POST', body })).status, 200);
  const { offers } = (await admin('/api/plan')).data;
  assert.equal(offers.find(row => row.id === 'almond').source, 'pos-rate');
  assert.equal(offers.find(row => row.id === 'cinnamon-roll').source, 'category-rate');
  assert.equal(offers.find(row => row.id === 'turkey-ciabatta').source, 'similar');
});

test('Добавление и удаление нового товара через /api/plan сразу обновляет план и витрину', async t => {
  const { client } = await fixture(t);
  const guest = client();
  const created = await guest('/api/plan', {
    method: 'POST',
    body: { action: 'add', shop: 'crumb', name: 'Матча-эклер', category: 'dessert', price: 280, stock: 9, grams: 110 },
  });
  assert.equal(created.status, 201);
  assert.match(created.data.id, /^custom-[a-f0-9]{8}$/);
  const row = created.data.offers.find(o => o.id === created.data.id);
  assert.ok(row && row.shop === 'crumb' && row.source === 'similar' && row.discount > 0 && row.price < 280);
  const morningOffer = (await guest('/api/catalog?demo_hour=10')).data.offers.find(o => o.id === created.data.id);
  assert.ok(morningOffer && morningOffer.discount === 0 && morningOffer.price === 280);
  const eveningOffer = (await guest('/api/catalog?demo_hour=18.5')).data.offers.find(o => o.id === created.data.id);
  assert.ok(eveningOffer && eveningOffer.discount === row.discount && eveningOffer.available > 0);
  assert.equal((await guest('/api/plan', { method: 'POST', body: { action: 'delete', id: 'almond' } })).status, 400);
  const removed = await guest('/api/plan', { method: 'POST', body: { action: 'delete', id: created.data.id } });
  assert.equal(removed.status, 200);
  assert.ok(!removed.data.offers.some(o => o.id === created.data.id));
  assert.ok(!(await guest('/api/catalog')).data.offers.some(o => o.id === created.data.id));
  const pilot = await fixture(t, { demo:false, catalogPath, token, publicUrl, webhookSecret, adminKey });
  assert.equal((await pilot.client()('/api/plan', { method: 'POST', body: { action:'add', shop:'crumb', name:'Тест', category:'bakery', price:200, stock:5 } })).status, 401);
});
