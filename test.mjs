import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { Readable } from 'node:stream';
import { test } from 'node:test';
import { quote, forecast } from './pricing.mjs';
import { createApp } from './server.mjs';
import { verifyInitData } from './telegram.mjs';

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
  const { server, notify } = createApp({ demo:true, dbPath:':memory:', username:'reloopaibot', posKey, clock:() => now, alerts:false,
    callBot:async (method, fields) => { botCalls.push({ method, ...fields }); }, ...options });
  t.after(() => server.emit('close'));
  function client(headers = {}) {
    let cookie = '';
    return (path, send = {}) => new Promise(resolve => {
      const request = Readable.from(send.body ? [Buffer.from(JSON.stringify(send.body))] : []);
      request.url = path;
      request.method = send.method || 'GET';
      request.headers = Object.fromEntries(Object.entries(headers).map(([name,value]) => [name.toLowerCase(),value]));
      if (cookie) request.headers.cookie = cookie;
      if (send.body) request.headers['content-type'] = 'application/json';
      const result = { status:200, headers:{}, headersSent:false,
        setHeader(name,value) { this.headers[name.toLowerCase()] = value; },
        writeHead(status, fields) {
          this.status = status;
          this.headersSent = true;
          for (const [name,value] of Object.entries(fields)) this.setHeader(name,value);
        },
        end(payload) {
          cookie = this.headers['set-cookie']?.split(';')[0] || cookie;
          const text = payload?.toString();
          resolve({ status:this.status, data:this.headers['content-type']?.includes('json') ? JSON.parse(text) : text });
        }
      };
      server.emit('request', request, result);
    });
  }
  return { client, advance:ms => { now += ms; }, notify, botCalls };
}

test('Прогноз и ступени скидок сохраняют нижнюю границу цены', () => {
  const item = { stock:20, reserved:2, price:300, floor:170 };
  const shop = { closing:22 };
  assert.equal(quote(item, shop, { weekday:2, hour:16 }, []).discount,15);
  assert.equal(quote(item, shop, { weekday:2, hour:18.5 }, []).discount,30);
  assert.equal(quote(item, shop, { weekday:2, hour:18.5 }, [], { nearby:5 }).discount,25);
  assert.equal(quote(item, shop, { weekday:2, hour:20.5 }, []).discount,43);
  assert.equal(quote(item, shop, { weekday:2, hour:22 }, []).discount,0);
  const rows = Array.from({length:24},(_,i) => ({ weekday:i%7, rain:i%2, event:false, hours:4, sold:i%2 ? 2 : 8 }));
  const dry = forecast(rows, { weekday:2, rain:false, hours:4 });
  const rainy = forecast(rows, { weekday:2, rain:true, hours:4 });
  assert.equal(dry.source,'model');
  assert.ok(dry.demand > rainy.demand);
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
  assert.match((await buyer('/')).data,/ReLoop AI/);
  assert.match((await admin('/business')).data,/кабинет кофейни/i);
  const { offers } = (await buyer('/api/catalog')).data;
  assert.equal(offers.length,3);
  const offer = offers[0];
  const payload = { item:offer.id, quantity:offer.available, expected:offer.price, requestId:'reserve-test', payment:'demo_sbp' };
  assert.equal((await buyer('/api/orders',{method:'POST',body:{...payload, expected:offer.price-1}})).status,409);
  const reserve = await buyer('/api/orders',{method:'POST',body:payload});
  assert.equal(reserve.status,201);
  assert.equal(reserve.data.state,'demo_paid');
  assert.equal((await buyer('/api/orders',{method:'POST',body:payload})).data.id,reserve.data.id);
  assert.deepEqual((await other('/api/orders')).data,[]);
  assert.equal((await other('/api/orders',{method:'POST',body:payload})).status,409);
  const pickup = { method:'POST',body:{ id:reserve.data.id } };
  assert.equal((await admin('/api/business/pickup',pickup)).status,200);
  assert.equal((await admin('/api/business/pickup',pickup)).status,200);
  assert.equal((await buyer('/api/orders')).data[0].state,'picked_up');
  const report = (await admin('/api/business/dashboard')).data;
  assert.equal(report.totals.revenue,offer.price * offer.available);
  assert.equal(report.totals.grams,offer.grams * offer.available);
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

test('Пилот: защита кабинета, вход через Telegram, POS и уведомления', async t => {
  const { client, notify, botCalls } = await fixture(t, { demo:false, catalogPath:new URL('./catalog.json',import.meta.url), token, publicUrl, webhookSecret, adminKey });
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
  assert.equal((await pos('/api/pos/events',{method:'POST',body:{...event,id:'stale',observedAt:new Date(at-3000).toISOString(),stock:[{ item:'almond',quantity:1 }]}})).data.updated,0);
  assert.equal((await admin('/api/business/dashboard')).data.offers[0].onHand,12);
  assert.equal((await buyer('/api/subscriptions',{method:'PUT',body:{shop:'crumb',threshold:25}})).status,200);
  const webhook = { message:{ chat:{ id:42,type:'private' }, from:{ id:42 }, text:'/start' } };
  assert.equal((await guest('/api/telegram/webhook',{method:'POST',body:webhook})).status,401);
  assert.equal((await bot('/api/telegram/webhook',{method:'POST',body:webhook})).status,200);
  await notify();
  await notify();
  assert.equal(botCalls.length,2);
  assert.match(botCalls[1].text,/Круассан/i);
  await pos('/api/pos/events',{method:'POST',body:{...event,id:'full-price',stock:[],purchases:[{user:'tg:42',day:'2026-11-29'}]}});
  assert.ok(!(await buyer('/api/catalog')).data.offers.some(row => row.shop === 'crumb'));
  assert.ok((await guest('/api/catalog')).data.offers.some(row => row.shop === 'crumb'));
});
