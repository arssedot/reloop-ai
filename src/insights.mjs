import { readFileSync } from 'node:fs';

export function readInsights() {
  const file = new URL('../fixtures/forecast.json', import.meta.url);
  try {
    const report = JSON.parse(readFileSync(file, 'utf8'));
    if (report.version !== 1 || !report.bakery?.days?.length || !report.freshRetail?.metrics) {
      throw new Error('Неизвестный формат результатов обучения');
    }
    return report;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}

export function marketArchive({ name, url, days }) {
  return {
    name, url,
    days: days.map(({ date, products }) => ({
      date,
      products: products.filter(product => product.market).map(({ sku, name, market }) => ({ sku, name, ...market })),
    })),
  };
}
