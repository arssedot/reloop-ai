import { readFileSync } from 'node:fs';
import demand from '../fixtures/demand.json' with { type: 'json' };

export function readInsights() {
  const file = new URL('../fixtures/forecast.json', import.meta.url);
  try {
    const report = JSON.parse(readFileSync(file, 'utf8'));
    if (report.version !== 1 || !report.bakery?.days?.length || !report.freshRetail?.metrics) {
      throw new Error('Неизвестный формат результатов обучения');
    }
    return { ...report, newProducts: demand.info };
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return null;
  }
}
