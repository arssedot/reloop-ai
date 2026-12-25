import { salesRate, fitWriteOff, quote } from './pricing-model.js';
import { number, rub, shopTime } from './ui.js';

const item = { stock: 8, reserved: 0, price: 290, floor: 145 };
const shop = { closing: 22 };
const rates = document.querySelector('#sales-rates');
const time = document.querySelector('#pricing-time');
const policy = document.querySelector('#pricing-policy');
const writeOffScenario = document.querySelector('#write-off-scenario');
const result = document.querySelector('#pricing-result');
const comparison = document.querySelector('#scenario-results');
let selectedRate = 1;

const forecasts = [1, 2, 4].map(rate => {
  const history = Array.from({ length: 28 }, (_, day) => {
    const hours = 1 + (day % 11) / 2;
    return { weekday: day % 7, hours, sold: Math.round(rate * hours) };
  });
  return { rate, predict: salesRate(history) };
});
const writeOffForecasts = Object.fromEntries([['rare', 1], ['frequent', 9]].map(([scenario, quantity]) => [scenario,
  fitWriteOff(Array.from({ length: 28 }, (_, day) => ({ weekday: day % 7, hours: 1 + (day % 11) / 2, available: 16, quantity }))),
]));

document.querySelector('#item-details').innerHTML = `
  <div><dt>Свободно</dt><dd>${item.stock} порций</dd></div>
  <div><dt>Обычная цена</dt><dd>${rub(item.price)}</dd></div>
  <div><dt>Минимальная цена</dt><dd>${rub(item.floor)}</dd></div>
  <div><dt>Закрытие</dt><dd>${shopTime(shop.closing)}</dd></div>`;

function render() {
  const hour = Number(time.value);
  const timing = policy.value === 'shift' ? { discountStart: 15, discountWindow: 24 } : {};
  const signals = { ...timing, writeOff: writeOffForecasts[writeOffScenario.value] };
  const rows = forecasts.map(({ rate, predict }) => ({ rate, ...quote(item, shop, { weekday: 2, hour }, predict, signals) }));
  const current = rows.find(row => row.rate === selectedRate);
  const soldFromStock = Math.min(current.stock, current.demand);
  const soldPercent = 100 * soldFromStock / current.stock;
  const detail = current.hours === 0
    ? 'Кофейня закрыта. Предложение больше не публикуется.'
    : `До закрытия ${number(current.hours)} ч. При запасе ${current.stock} порций и спросе на ${current.demand} ожидаемый излишек составит ${current.surplus}.`;

  for (const button of rates.querySelectorAll('button')) button.setAttribute('aria-pressed', String(Number(button.dataset.rate) === selectedRate));
  result.innerHTML = `<dl class="pricing-metrics">
      <div><dt>Спрос до закрытия</dt><dd>${current.demand} шт.</dd></div>
      <div><dt>Излишек</dt><dd>${current.surplus} шт.</dd></div>
      <div><dt>Скидка</dt><dd>${current.discount}%</dd></div>
      <div><dt>Итоговая цена</dt><dd>${rub(current.price)}</dd></div>
    </dl>
    <div class="pricing-stock" aria-hidden="true"><span style="width:${soldPercent}%"></span></div>
    <div class="pricing-legend" aria-hidden="true"><span>Продастся из запаса</span><span>Останется</span></div>
    <p class="muted">${detail}</p>
    <p class="pricing-write-off">Ожидаемое списание — <strong>${number(current.writeOff.expected)} шт.</strong><br>
      Вклад истории в скидку — <strong>${current.writeOff.extraDiscount} п.п.</strong></p>`;
  comparison.innerHTML = rows.map(row => `<tr${row.rate === selectedRate ? ' class="active-scenario"' : ''}>
    <th scope="row">${row.rate}</th><td>${row.demand} шт.</td><td>${row.surplus} шт.</td><td>${row.discount}%</td><td>${rub(row.price)}</td></tr>`).join('');
}

rates.addEventListener('click', event => {
  const button = event.target.closest('[data-rate]');
  if (!button) return;
  selectedRate = Number(button.dataset.rate);
  render();
});
time.addEventListener('change', render);
policy.addEventListener('change', render);
writeOffScenario.addEventListener('change', render);
render();
