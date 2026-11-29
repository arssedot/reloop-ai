export const ALLERGENS = ['gluten', 'milk', 'eggs', 'nuts', 'fish', 'soy', 'sesame'];
export const CATEGORIES = ['bakery', 'savory', 'dessert'];

export function moscowTime(now) {
  const local = new Date(now + 3 * 3600000);
  const elapsed = local.getTime() - Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  return { day: local.toISOString().slice(0, 10), weekday: local.getUTCDay(), hour: elapsed / 3600000 };
}

function features({ weekday, rain, event, hours }) {
  return [1, weekday === 0 || weekday === 6 ? 1 : 0, rain ? 1 : 0, event ? 1 : 0, Math.min(8, hours) / 8];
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

export function quote(item, shop, time, predict, signals = {}) {
  const hours = Math.max(0, shop.closing - time.hour);
  const { demand, source } = predict({ ...signals, weekday: time.weekday, hours });
  const stock = Math.max(0, item.stock - item.reserved);
  const surplus = Math.max(0, stock - demand);
  let discount = 0;
  if (hours > 0 && hours <= 6 && time.hour >= 15 && surplus > 0) {
    let ceiling = hours <= 1.5 ? 50 : hours <= 3.5 ? 30 : 15;
    if (signals.nearby >= 5 && hours > 1.5) ceiling = Math.max(15, ceiling - 5);
    const surplusFactor = Math.min(1, 2 * surplus / stock);
    discount = Math.max(5, Math.round(ceiling * surplusFactor / 5) * 5);
    discount = Math.min(discount, Math.floor(100 * (item.price - item.floor) / item.price));
  }
  const price = Math.max(item.floor, Math.round(item.price * (100 - discount) / 100));
  return { stock, demand, surplus, source, discount: price < item.price ? discount : 0, price, hours };
}

export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((a.lat - b.lat) * rad / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((a.lon - b.lon) * rad / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)));
}
