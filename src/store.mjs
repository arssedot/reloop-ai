import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { ALLERGENS, CATEGORIES, distanceKm, fitWriteOff, moscowTime, quote, salesRate, similarDemand } from './pricing.mjs';
import demand from '../fixtures/demand.json' with { type: 'json' };

export class AppError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function requireValue(condition, message = 'Проверьте параметры запроса', status = 400) {
  if (!condition) throw new AppError(status, message);
}

export const integer = (value, min, max) => Number.isSafeInteger(value) && value >= min && value <= max;
export const idValid = value => typeof value === 'string' && /^[\w-]{1,60}$/.test(value);
export const textValid = (value, max) => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
export const flags = (value, choices) => Array.isArray(value) && value.length <= choices.length && value.every(v => choices.includes(v));

function catalogRows({ shops, items }) {
  requireValue(Array.isArray(shops) && Array.isArray(items), 'Нужны массивы shops и items');
  for (const shop of shops) {
    requireValue(shop && idValid(shop.id) && textValid(shop.name, 80) && textValid(shop.address, 150) &&
      Number.isFinite(shop.lat) && Math.abs(shop.lat) <= 90 && Number.isFinite(shop.lon) && Math.abs(shop.lon) <= 180 && integer(shop.closing, 16, 24), 'Некорректная карточка точки');
  }
  for (const item of items) {
    requireValue(item && idValid(item.id) && idValid(item.shop) && textValid(item.name, 120) && textValid(item.description, 600) &&
      CATEGORIES.includes(item.category) && flags(item.allergens, ALLERGENS) && integer(item.price, 1, 100000) &&
      integer(item.floor ?? Math.ceil(item.price / 2), 1, item.price) && integer(item.grams, 1, 15000) && integer(item.stock, 0, 10000) &&
      (item.demoWriteOffRate === undefined || (Number.isFinite(item.demoWriteOffRate) && item.demoWriteOffRate >= 0 && item.demoWriteOffRate <= 1)), 'Некорректная карточка товара');
  }
  return { shops, items };
}

const oldSamples = Array.from({ length: 56 }, (_, index) => `'demo-${index}'`).join(',');
const oldWriteOffs = Array.from({ length: 56 }, (_, index) => `'demo-write-off-${index}'`).join(',');

