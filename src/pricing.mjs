export const ALLERGENS = ['gluten', 'milk', 'eggs', 'nuts', 'fish', 'soy', 'sesame'];
export const CATEGORIES = ['bakery', 'savory', 'dessert'];

export function moscowTime(now) {
  const local = new Date(now + 3 * 3600000);
  const elapsed = local.getTime() - Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  return { day: local.toISOString().slice(0, 10), weekday: local.getUTCDay(), hour: elapsed / 3600000 };
}

const weekend = weekday => weekday === 0 || weekday === 6;

function features({ weekday, rain, event, hours }) {
  return [1, weekend(weekday) ? 1 : 0, rain ? 1 : 0, event ? 1 : 0, Math.min(8, hours) / 8];
}

export function fitDemand(history) {
  if (history.length < 12) {
    const hourly = history.length ? history.reduce((sum, row) => sum + row.sold / Math.max(row.hours, 0.5), 0) / history.length : 0.65;
    return ({ hours }) => ({ demand: Math.round(hourly * Math.max(0, hours)), source: 'baseline' });
  }
  const samples = history.map(row => ({ x: features(row), y: Math.log1p(row.sold) }));
  const weights = [0, 0, 0, 0, 0];
  for (let step = 0; step < 220; step++) {
    const gradient = [0, 0, 0, 0, 0];
    for (const { x, y } of samples) {
      const error = weights.reduce((total, weight, i) => total + weight * x[i], 0) - y;
      x.forEach((value, i) => { gradient[i] += error * value; });
    }
    weights.forEach((value, i) => { weights[i] -= 0.16 * (gradient[i] / samples.length + (i ? 0.025 * value : 0)); });
  }
  return input => {
    if (input.hours <= 0) return { demand: 0, source: 'model' };
    const x = features(input);
    const demand = Math.expm1(weights.reduce((total, weight, i) => total + weight * x[i], 0));
    return { demand: Math.max(0, Math.round(demand)), source: 'model' };
  };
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

export function quote(item, shop, time, predict, { writeOff, discountStart = 15, discountWindow = 6, ...signals } = {}) {
  const hours = Math.max(0, shop.closing - time.hour);
  const context = { ...signals, weekday: time.weekday, hours };
  const { demand, source } = predict(context);
  const stock = Math.max(0, item.stock - item.reserved);
  const surplus = Math.max(0, stock - demand);
  const risk = writeOff?.(context) ?? { rate: null, samples: 0 };
  let discount = 0;
  let extraDiscount = 0;
  if (hours > 0 && hours <= discountWindow && time.hour >= discountStart && surplus > 0) {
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
