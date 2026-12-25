// Daily totals from the ReLoop AI pitch. Unit economics, recipes and hourly
// profiles are illustrative assumptions for the interactive shift, not POS data.
export const products = [
  // name, current, demand, recommendation, retail price, variable cost, recipe (g), hourly weights
  ['Круассаны', 120, 95, 100, 190, 75, [65, 28, 12, 0, 0], [5,13,16,10,6,6,7,5,4,6,8,7,4,2]],
  ['Слойки', 80, 56, 60, 150, 54, [55, 20, 0, 35, 0], [3,7,9,5,4,5,6,3,4,4,6,5,3,1]],
  ['Багеты', 60, 74, 78, 140, 43, [160, 0, 0, 0, 0], [2,3,5,4,3,4,6,4,3,5,9,12,10,4]],
  ['Булочки с корицей', 90, 68, 72, 160, 60, [70, 18, 30, 0, 0], [3,6,10,7,4,3,5,4,4,5,8,7,3,1]],
  ['Сэндвичи', 50, 78, 82, 310, 135, [80, 5, 0, 0, 90], [1,3,4,5,8,13,15,10,5,3,5,4,2,1]],
].map(([name, current, demand, recommended, price, cost, recipe, weights], id) =>
  ({ id, name, current, demand, recommended, price, cost, recipe, weights }));

export const hours = Array.from({length:14}, (_, i) => i + 7);
export const sum = values => values.reduce((total, value) => total + value, 0);
export const originalPlan = products.map(p => p.recommended);
export const validPlan = plan => Array.isArray(plan) && plan.length === products.length &&
  plan.every(q => Number.isInteger(q) && q >= 0 && q <= 150);

// Round cumulative counts to preserve the exact daily total.
function distribute(total, weights) {
  const scale = total / sum(weights);
  let cumulative = 0;
  return weights.map(weight => {
    const start = Math.round(cumulative);
    cumulative += weight * scale;
    return Math.round(cumulative) - start;
  });
}

export function shift(plan) {
  if (!validPlan(plan)) throw new RangeError('Допустимо от 0 до 150 изделий на позицию');
  return products.map(product => {
    const { id, current, demand, weights, price, cost } = product;
    const quantity = plan[id];
    const hourly = distribute(demand, weights);
    // Compare with a synthetic similar shift, capped by what was available.
    const baseline = distribute(Math.round(demand * 0.9), weights.map((w,i) => w * (i < 5 ? 1.15 : 0.95)));
    let stock = current;
    const sales = baseline.map(q => {
      const sold = Math.min(q, stock);
      stock -= sold;
      return sold;
    });
    const revenue = Math.min(quantity, demand) * price;
    return { ...product, quantity, hourly, sales, soldOut: sales.at(-1) === 0 && !stock ? sales.findLastIndex(q => q > 0) : -1,
      revenue, contribution: revenue - quantity * cost,
      shortage: Math.max(0, demand - quantity), surplus: Math.max(0, quantity - demand) };
  });
}

export function batches(rows) {
  // Cover sales from 07–12, 12–17 and 17–21 before distributing reserves.
  const amounts = rows.map(({ hourly, quantity, demand }) => {
    const weights = [sum(hourly.slice(0,5)), sum(hourly.slice(5,10)), sum(hourly.slice(10))];
    const parts = distribute(Math.min(demand, quantity), weights);
    const reserve = distribute(Math.max(0, quantity - demand), weights);
    const result = parts.map((n,i) => Math.min(50, n + reserve[i]));
    let remaining = quantity - sum(result);
    for (let i = 0; i < result.length; i++) {
      const add = Math.min(50 - result[i], remaining);
      result[i] += add;
      remaining -= add;
    }
    return result;
  });
  return [300, 600, 900].map((start, wave) => {
    const slots = [start, start];
    const tasks = [];
    for (const [index, row] of rows.entries()) {
      const station = row.id === 4 ? 1 : 0;
      const duration = [22, 18, 25, 20, 15][row.id];
      const quantity = amounts[index][wave];
      if (!quantity) continue;
      const from = slots[station];
      slots[station] += duration;
      tasks.push({ name: row.name, quantity, station, from, until: slots[station], duration });
    }
    return tasks.sort((a,b) => a.from - b.from);
  });
}

const stock = [
  ['Мука', 26000, 1, 68, '45 дней'],
  ['Масло сливочное', 3100, 0.5, 890, '8 дней'],
  ['Молоко', 4000, 1, 92, '1 день'],
  ['Вишня', 1500, 0.5, 360, '4 дня'],
  ['Индейка', 4200, 0.5, 640, '2 дня'],
];

export function supply(rows) {
  return stock.map(([name, grams, pack, price, lifetime], i) => {
    const required = sum(rows.map(row => row.quantity * row.recipe[i]));
    const order = Math.max(0, Math.ceil((required - grams) / (1000 * pack))) * pack;
    return { name, required: required / 1000, remaining: grams / 1000, order, pack, amount: order * price, lifetime };
  });
}

export const subscriptionFee = 10000;
export const scenarios = [
  ['Исходный', 1500000, 1425000, 0],
  ['Консервативный', 1605000, 1439500, subscriptionFee],
  ['Базовый', 1650000, 1426000, subscriptionFee],
  ['Целевой', 1725000, 1435000, subscriptionFee],
].map(([name, revenue, operatingExpenses, subscription]) => {
  const expenses = operatingExpenses + subscription;
  const profit = revenue - expenses;
  return { name, revenue, expenses, profit, margin: (100 * profit / revenue).toFixed(1).replace('.', ',') };
});
