import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { openStore } from '../src/store.mjs';

const directory = resolve(process.argv[2] || 'data/demo-history');
const commonColumns = ['shop', 'item', 'sample', 'weekday', 'rain', 'event', 'hours'];
const datasets = [
  { file: 'sales.csv', table: 'history', columns: [...commonColumns, 'sold'] },
  { file: 'write-offs.csv', table: 'write_off_history', columns: [...commonColumns, 'available', 'quantity'] },
];

mkdirSync(directory, { recursive: true });
const db = openStore(':memory:', { demo: true });
try {
  for (const { file, table, columns } of datasets) {
    const rows = db.prepare(`SELECT item.shop, history.* FROM ${table} AS history
      JOIN item ON item.id=history.item ORDER BY history.rowid`).all();
    const lines = rows.map(row => columns.map(column => row[column]).join(','));
    const path = join(directory, file);
    writeFileSync(path, `${columns.join(',')}\n${lines.join('\n')}\n`, 'utf8');
    console.log(`${path} (${rows.length} наблюдений)`);
  }
} finally {
  db.close();
}
