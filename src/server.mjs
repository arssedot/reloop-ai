import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { body, json, staticContent } from './http.mjs';
import { readInsights } from './insights.mjs';
import { posUpdate } from './pos.mjs';
import { ALLERGENS, CATEGORIES, distanceKm } from './pricing.mjs';
import { AppError, bookingList, canSee, flags, idValid, integer, matches, nearbyShops, offersAt, openStore, publicOffer, readProfile, requireValue, transaction } from './store.mjs';
import { botRequest, secretMatches, verifyInitData, webAppButton } from './telegram.mjs';

// Demo only: the client may simulate the shop clock to show how discounts appear during the day.
export function simulatedHour(request, config) {
  if (!config.demo) return undefined;
  // A query parameter survives the public gateways, which forward only a fixed set of headers.
  const raw = new URL(request.url, 'http://localhost').searchParams.get('demo_hour') ?? request.headers['x-demo-hour'];
  if (raw === 'real') return 'real';
  const hour = Number(raw);
  return raw && Number.isFinite(hour) && hour >= 6 && hour <= 22 && Number.isInteger(hour * 2) ? hour : undefined;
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

export function createApp(config) {
  const clock = config.clock || Date.now;
  const callBot = config.callBot || ((method, parameters) => botRequest(config.token, method, parameters));
  const content = staticContent();
  const sampleCatalog = config.demo && !config.catalogPath;
  const catalogPath = sampleCatalog ? new URL('../fixtures/catalog.json', import.meta.url) : config.catalogPath;
  const db = openStore(config.dbPath, { catalogPath });
  const lookup = (id, now, user) => bookingList(db, now, user, id)[0];
  const insights = readInsights();
  const ensureInsights = () => requireValue(insights, 'Результаты обучения пока недоступны', 503);

  async function handle(request, response) {
    const now = clock();
    const { pathname } = new URL(request.url, 'http://localhost');
    const method = request.method;
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Referrer-Policy', 'no-referrer');
    response.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src https://yandex.ru; base-uri 'none'; form-action 'self'; object-src 'none'");
    if ((method === 'GET' || method === 'HEAD') && content.has(pathname)) {
      const { type, data, cache } = content.get(pathname);
      response.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache });
      return response.end(method === 'HEAD' ? undefined : data);
    }
    if (method === 'GET' && pathname === '/healthz') {
      db.prepare('SELECT 1 FROM shop LIMIT 1').get();
      return json(response, { ok: true });
    }
    if (method === 'GET' && (pathname === '/api/insights' || pathname === '/api/demo/business')) {
      ensureInsights();
      return json(response, pathname === '/api/insights' ? insights : insights.bakery);
    }
    if (method === 'GET' && pathname === '/api/plan') {
      requireValue((config.demo && !config.adminKey) ||
        secretMatches(request.headers.authorization, config.adminKey && `Bearer ${config.adminKey}`), 'Введите ключ кабинета', 401);
      const { shops, offers, time, profiles } = offersAt(db, now, config.demo, config.pricingPolicy, simulatedHour(request, config));
      return json(response, { shops, offers, time, profiles, policy:config.pricingPolicy, demo:config.demo });
    }
    if (method === 'POST' && pathname === '/api/plan') {
      requireValue((config.demo && !config.adminKey) ||
        secretMatches(request.headers.authorization, config.adminKey && `Bearer ${config.adminKey}`), 'Введите ключ кабинета', 401);
      const payload = await body(request);
      if (payload.action === 'delete') {
        const id = payload.id;
        requireValue(typeof id === 'string' && /^custom-[a-f0-9]{8}$/.test(id), 'Удалять можно только добавленные вручную товары');
        transaction(db, () => {
          const exists = db.prepare('SELECT 1 FROM item WHERE id=?').get(id);
          requireValue(exists, 'Товар не найден', 404);
          db.prepare('DELETE FROM booking WHERE item=?').run(id);
          db.prepare('DELETE FROM history WHERE item=?').run(id);
          db.prepare('DELETE FROM write_off_history WHERE item=?').run(id);
          db.prepare('DELETE FROM notice WHERE item=?').run(id);
          db.prepare('DELETE FROM item WHERE id=?').run(id);
        });
        const { shops, offers, time, profiles } = offersAt(db, now, config.demo, config.pricingPolicy, simulatedHour(request, config));
        return json(response, { ok: true, shops, offers, time, profiles, policy: config.pricingPolicy, demo: config.demo });
      }
      requireValue(payload.action === undefined || payload.action === 'add', 'Неизвестное действие');
      const { shop, name, category, price, stock, grams = 140, description, allergens = [] } = payload;
      requireValue(idValid(shop) && db.prepare('SELECT 1 FROM shop WHERE id=?').get(shop), 'Выберите кофейню');
      const cleanName = typeof name === 'string' ? name.trim() : '';
      requireValue(cleanName.length > 0 && cleanName.length <= 120, 'Укажите название товара');
      requireValue(CATEGORIES.includes(category), 'Выберите категорию');
      requireValue(integer(price, 1, 100000) && integer(stock, 0, 10000) && integer(grams, 1, 15000), 'Проверьте цену, остаток и вес');
      requireValue(flags(allergens, ALLERGENS), 'Проверьте список аллергенов');
      const customCount = db.prepare("SELECT COUNT(*) AS n FROM item WHERE id LIKE 'custom-%'").get().n;
      requireValue(customCount < 30, 'Достигнут лимит добавленных позиций (30). Удалите ненужные тестовые товары.', 409);
      const cleanDesc = typeof description === 'string' && description.trim()
        ? description.trim().slice(0, 600)
        : category === 'savory' ? 'Сытная позиция собственного приготовления.'
          : category === 'dessert' ? 'Свежий десерт кофейни.' : 'Свежая выпечка кофейни.';
      const id = `custom-${randomBytes(4).toString('hex')}`;
      const floor = Math.ceil(price / 2);
      db.prepare('INSERT INTO item(id,shop,name,category,description,allergens,price,floor,grams,stock,observed,write_off_rate) VALUES (?,?,?,?,?,?,?,?,?,?,?,NULL)')
        .run(id, shop, cleanName, category, cleanDesc, JSON.stringify([...new Set(allergens)]), price, floor, grams, stock, now);
      const { shops, offers, time, profiles } = offersAt(db, now, config.demo, config.pricingPolicy, simulatedHour(request, config));
      return json(response, { id, shops, offers, time, profiles, policy: config.pricingPolicy, demo: config.demo }, 201);
    }
    if (method === 'POST' && pathname === '/api/pos/events') {
      requireValue(secretMatches(request.headers.authorization, config.posKey && `Bearer ${config.posKey}`), 'Требуется ключ POS', 401);
      return json(response, posUpdate(db, await body(request), now));
    }
    if (method === 'POST' && pathname === '/api/telegram/webhook') {
      requireValue(config.token && config.publicUrl && secretMatches(request.headers['x-telegram-bot-api-secret-token'], config.webhookSecret), 'Неверный секрет Telegram', 401);
      const { message } = await body(request);
      const text = message?.text;
      const command = typeof text === 'string' && /^\/(start|help)(?:@\w+)?(?:\s|$)/i.exec(text)?.[1].toLowerCase();
      if (message?.chat?.type === 'private' && Number.isSafeInteger(message.from?.id) && message.from.id > 0 && Number.isSafeInteger(message.chat.id) && command) {
        db.prepare('INSERT OR REPLACE INTO bot_chat VALUES (?,?)').run(`tg:${message.from.id}`, String(message.chat.id));
        const reply = sampleCatalog
          ? 'Откройте демовитрину, выберите товар и количество. Код появится в разделе «Заказы». Это пробная бронь без списания денег и выдачи товара.'
          : command === 'help'
          ? 'Откройте витрину, выберите блюдо и количество. Код для самовывоза появится в разделе «Заказы». При получении покажите код на кассе. Настройки уведомлений находятся в профиле.'
          : 'Найдите выпечку и десерты со скидкой и забронируйте самовывоз.';
        await callBot('sendMessage', { chat_id: message.chat.id, text: reply, reply_markup: { inline_keyboard: [[webAppButton(config.publicUrl)]] } });
      }
      return json(response, { ok: true });
    }
    if (!pathname.startsWith('/api/')) throw new AppError(404, 'Страница не найдена');

    if (pathname.startsWith('/api/business/')) {
      requireValue((config.demo && !config.adminKey) || secretMatches(request.headers.authorization, config.adminKey && `Bearer ${config.adminKey}`), 'Введите ключ кабинета', 401);
      if (method === 'GET' && pathname === '/api/business/dashboard') {
        const { shops, offers, time } = offersAt(db, now, config.demo, config.pricingPolicy, simulatedHour(request, config));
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
        requireValue(typeof id === 'string' && /^[a-f0-9]{12}$/i.test(id), 'Введите 12-значный код брони');
        const code = id.toUpperCase();
        transaction(db, () => {
          const order = db.prepare('SELECT * FROM booking WHERE id=?').get(code);
          requireValue(order, 'Бронь не найдена', 404);
          if (order.state === 'picked_up') return;
          const collectedAt = clock();
          requireValue(['reserved','demo_paid'].includes(order.state) && order.expires > collectedAt, 'Бронь больше не действует', 409);
          const changed = db.prepare('UPDATE item SET stock=stock-?,observed=MAX(observed,?) WHERE id=? AND stock>=?')
            .run(order.quantity, collectedAt, order.item, order.quantity);
          requireValue(changed.changes, 'Уточните фактический остаток перед выдачей', 409);
          db.prepare("UPDATE booking SET state='picked_up' WHERE id=?").run(code);
        });
        return json(response, { ok: true });
      }
      throw new AppError(404, 'Действие не найдено');
    }

    const user = getIdentity(request, response, config, now);
    if (method === 'GET' && pathname === '/api/catalog') {
      const { shops, offers, time } = offersAt(db, now, config.demo, config.pricingPolicy, simulatedHour(request, config));
      const profile = user ? readProfile(db, user) : null;
      const visible = offers.filter(offer => offer.stock > 0 && (!profile || (matches(offer, profile) && canSee(db, user, offer.shop, time.day))));
      return json(response, { shops: shops.map(({ id, name, address, lat, lon, closing }) => ({ id, name, address, lat, lon, closing })), offers: visible.map(publicOffer), profile,
        hour: time.hour, demo: config.demo, notifications: !sampleCatalog && Boolean(config.token && config.publicUrl),
        bot: config.username, city: config.city || 'Нижний Новгород' });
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
      const bookedAt = clock();
      const id = transaction(db, () => {
        const replay = db.prepare('SELECT id,item,quantity,price,payment FROM booking WHERE user=? AND request=?').get(user, requestId);
        if (replay) {
          requireValue(replay.item === item && replay.quantity === quantity && replay.price === expected && replay.payment === payment, 'Этот запрос уже использован', 409);
          return replay.id;
        }
        const { offers, time } = offersAt(db, bookedAt, config.demo, config.pricingPolicy, simulatedHour(request, config));
        const offer = offers.find(row => row.id === item);
        requireValue(offer && offer.discount && offer.surplus >= quantity && canSee(db, user, offer.shop, time.day) && matches(offer, readProfile(db, user)), 'Предложение больше недоступно в таком количестве', 409);
        requireValue(offer.price === expected, 'Цена изменилась. Обновите предложение перед бронью', 409);
        const id = randomBytes(6).toString('hex').toUpperCase();
        const expires = bookedAt + Math.min(45 * 60000, offer.hours * 3600000);
        db.prepare('INSERT INTO booking VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
          .run(id,user,item,quantity,offer.price,offer.original,offer.grams,payment === 'demo_sbp' ? 'demo_paid' : 'reserved',bookedAt,Math.round(expires),requestId,payment);
        return id;
      });
      return json(response, lookup(id, bookedAt, user), 201);
    }
    if (method === 'POST' && pathname === '/api/orders/cancel') {
      const { id } = await body(request);
      requireValue(idValid(id));
      const result = db.prepare(`UPDATE booking SET state='cancelled' WHERE id=? AND user=?
        AND (state='cancelled' OR (state IN ('reserved','demo_paid') AND expires>?))`).run(id, user, clock());
      requireValue(result.changes, 'Бронь больше не действует', 409);
      return json(response, { ok: true });
    }
    throw new AppError(404, 'Действие не найдено');
  }

  let notifying = false;
  async function notify() {
    if (sampleCatalog || notifying) return;
    notifying = true;
    try {
      const { shops, offers, time } = offersAt(db, clock(), config.demo, config.pricingPolicy);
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
  if (!sampleCatalog && config.token && config.publicUrl && config.alerts !== false) {
    const timer = setInterval(() => notify().catch(() => console.error('Проверка подписок временно недоступна')), 60000);
    timer.unref();
    server.on('close', () => clearInterval(timer));
  }
  server.on('close', () => db.close());
  return { server, notify };
}
