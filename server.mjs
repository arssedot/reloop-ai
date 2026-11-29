import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ALLERGENS, CATEGORIES, distanceKm } from './pricing.mjs';
import { AppError, bookingList, canSee, flags, idValid, integer, matches, nearbyShops, offersAt, openStore, publicOffer, readProfile, requireValue, transaction } from './store.mjs';
import { botRequest, secretMatches, verifyInitData, webAppButton } from './telegram.mjs';

const files = new Map([
  ['/', ['index.html','text/html; charset=utf-8']], ['/business', ['business.html','text/html; charset=utf-8']],
  ['/app.js', ['app.js','application/javascript; charset=utf-8']], ['/business.js', ['business.js','application/javascript; charset=utf-8']],
  ['/ui.js', ['ui.js','application/javascript; charset=utf-8']], ['/style.css', ['style.css','text/css; charset=utf-8']],
  ['/food.png', ['food.png','image/png']], ['/brand.png', ['brand.png','image/png']]
]);

function json(response, data, status = 200) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function body(request) {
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

function getIdentity(request, response, config, now) {
  const init = request.headers['x-telegram-init-data'];
  if (init) {
    const user = verifyInitData(init, config.token, now);
    requireValue(user, 'Откройте приложение заново из Telegram', 401);
    return `tg:${user}`;
  }
  if (!config.demo) return null;
  const existing = /(?:^|;\s*)reloop_demo=([a-f0-9]{48})(?:;|$)/.exec(request.headers.cookie || '')?.[1];
  const id = existing || randomBytes(24).toString('hex');
  if (!existing) response.setHeader('Set-Cookie', `reloop_demo=${id}; Path=/; HttpOnly; SameSite=Strict; Max-Age=604800${config.publicUrl ? '; Secure' : ''}`);
  return `demo:${id}`;
}

function posUpdate(db, input, now) {
  const { id, shop, observedAt, stock = [], samples = [], purchases = [], rain, event } = input;
  const observed = Date.parse(observedAt);
  requireValue(idValid(id) && idValid(shop) && Number.isFinite(observed) && observed <= now + 300000 &&
    Array.isArray(stock) && stock.length <= 200 && Array.isArray(samples) && samples.length <= 400 && Array.isArray(purchases) && purchases.length <= 400 &&
    [rain, event].every(value => value === undefined || typeof value === 'boolean'), 'Некорректное событие POS');
  const digest = createHash('sha256').update(JSON.stringify(input)).digest('hex');
  return transaction(db, () => {
    const existing = db.prepare('SELECT digest FROM receipt WHERE event=?').get(id);
    if (existing) {
      requireValue(existing.digest === digest, 'Событие с таким ID уже имеет другое содержимое', 409);
      return { duplicate: true, updated: 0 };
    }
    requireValue(db.prepare('SELECT 1 FROM shop WHERE id=?').get(shop), 'Точка не найдена', 404);
    const itemBelongs = db.prepare('SELECT 1 FROM item WHERE id=? AND shop=?');
    const update = db.prepare('UPDATE item SET stock=?,observed=? WHERE id=? AND shop=? AND observed<?');
    const insert = db.prepare('INSERT OR IGNORE INTO history VALUES (?,?,?,?,?,?,?)');
    let updated = 0;
    for (const row of stock) {
      requireValue(row && idValid(row.item) && integer(row.quantity, 0, 10000) && itemBelongs.get(row.item, shop), 'Некорректная строка остатков');
      updated += update.run(row.quantity, observed, row.item, shop, observed).changes;
    }
    for (const row of samples) {
      requireValue(row && idValid(row.item) && idValid(row.id) && itemBelongs.get(row.item, shop) && integer(row.weekday, 0, 6) &&
        typeof row.rain === 'boolean' && typeof row.event === 'boolean' && Number.isFinite(row.hours) && row.hours > 0 && row.hours <= 8 && integer(row.sold, 0, 10000), 'Некорректная строка истории');
      insert.run(row.item, row.id, row.weekday, Number(row.rain), Number(row.event), row.hours, row.sold);
    }
    const purchase = db.prepare('INSERT OR IGNORE INTO full_price VALUES (?,?,?)');
    for (const row of purchases) {
      requireValue(row && typeof row.user === 'string' && /^tg:[1-9]\d{0,15}$/.test(row.user) && typeof row.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(row.day), 'Некорректная запись покупки');
      purchase.run(row.user, shop, row.day);
    }
    if (rain !== undefined || event !== undefined) {
      db.prepare('UPDATE shop SET rain=COALESCE(?,rain),event=COALESCE(?,event),observed=? WHERE id=? AND observed<?')
        .run(rain === undefined ? null : Number(rain), event === undefined ? null : Number(event), observed, shop, observed);
    }
    db.prepare('INSERT INTO receipt VALUES (?,?)').run(id,digest);
    return { duplicate: false, updated };
  });
}

export function createApp(config) {
  const db = openStore(config.dbPath, config);
  const clock = config.clock || Date.now;
  const callBot = config.callBot || ((method, parameters) => botRequest(config.token, method, parameters));
  const content = new Map([...files].map(([route, [name,type]]) => [route, { type, data: readFileSync(new URL(name, import.meta.url)) }]));
  const lookup = (id, now, user) => bookingList(db, now, user, id)[0];

  async function handle(request, response) {
    const now = clock();
    const { pathname } = new URL(request.url, 'http://localhost');
    const method = request.method;
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; object-src 'none'");
    if ((method === 'GET' || method === 'HEAD') && content.has(pathname)) {
      const { type, data } = content.get(pathname);
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': type.startsWith('image/') ? 'public, max-age=3600' : 'no-cache' });
      return response.end(method === 'HEAD' ? undefined : data);
    }
    if (method === 'GET' && pathname === '/healthz') return json(response, { ok: true });
    if (method === 'POST' && pathname === '/api/pos/events') {
      requireValue(secretMatches(request.headers.authorization, config.posKey && `Bearer ${config.posKey}`), 'Требуется ключ POS', 401);
      return json(response, posUpdate(db, await body(request), now));
    }
    if (method === 'POST' && pathname === '/api/telegram/webhook') {
      requireValue(config.token && config.publicUrl && secretMatches(request.headers['x-telegram-bot-api-secret-token'], config.webhookSecret), 'Неверный секрет Telegram', 401);
      const { message } = await body(request);
      const text = message?.text;
      if (message?.chat?.type === 'private' && Number.isSafeInteger(message.from?.id) && Number.isSafeInteger(message.chat.id) && typeof text === 'string' && /^\/(start|help)(?:@\w+)?(?:\s|$)/i.test(text)) {
        db.prepare('INSERT OR REPLACE INTO bot_chat VALUES (?,?)').run(`tg:${message.from.id}`, String(message.chat.id));
        await callBot('sendMessage', { chat_id: message.chat.id, text: 'Найдите выпечку и десерты со скидкой и забронируйте самовывоз.', reply_markup: { inline_keyboard: [[webAppButton(config.publicUrl)]] } });
      }
      return json(response, { ok: true });
    }
    if (!pathname.startsWith('/api/')) throw new AppError(404, 'Страница не найдена');

    if (pathname.startsWith('/api/business/')) {
      requireValue((config.demo && !config.adminKey) || secretMatches(request.headers.authorization, config.adminKey && `Bearer ${config.adminKey}`), 'Введите ключ кабинета', 401);
      if (method === 'GET' && pathname === '/api/business/dashboard') {
        const { shops, offers, time } = offersAt(db, now, config.demo);
        const totals = db.prepare("SELECT COALESCE(SUM(price*quantity),0) AS revenue,COALESCE(SUM(grams*quantity),0) AS grams,COALESCE(SUM(quantity),0) AS units FROM booking WHERE state='picked_up'").get();
        return json(response, { shops, offers, time, totals, orders: bookingList(db, now), demo: config.demo });
      }
      if (method === 'POST' && pathname === '/api/business/stock') {
        const { item, quantity } = await body(request);
        requireValue(idValid(item) && integer(quantity, 0, 10000));
        const updated = db.prepare('UPDATE item SET stock=?,observed=MAX(observed,?) WHERE id=?').run(quantity, now, item);
        requireValue(updated.changes, 'Товар не найден', 404);
        return json(response, { ok: true });
      }
      if (method === 'POST' && pathname === '/api/business/pickup') {
        const { id } = await body(request);
        requireValue(idValid(id));
        transaction(db, () => {
          const order = db.prepare('SELECT * FROM booking WHERE id=?').get(id);
          requireValue(order, 'Бронь не найдена', 404);
          if (order.state === 'picked_up') return;
          requireValue(['reserved','demo_paid'].includes(order.state) && order.expires > now, 'Бронь больше не действует', 409);
          const changed = db.prepare('UPDATE item SET stock=stock-? WHERE id=? AND stock>=?').run(order.quantity, order.item, order.quantity);
          requireValue(changed.changes, 'Уточните фактический остаток перед выдачей', 409);
          db.prepare("UPDATE booking SET state='picked_up' WHERE id=?").run(id);
        });
        return json(response, { ok: true });
      }
      throw new AppError(404, 'Действие не найдено');
    }

    const user = getIdentity(request, response, config, now);
    if (method === 'GET' && pathname === '/api/catalog') {
      const { shops, offers, time } = offersAt(db, now, config.demo);
      const profile = user ? readProfile(db, user) : null;
      const visible = offers.filter(offer => offer.discount > 0 && (!profile || (matches(offer, profile) && canSee(db, user, offer.shop, time.day))));
      return json(response, { shops: shops.map(({ id, name, address, lat, lon, closing }) => ({ id, name, address, lat, lon, closing })), offers: visible.map(publicOffer), profile,
        demo: config.demo, bot: config.username, city: config.city || 'Нижний Новгород' });
    }
    requireValue(user, 'Откройте витрину через Telegram, чтобы продолжить', 401);
    if (method === 'GET' && pathname === '/api/orders') return json(response, bookingList(db, now, user));
    if (method === 'PUT' && pathname === '/api/profile') {
      const { allergens, categories } = await body(request);
      requireValue(flags(allergens, ALLERGENS) && flags(categories, CATEGORIES));
      db.prepare('INSERT INTO profile(user,allergens,categories) VALUES (?,?,?) ON CONFLICT(user) DO UPDATE SET allergens=excluded.allergens,categories=excluded.categories')
        .run(user, JSON.stringify([...new Set(allergens)]), JSON.stringify([...new Set(categories)]));
      return json(response, readProfile(db, user));
    }
    if (method === 'POST' && pathname === '/api/nearby') {
      const { lat, lon } = await body(request);
      requireValue(Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180);
      const shops = db.prepare('SELECT id,lat,lon FROM shop').all();
      db.prepare('INSERT INTO profile(user,nearby,seen) VALUES (?,?,?) ON CONFLICT(user) DO UPDATE SET nearby=excluded.nearby,seen=excluded.seen')
        .run(user, JSON.stringify(nearbyShops(shops, { lat, lon })), now);
      return json(response, Object.fromEntries(shops.map(shop => [shop.id, distanceKm(shop, { lat, lon })])));
    }
    if (method === 'PUT' && pathname === '/api/subscriptions') {
      const { shop, threshold } = await body(request);
      requireValue(idValid(shop) && (threshold === null || integer(threshold, 15, 50)));
      requireValue(db.prepare('SELECT 1 FROM shop WHERE id=?').get(shop), 'Точка не найдена', 404);
      const subscriptions = readProfile(db, user).subscriptions;
      if (threshold === null) db.prepare('DELETE FROM subscription WHERE user=? AND shop=?').run(user, shop);
      else {
        requireValue(subscriptions.length < 5 || subscriptions.some(row => row.shop === shop), 'Можно выбрать до пяти точек');
        db.prepare('INSERT OR REPLACE INTO subscription VALUES (?,?,?)').run(user,shop,threshold);
      }
      return json(response, readProfile(db, user));
    }
    if (method === 'POST' && pathname === '/api/orders') {
      const { item, quantity, requestId, expected, payment } = await body(request);
      requireValue(idValid(item) && idValid(requestId) && integer(quantity, 1, 10) && integer(expected, 1, 100000) &&
        (payment === 'pickup' || (config.demo && payment === 'demo_sbp')));
      const id = transaction(db, () => {
        const replay = db.prepare('SELECT id,item,quantity,price,payment FROM booking WHERE user=? AND request=?').get(user, requestId);
        if (replay) {
          requireValue(replay.item === item && replay.quantity === quantity && replay.price === expected && replay.payment === payment, 'Этот запрос уже использован', 409);
          return replay.id;
        }
        const { offers, time } = offersAt(db, now, config.demo);
        const offer = offers.find(row => row.id === item);
        requireValue(offer && offer.discount && offer.surplus >= quantity && canSee(db, user, offer.shop, time.day) && matches(offer, readProfile(db, user)), 'Предложение больше недоступно в таком количестве', 409);
        requireValue(offer.price === expected, 'Цена изменилась. Обновите предложение перед бронью', 409);
        const id = randomBytes(6).toString('hex').toUpperCase();
        const expires = now + Math.min(45 * 60000, offer.hours * 3600000);
        db.prepare('INSERT INTO booking VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(id,user,item,quantity,offer.price,offer.original,offer.grams,payment === 'demo_sbp' ? 'demo_paid' : 'reserved',now,Math.round(expires),requestId,payment);
        return id;
      });
      return json(response, lookup(id, now, user), 201);
    }
    if (method === 'POST' && pathname === '/api/orders/cancel') {
      const { id } = await body(request);
      requireValue(idValid(id));
      const result = db.prepare("UPDATE booking SET state='cancelled' WHERE id=? AND user=? AND state IN ('reserved','demo_paid','cancelled') AND expires>?").run(id,user,now);
      requireValue(result.changes, 'Бронь больше не действует', 409);
      return json(response, { ok: true });
    }
    throw new AppError(404, 'Действие не найдено');
  }

  let notifying = false;
  async function notify() {
    if (notifying) return;
    notifying = true;
    try {
      const { shops, offers, time } = offersAt(db, clock(), config.demo);
      const entries = db.prepare(`SELECT s.*, c.chat FROM subscription s JOIN bot_chat c ON s.user=c.user
        ORDER BY s.shop,s.user`).all();
      for (const entry of entries) {
        if (!canSee(db, entry.user, entry.shop, time.day)) continue;
        const profile = readProfile(db, entry.user);
        const shop = shops.find(row => row.id === entry.shop);
        for (const offer of offers) {
          if (offer.shop !== entry.shop || offer.discount < entry.threshold || !matches(offer, profile) || db.prepare('SELECT 1 FROM notice WHERE user=? AND item=? AND day=?').get(entry.user,offer.id,time.day)) continue;
          try {
            await callBot('sendMessage', { chat_id: entry.chat, text: `${shop.name} · ${offer.name}\n${offer.price} ₽ (−${offer.discount}%)`, reply_markup: { inline_keyboard: [[webAppButton(config.publicUrl)]] } });
            db.prepare('INSERT OR IGNORE INTO notice VALUES (?,?,?)').run(entry.user,offer.id,time.day);
          } catch { /* Retry on the next scheduled check. */ }
        }
      }
    } finally { notifying = false; }
  }

  const server = createServer((request, response) => {
    handle(request, response).catch(error => {
      if (error instanceof AppError) return json(response, { error: error.message }, error.status);
      console.error('Ошибка обработки запроса', error.code || error.name);
      if (!response.headersSent) json(response, { error: 'Сервис временно недоступен' }, 500);
      else response.end();
    });
  });
  if (config.token && config.publicUrl && config.alerts !== false) {
    const timer = setInterval(() => notify().catch(() => console.error('Проверка подписок временно недоступна')), 60000);
    timer.unref();
    server.on('close', () => clearInterval(timer));
  }
  server.on('close', () => db.close());
  return { server, notify };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const env = process.env;
  const config = { demo: env.DEMO_MODE !== '0', dbPath: env.DB_PATH === ':memory:' ? env.DB_PATH : resolve(env.DB_PATH || 'data/reloop.sqlite'), catalogPath: env.CATALOG_FILE || undefined,
    token: env.TELEGRAM_BOT_TOKEN, webhookSecret: env.TELEGRAM_WEBHOOK_SECRET, publicUrl: env.PUBLIC_URL, adminKey: env.ADMIN_KEY, posKey: env.POS_KEY,
    username: env.TELEGRAM_BOT_USERNAME || 'reloopaibot', city: env.CITY };
  if (!config.demo && (!config.token || !/^[\w-]{24,256}$/.test(config.webhookSecret || '') || !config.adminKey || config.adminKey.length < 24 ||
    (config.posKey && config.posKey.length < 24) || !config.publicUrl || !/^https:\/\//.test(config.publicUrl))) {
    console.error('Для пилота нужны токен Telegram, секрет вебхука, ADMIN_KEY и публичный HTTPS-адрес. Длина ключей от 24 символов.');
    process.exit(1);
  }
  const host = env.HOST || '127.0.0.1';
  const port = Number(env.PORT || 3000);
  const { server } = createApp(config);
  server.listen(port, host, () => console.log(`ReLoop AI · http://${host}:${port} · ${config.demo ? 'демо' : 'пилот'}`));
}