export function openStore(path, { catalogPath } = {}) {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS shop(id TEXT PRIMARY KEY, name TEXT NOT NULL, address TEXT NOT NULL, lat REAL NOT NULL, lon REAL NOT NULL, closing INTEGER NOT NULL, rain INTEGER NOT NULL DEFAULT 0, event INTEGER NOT NULL DEFAULT 0, observed INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS item(id TEXT PRIMARY KEY, shop TEXT NOT NULL REFERENCES shop(id), name TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, allergens TEXT NOT NULL, price INTEGER NOT NULL, floor INTEGER NOT NULL, grams INTEGER NOT NULL, stock INTEGER NOT NULL, observed INTEGER NOT NULL DEFAULT 0, write_off_rate REAL);
    CREATE TABLE IF NOT EXISTS history(item TEXT NOT NULL REFERENCES item(id), sample TEXT NOT NULL, weekday INTEGER NOT NULL, rain INTEGER NOT NULL, event INTEGER NOT NULL, hours REAL NOT NULL, sold INTEGER NOT NULL, PRIMARY KEY(item,sample));
    CREATE TABLE IF NOT EXISTS write_off_history(item TEXT NOT NULL REFERENCES item(id), sample TEXT NOT NULL, weekday INTEGER NOT NULL, rain INTEGER NOT NULL, event INTEGER NOT NULL, hours REAL NOT NULL, available INTEGER NOT NULL, quantity INTEGER NOT NULL, PRIMARY KEY(item,sample));
    CREATE TABLE IF NOT EXISTS profile(user TEXT PRIMARY KEY, allergens TEXT NOT NULL DEFAULT '[]', categories TEXT NOT NULL DEFAULT '[]', nearby TEXT NOT NULL DEFAULT '[]', seen INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS subscription(user TEXT NOT NULL, shop TEXT NOT NULL REFERENCES shop(id), threshold INTEGER NOT NULL, PRIMARY KEY(user,shop));
    CREATE TABLE IF NOT EXISTS bot_chat(user TEXT PRIMARY KEY, chat TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS notice(user TEXT NOT NULL, item TEXT NOT NULL, day TEXT NOT NULL, PRIMARY KEY(user,item,day));
    CREATE TABLE IF NOT EXISTS full_price(user TEXT NOT NULL, shop TEXT NOT NULL REFERENCES shop(id), day TEXT NOT NULL, PRIMARY KEY(user,shop,day));
    CREATE TABLE IF NOT EXISTS receipt(event TEXT PRIMARY KEY, digest TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS booking(id TEXT PRIMARY KEY, user TEXT NOT NULL, item TEXT NOT NULL REFERENCES item(id), quantity INTEGER NOT NULL, price INTEGER NOT NULL, original INTEGER NOT NULL, grams INTEGER NOT NULL, state TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, request TEXT NOT NULL, payment TEXT NOT NULL, UNIQUE(user,request));
    CREATE INDEX IF NOT EXISTS booking_item ON booking(item,state,expires);
    CREATE INDEX IF NOT EXISTS booking_user ON booking(user,created);
  `);
  if (!db.prepare('PRAGMA table_info(item)').all().some(column => column.name === 'write_off_rate')) {
    db.exec('ALTER TABLE item ADD COLUMN write_off_rate REAL');
  }
  if (catalogPath) {
    const { shops, items } = catalogRows(JSON.parse(readFileSync(catalogPath, 'utf8')));
    transaction(db, () => {
      const addShop = db.prepare('INSERT INTO shop(id,name,address,lat,lon,closing) VALUES (?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,address=excluded.address,lat=excluded.lat,lon=excluded.lon,closing=excluded.closing');
      const addItem = db.prepare('INSERT INTO item(id,shop,name,category,description,allergens,price,floor,grams,stock,write_off_rate) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET write_off_rate=excluded.write_off_rate,name=excluded.name,category=excluded.category,description=excluded.description,allergens=excluded.allergens,price=excluded.price,floor=excluded.floor,grams=excluded.grams');
      for (const s of shops) addShop.run(s.id, s.name, s.address, s.lat, s.lon, s.closing);
      for (const item of items) {
        const exists = db.prepare('SELECT shop FROM item WHERE id=?').get(item.id);
        requireValue(!exists || exists.shop === item.shop, `Товар ${item.id} уже привязан к другой точке`);
        addItem.run(item.id, item.shop, item.name, item.category, item.description, JSON.stringify(item.allergens), item.price, item.floor ?? Math.ceil(item.price / 2), item.grams, item.stock, item.demoWriteOffRate ?? null);
      }
    });
  }
  return db;
}

export function transaction(db, action) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = action();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export function readProfile(db, user) {
  const row = db.prepare('SELECT allergens,categories FROM profile WHERE user=?').get(user);
  return { allergens: JSON.parse(row?.allergens || '[]'), categories: JSON.parse(row?.categories || '[]'), subscriptions: db.prepare('SELECT shop,threshold FROM subscription WHERE user=? ORDER BY shop').all(user) };
}

export function matches(offer, profile) {
  return (!profile.categories.length || profile.categories.includes(offer.category)) && offer.allergens.every(a => !profile.allergens.includes(a));
}

// Until a product has its own write-off history, use the rate the venue recorded for it in the catalog.
const priorWriteOff = (fitted, prior) => context => {
  const risk = fitted(context);
  return risk.rate === null && prior !== null && prior !== undefined ? { rate: prior, samples: risk.samples } : risk;
};

export function offersAt(db, now, demo, policy, simHour) {
  const time = moscowTime(now);
  const profiles = { weekday:time.weekday, families:demand.families, catboost:demand.catboost, lightgbm:demand.lightgbm };
  if (demo && simHour !== 'real') time.hour = simHour ?? 18.5;
  const shoppers = db.prepare('SELECT nearby FROM profile WHERE seen>?').all(now - 1800000);
  const nearCounts = new Map();
  for (const row of shoppers) for (const id of JSON.parse(row.nearby)) nearCounts.set(id, (nearCounts.get(id) || 0) + 1);
  const shops = db.prepare('SELECT * FROM shop ORDER BY rowid').all();
  const byId = new Map(shops.map(shop => [shop.id, shop]));
  const items = db.prepare(`SELECT i.*, COALESCE(SUM(b.quantity),0) AS reserved FROM item i
    LEFT JOIN booking b ON b.item=i.id AND b.state IN ('reserved','demo_paid') AND b.expires>? GROUP BY i.id ORDER BY i.rowid`).all(now);
  const history = db.prepare(`SELECT hours,sold FROM history WHERE item=? AND sample NOT IN (${oldSamples}) ORDER BY rowid DESC LIMIT 180`);
  const writeOffs = db.prepare(`SELECT weekday,rain,event,hours,available,quantity FROM write_off_history WHERE item=? AND sample NOT IN (${oldWriteOffs}) ORDER BY rowid DESC LIMIT 180`);
  // Items without their own sales history borrow the sales rate of same-category items
  // in the same shop, then of the same category anywhere, before falling back to the trained model.
  const MIN_POOL = 4; // too few samples are noise, keep using the trained model
  const poolSql = (table, columns) => `SELECT ${columns} FROM ${table} h JOIN item i ON i.id=h.item WHERE i.category=? AND h.item<>? AND (? IS NULL OR i.shop=?) AND h.sample NOT IN (${table === 'history' ? oldSamples : oldWriteOffs}) ORDER BY h.rowid DESC LIMIT 180`;
  const poolHistory = db.prepare(poolSql('history', 'h.hours,h.sold'));
  const withPool = (own, pool, item) => own.length ? { rows: own, pooled: false }
    : (rows => rows.length >= MIN_POOL ? { rows, pooled: true } : { rows: [], pooled: false })((() => {
      const local = pool.all(item.category, item.id, item.shop, item.shop);
      return local.length >= MIN_POOL ? local : pool.all(item.category, item.id, null, null);
    })());
  const offers = items.map(item => {
    const shop = byId.get(item.shop);
    const signals = { ...policy, rain: shop.rain, event: shop.event, nearby: nearCounts.get(shop.id) || 0, writeOff: priorWriteOff(fitWriteOff(writeOffs.all(item.id)), demo ? item.write_off_rate : null) };
    const own = withPool(history.all(item.id), poolHistory, item);
    const sales = own.rows.reduce((total, row) =>
      ({ hours: total.hours + row.hours, sold: total.sold + row.sold }), { hours:0, sold:0 });
    const localRate = salesRate([sales]);
    const predict = context => {
      const local = localRate(context);
      if (local.demand === null) return similarDemand(item, profiles, context.hours);
      return own.pooled ? { ...local, source: 'category-rate' } : local;
    };
    const estimate = quote(item, shop, time, predict, signals);
    const firstDiscountHour = Math.max(policy?.discountStart ?? 15, 15, shop.closing - (policy?.discountWindow ?? 7));
    const ladderHours = [...new Set([firstDiscountHour, firstDiscountHour + 1.5, shop.closing - 3.5, shop.closing - 1.5, shop.closing - 0.5])]
      .filter(hour => hour >= firstDiscountHour && hour < shop.closing)
      .sort((a, b) => a - b);
    const ladder = ladderHours.map(hour => ({ hour, ...quote(item, shop, { ...time, hour }, predict, signals) }));
    return { id: item.id, name: item.name, category: item.category, description: item.description, allergens: JSON.parse(item.allergens), grams: item.grams,
      original: item.price, shop: shop.id, ...estimate, onHand: item.stock, reserved: item.reserved, floor: item.floor, ladder,
      busy: signals.nearby >= 5, sales };
  });
  return { shops, offers, time, profiles };
}

export function canSee(db, user, shop, day) {
  return !db.prepare('SELECT 1 FROM full_price WHERE user=? AND shop=? AND day=?').get(user, shop, day);
}

// Every product is listed. Only the surplus predicted for the rest of the day is offered at a discount.
export function publicOffer({ id, name, category, description, allergens, grams, original, shop, discount, price, surplus, stock }) {
  return { id, name, category, description, allergens, grams, original, shop, discount, price, stock, available: discount ? surplus : 0 };
}

export function nearbyShops(shops, coords) {
  return shops.filter(s => distanceKm(s, coords) <= 0.5).map(s => s.id);
}

export function bookingList(db, now, user, id) {
  const clauses = [];
  const values = [now];
  if (user) { clauses.push('b.user=?'); values.push(user); }
  if (id) { clauses.push('b.id=?'); values.push(id); }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  return db.prepare(`SELECT b.id,b.quantity,b.price,b.original,b.grams,b.created,b.expires,
    CASE WHEN b.state IN ('reserved','demo_paid') AND b.expires<=? THEN 'expired' ELSE b.state END AS state,
    i.name,s.name AS shop,s.address FROM booking b JOIN item i ON i.id=b.item JOIN shop s ON s.id=i.shop
    ${where} ORDER BY b.created DESC LIMIT 100`).all(...values);
}
