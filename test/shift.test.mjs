import test from 'node:test';
import assert from 'node:assert/strict';
import { batches, originalPlan, scenarios, shift, sum, supply } from '../public/shift.js';
import { webAppButton } from '../src/telegram.mjs';

test('Учебная смена сохраняет объёмы из презентации и почасовой спрос', () => {
  const rows = shift(originalPlan);
  assert.deepEqual(['current','demand','quantity','shortage','surplus','revenue'].map(key => sum(rows.map(r => r[key]))),
    [400,371,392,0,21,71870]);
  for (const row of rows) {
    assert.equal(sum(row.hourly),row.demand);
    assert.ok(sum(row.sales) <= row.current);
  }
  assert.equal(sum(shift(rows.map(r => r.current)).map(r => r.shortage)),42);
  assert.throws(() => shift([0,151,0,0,0]),RangeError);
  assert.throws(() => shift([0,-1,0,0,0]),RangeError);
  assert.throws(() => shift([1,1]),RangeError);
});

test('Партии учитывают спрос по времени, вместимость и загрузку двух рабочих мест', () => {
  for (const qty of [originalPlan, [0,0,0,0,0], [150,150,150,150,150], [1,3,7,92,65]]) {
    const rows = shift(qty);
    const waves = batches(rows);
    const tasks = waves.flat();
    for (const row of rows) {
      const byName = t => t.name === row.name;
      assert.equal(sum(tasks.filter(byName).map(t=>t.quantity)),row.quantity);
      if (qty === originalPlan) {
        for (const [i,wave] of waves.entries()) {
          const task = wave.find(byName);
          assert.ok(task.quantity >= sum(row.hourly.slice(i*5,i*5+5)));
          assert.ok(task.until <= (7+i*5)*60);
        }
      }
    }
    for (const station of [0,1]) {
      let end = 0;
      for (const task of tasks.filter(t => t.station === station)) {
        assert.ok(task.quantity > 0 && task.quantity <= 50);
        assert.ok(task.from >= end);
        end = task.until;
      }
    }
  }
});

test('Закупка округляется до упаковки, план влияет на сырьё и маржу', () => {
  const rows = shift(originalPlan);
  const items = supply(rows);
  assert.equal(sum(items.map(item=>item.amount)),5814);
  assert.deepEqual(items.map(i => i.order),[8,3,0,1,3.5]);
  const fewer = shift([100,60,78,72,45]);
  assert.equal(fewer[4].shortage,33);
  assert.equal(supply(fewer)[4].order,0);
  assert.ok(fewer[4].contribution < rows[4].contribution);
  assert.ok(supply(shift([0,0,0,0,0])).every(i => i.amount === 0));
});

test('Сценарии прибыли и маршрут Mini App', () => {
  assert.deepEqual(scenarios.map(s=>s.profit),[75000,135500,194000,260000]);
  assert.equal(scenarios[2].profit-scenarios[0].profit,119000);
  assert.equal(scenarios[2].margin,'11,8');
  assert.equal(webAppButton('https://example.test/').web_app.url,'https://example.test/market');
});
