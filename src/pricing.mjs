export const ALLERGENS = ['gluten', 'milk', 'eggs', 'nuts', 'fish', 'soy', 'sesame'];
export const CATEGORIES = ['bakery', 'savory', 'dessert'];

export function moscowTime(now) {
  const local = new Date(now + 3 * 3600000);
  const elapsed = local.getTime() - Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  return { day: local.toISOString().slice(0, 10), weekday: local.getUTCDay(), hour: elapsed / 3600000 };
}

const weekend = weekday => weekday === 0 || weekday === 6;

// Numeric features only. The training exporter also saves native predictions for parity tests.
export function scoreTrees({ catboost, lightgbm }, features) {
  let cat = 0, light = 0;
  for (const [splits, leaves] of catboost.trees) {
    let index = 0;
    for (const [bit, [feature, threshold]] of splits.entries()) {
      if (features[feature] > threshold) index |= 1 << bit;
    }
    cat += leaves[index];
  }
  for (let tree of lightgbm) {
    while (Array.isArray(tree)) tree = tree[features[tree[0]] <= tree[1] ? 2 : 3];
    light += tree;
  }
  return [cat * catboost.scale + catboost.bias, light];
}

// Maps any new product to the closest family the demand model was trained on.
export function demandFamily({ category, name = '' }) {
  if (category === 'bakery') {
    if (/круассан|круасан|слойк|croissant|danish|pain au/i.test(name)) return /шоколад|chocolat/i.test(name) ? 'chocolate' : 'croissant';
    if (/шоколад|chocolat/i.test(name)) return 'chocolate';
  }
  if (category === 'dessert' && /тарт|корзинк|пирог|tart|pie/i.test(name)) return 'tart';
  return CATEGORIES.includes(category) ? category : 'bakery';
}

export function similarDemand(item, profiles, hours) {
  const family = demandFamily(item);
  if (hours <= 0) return { demand:0, source:'similar' };
  const slot = Math.min(28, Math.ceil(hours * 2));
  const features = [slot, profiles.weekday, ...profiles.families.map(group => Number(group === family))];
  const [cat, light] = scoreTrees(profiles, features).map(value => Math.max(0, Math.expm1(value)));
  return { demand: Math.round((cat + light) / 2), source: 'similar' };
}

export function salesRate(history) {
  const { sold, hours } = history.reduce((total, row) => ({
    sold: total.sold + row.sold, hours: total.hours + row.hours,
  }), { sold: 0, hours: 0 });
  return ({ hours: remaining }) => ({
    demand: hours ? Math.round((sold / hours) * Math.max(0, remaining)) : null,
    source: hours ? 'pos-rate' : 'stock-only',
  });
}

export function fitWriteOff(history) {
  const samples = history.length;
  if (samples < 4) return () => ({ rate: null, samples });
  return ({ weekday, rain, event, hours }) => {
    // Smooth small effective samples with eight portions without write-offs.
    let available = 8;
    let writtenOff = 0;
    for (const [index, row] of history.entries()) {
      const recency = 0.5 ** (index / 30);
      const horizon = 1 / (1 + Math.abs(row.hours - hours));
      const sameDayType = weekend(row.weekday) === weekend(weekday) ? 1 : 0.5;
      const sameRain = Boolean(row.rain) === Boolean(rain) ? 1 : 0.75;
      const sameEvent = Boolean(row.event) === Boolean(event) ? 1 : 0.75;
      const weight = recency * horizon * sameDayType * sameRain * sameEvent;
      available += weight * row.available;
      writtenOff += weight * row.quantity;
    }
    return { rate: writtenOff / available, samples };
  };
}

// Discounts never start before this hour, whatever the configuration says.
export const MIN_DISCOUNT_HOUR = 15;

export function quote(item, shop, time, predict, { writeOff, discountStart = MIN_DISCOUNT_HOUR, discountWindow = 6, ...signals } = {}) {
  const hours = Math.max(0, shop.closing - time.hour);
  const context = { ...signals, weekday: time.weekday, hours };
  const { demand, source } = predict(context);
  const stock = Math.max(0, item.stock - item.reserved);
  const surplus = Math.max(0, stock - (demand ?? 0));
  const risk = writeOff?.(context) ?? { rate: null, samples: 0 };
  let discount = 0;
  let extraDiscount = 0;
  if (hours > 0 && hours <= discountWindow && time.hour >= Math.max(MIN_DISCOUNT_HOUR, discountStart) && surplus > 0) {
    let ceiling = hours <= 1.5 ? 50 : hours <= 3.5 ? 30 : 15;
    if (signals.nearby >= 5 && hours > 1.5) ceiling = Math.max(15, ceiling - 5);
    const surplusFactor = Math.min(1, 2 * surplus / stock);
    const priceLimit = Math.floor(100 * (item.price - item.floor) / item.price);
    const discountFor = limit => Math.min(priceLimit, Math.max(5, Math.round(limit * surplusFactor / 5) * 5));
    const riskBonus = risk.rate >= 0.35 ? 10 : risk.rate >= 0.15 ? 5 : 0;
    discount = discountFor(Math.min(50, ceiling + riskBonus));
    extraDiscount = discount - discountFor(ceiling);
  }
  const price = Math.max(item.floor, Math.round(item.price * (100 - discount) / 100));
  const expected = risk.rate === null ? null : hours > 0 ? Math.min(surplus, stock * risk.rate) : 0;
  return { stock, demand, surplus, source, discount: price < item.price ? discount : 0, price, hours,
    writeOff: { ...risk, expected, extraDiscount: price < item.price ? extraDiscount : 0 } };
}

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((a.lat - b.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((a.lon - b.lon) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
