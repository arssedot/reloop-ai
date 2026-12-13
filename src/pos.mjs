import { createHash } from 'node:crypto';
import { idValid, integer, requireValue, transaction } from './store.mjs';

function canonicalJson(value, depth = 0) {
  requireValue(depth <= 10, 'Слишком глубокая вложенность события POS');
  if (Array.isArray(value)) return `[${value.map(entry => canonicalJson(entry, depth + 1)).join(',')}]`;
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  const fields = Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key], depth + 1)}`);
  return `{${fields.join(',')}}`;
}

function calendarDay(day) {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const date = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

export function posUpdate(db, input, now) {
  const { id, shop, observedAt, stock = [], samples = [], writeOffs = [], purchases = [], rain, event } = input;
  const isoTime = typeof observedAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(observedAt);
  const observed = isoTime ? Date.parse(observedAt) : NaN;
  requireValue(idValid(id) && idValid(shop) && isoTime && calendarDay(observedAt.slice(0, 10)) && Number.isFinite(observed) && observed <= now + 300000 &&
    Array.isArray(stock) && stock.length <= 200 && Array.isArray(samples) && samples.length <= 400 &&
    Array.isArray(writeOffs) && writeOffs.length <= 400 && Array.isArray(purchases) && purchases.length <= 400 &&
    [rain, event].every(value => value === undefined || typeof value === 'boolean'), 'Некорректное событие POS');
  // V1 receipts hashed the parsed payload in its original property order.
  const hash = text => createHash('sha256').update(text).digest('hex');
  const digest = `v2:${hash(canonicalJson(input))}`;
  return transaction(db, () => {
    const existing = db.prepare('SELECT digest FROM receipt WHERE event=?').get(id);
    if (existing) {
      if (existing.digest !== digest) {
        requireValue(existing.digest === hash(JSON.stringify(input)), 'Событие с таким ID уже имеет другое содержимое', 409);
        db.prepare('UPDATE receipt SET digest=? WHERE event=?').run(digest, id);
      }
      return { duplicate: true, updated: 0 };
    }
    requireValue(db.prepare('SELECT 1 FROM shop WHERE id=?').get(shop), 'Точка не найдена', 404);
    const itemBelongs = db.prepare('SELECT 1 FROM item WHERE id=? AND shop=?');
    const update = db.prepare('UPDATE item SET stock=?,observed=? WHERE id=? AND shop=? AND observed<?');
    const insert = db.prepare('INSERT OR IGNORE INTO history VALUES (?,?,?,?,?,?,?)');
    let updated = 0;
    const seen = new Set();
    for (const row of stock) {
      requireValue(row && idValid(row.item) && integer(row.quantity, 0, 10000) && itemBelongs.get(row.item, shop), 'Некорректная строка остатков');
      requireValue(!seen.has(row.item), 'Товар указан в остатках дважды');
      seen.add(row.item);
      updated += update.run(row.quantity, observed, row.item, shop, observed).changes;
    }
    for (const row of samples) {
      requireValue(row && idValid(row.item) && idValid(row.id) && itemBelongs.get(row.item, shop) && integer(row.weekday, 0, 6) &&
        typeof row.rain === 'boolean' && typeof row.event === 'boolean' && Number.isFinite(row.hours) && row.hours > 0 && row.hours <= 8 && integer(row.sold, 0, 10000), 'Некорректная строка истории');
      insert.run(row.item, row.id, row.weekday, Number(row.rain), Number(row.event), row.hours, row.sold);
    }
    if (writeOffs.length) {
      const addWriteOff = db.prepare('INSERT INTO write_off_history VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(item,sample) DO NOTHING');
      const findWriteOff = db.prepare('SELECT weekday,rain,event,hours,available,quantity FROM write_off_history WHERE item=? AND sample=?');
      for (const row of writeOffs) {
        requireValue(row && idValid(row.item) && idValid(row.id) && itemBelongs.get(row.item, shop) && integer(row.weekday, 0, 6) &&
          typeof row.rain === 'boolean' && typeof row.event === 'boolean' && Number.isFinite(row.hours) && row.hours > 0 && row.hours <= 8 &&
          integer(row.available, 1, 10000) && integer(row.quantity, 0, row.available), 'Некорректная строка списаний');
        const values = [row.weekday, Number(row.rain), Number(row.event), row.hours, row.available, row.quantity];
        if (!addWriteOff.run(row.item, row.id, ...values).changes) {
          const previous = findWriteOff.get(row.item, row.id);
          requireValue(Object.values(previous).every((value, index) => value === values[index]), 'Наблюдение с таким ID уже имеет другое содержимое', 409);
        }
      }
    }
    const purchase = db.prepare('INSERT OR IGNORE INTO full_price VALUES (?,?,?)');
    for (const row of purchases) {
      requireValue(row && typeof row.user === 'string' && /^tg:[1-9]\d{0,15}$/.test(row.user) && calendarDay(row.day), 'Некорректная запись покупки');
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
