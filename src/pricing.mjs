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
export const FAMILY_LABELS = {
  croissant: 'Круассаны и слойки',
  chocolate: 'Шоколадная выпечка',
  savory: 'Сытные позиции',
  tart: 'Тарты и пироги',
  dessert: 'Десерты и торты',
  bakery: 'Классическая выпечка и хлеб',
};

export function demandFamily({ category, name = '' }) {
  const title = String(name);
  if (category === 'savory' || /сэндвич|сендвич|панини|фокачч|чиабатт|киш|ветчин|куриц|индейк|лосос|тунц|сыр|гриб|sandwich|panini|quiche|focaccia/i.test(title)) {
    return 'savory';
  }
  if (/шоколад|chocolat|брауни|brownie/i.test(title) && category === 'bakery') {
    return 'chocolate';
  }
  if (category === 'bakery') {
    if (/круассан|круасан|слойк|даниш|croissant|danish|pain au/i.test(title)) {
      return /шоколад|chocolat/i.test(title) ? 'chocolate' : 'croissant';
    }
  }
  if (category === 'dessert' && /тарт|корзинк|пирог|тарталет|tart|pie/i.test(title)) {
    return 'tart';
  }
  return CATEGORIES.includes(category) ? category : 'bakery';
}

export function similarDemand(item, profiles, hours) {
  const family = demandFamily(item);
  if (hours <= 0) return { demand: 0, source: 'similar', family };
  const slot = Math.min(28, Math.ceil(hours * 2));
  const evalAt = step => {
    const features = [step, profiles.weekday, ...profiles.families.map(group => Number(group === family))];
    const [cat, light] = scoreTrees(profiles, features).map(value => Math.max(0, Math.expm1(value)));
    return (cat + light) / 2;
  };
  // Combine the direct horizon tree prediction with a coffee-shop share of the trained full-day
  // prediction (compensating for midday closures in the French bakery archive) and price elasticity.
  const direct = evalAt(slot);
  const fullDay = evalAt(28);
  const shopShare = Math.min(1, (hours / 14) ** 1.15);
  const priceFactor = item.price > 0 ? Math.max(0.55, Math.min(1.45, (280 / item.price) ** 0.55)) : 1;
  return { demand: Math.round(Math.max(direct, fullDay * shopShare) * priceFactor), source: 'similar', family };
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

export function quote(item, shop, time, predict, { writeOff, discountStart = MIN_DISCOUNT_HOUR, discountWindow = 7, ...signals } = {}) {
  const hours = Math.max(0, shop.closing - time.hour);
  const context = { ...signals, weekday: time.weekday, hours };
  const { demand, source } = predict(context);
  const stock = Math.max(0, item.stock - item.reserved);
  const surplus = Math.max(0, stock - (demand ?? 0));
  const risk = writeOff?.(context) ?? { rate: null, samples: 0 };
  let discount = 0;
  let extraDiscount = 0;
  if (hours > 0 && hours <= discountWindow && time.hour >= Math.max(MIN_DISCOUNT_HOUR, discountStart) && surplus > 0) {
    // Smooth urgency curve across the evening + individual surplus share, excess volume, and write-off risk.
    const urgency = Math.max(0, Math.min(1, (7 - hours) / 6.5));
    let ceiling = 16 + 34 * (urgency ** 1.25);
    if (signals.nearby >= 5 && hours > 1.5) ceiling = Math.max(12, ceiling - 5);
    const priceLimit = Math.floor(100 * (item.price - item.floor) / item.price);
    const unsold = surplus / stock;
    const volume = Math.min(1, surplus / 12);
    const baseNeed = 0.25 + 0.55 * unsold + 0.20 * volume;
    const riskBonus = risk.rate === null ? 0 : Math.round(Math.min(12, risk.rate * 22));
    const clamp = raw => Math.min(priceLimit, 50, Math.max(5, Math.round(raw)));
    const baseDiscount = clamp(ceiling * baseNeed);
    discount = clamp(ceiling * baseNeed + riskBonus);
    extraDiscount = Math.max(0, discount - baseDiscount);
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
