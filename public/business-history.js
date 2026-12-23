import { archivePhoto, archivePrice, currencyNote, dates, forecastNames, forecastScore, nameOf, primaryForecast } from './history.js';
import { quote } from './pricing-model.js';
import { h, number, shopTime } from './ui.js';

const closing = 20.5;

export function showBusinessHistory(root, bakery, pricing = false) {
  const dailyModel = primaryForecast(bakery);
  const comparison = dailyModel === 'lightgbm' ? 'catboost' : 'lightgbm';
  const markdownStart = bakery.markdownStartHour ?? 15;
  let date = bakery.days.at(-1).date;
  let sku = 0;
  let hour = 12;
  root.innerHTML = `<div class="dashboard-title"><div><p class="kicker">French Bakery Daily Sales</p>
    <h1>${pricing ? 'Уценка в течение смены' : 'Кабинет кофейни'}</h1></div>
    <label class="select-label">Историческая смена<select id="history-day">${dates(bakery.days, date)}</select></label></div>
    <p class="muted">${forecastScore(bakery)}
    <a href="/#analytics">Сравнение моделей ↗</a></p>
    <section class="panel dashboard-panel"><h2>План выпуска</h2><div class="table-scroll" id="production-plan"></div></section>
    <section class="panel dashboard-panel" id="markdown"><div class="section-heading"><div><h2>Продажи до закрытия и уценка</h2>
    <p class="muted">Выберите час смены и введите остаток. Уценка начинается с ${shopTime(markdownStart)}, пекарня закрывается в ${shopTime(closing)}. Минимальная цена составляет половину исходной.</p></div></div>
    <form class="history-filters" id="markdown-inputs">
      <label class="select-label">Позиция<select id="markdown-sku"></select></label>
      <label class="select-label">Время<select id="markdown-hour"></select></label>
      <label class="select-label">На витрине, шт.<input id="markdown-stock" type="number" min="0" max="10000" step="1" placeholder="Например, 12" inputmode="numeric"></label>
      <label class="select-label">Расчёт по<select id="markdown-mode"><option value="forecast">Прогнозу модели</option><option value="actual">Фактическим чекам</option></select></label>
    </form>
    <div class="markdown-result" id="markdown-result" aria-live="polite"></div></section>
    <p class="muted">${currencyNote()} Остатки и списания отсутствуют в кассовой истории. <a href="${h(bakery.url)}" target="_blank" rel="noopener">Источник данных ↗</a> · <a href="/market#photo-credits">Фото и лицензии ↗</a></p>`;
  const plan = root.querySelector('#production-plan');
  const products = root.querySelector('#markdown-sku');
  const times = root.querySelector('#markdown-hour');
  const stock = root.querySelector('#markdown-stock');
  const mode = root.querySelector('#markdown-mode');
  const result = root.querySelector('#markdown-result');
  const data = () => bakery.days.find(day => day.date === date).products;
  const steps = product => product.intraday ?? product.evening;
  const productAt = () => data().find(row => row.sku === sku);

  function simulate() {
    const product = productAt();
    const forecast = steps(product).find(row => row.hour === hour);
    const price = product.market?.minPrice;
    const actualMode = mode.value === 'actual';
    const hourlyModel = primaryForecast(bakery, 'evening', hour);
    const predicted = forecast[hourlyModel];
    const demand = actualMode ? forecast.actual : Math.ceil(predicted);
    const quantity = stock.valueAsNumber;
    const ready = stock.value !== '' && stock.validity.valid && Number.isInteger(quantity);
    const estimate = ready && price > 0
      ? quote({ stock: quantity, reserved: 0, price, floor: Math.ceil(price / 2) },
        { closing }, { hour }, () => ({ demand, source: actualMode ? 'archive' : hourlyModel }), { discountStart: markdownStart })
      : null;
    const before = forecast.soldBefore;
    const timeLabel = shopTime(hour);
    const facts = `<div><dt>Фактические продажи с ${timeLabel}</dt><dd>${forecast.actual} шт.</dd></div>`;
    const context = actualMode
      ? 'Исторический расчёт использует чеки после выбранного часа.'
      : 'Прогноз использует только продажи до выбранного часа и историю предыдущих дней. При расчёте излишка прогноз округляется вверх.';
    result.innerHTML = `<p class="muted">${before === undefined ? '' : `До ${timeLabel} продано ${before} шт. `}${context}</p>
    <dl class="pricing-metrics">${actualMode
      ? `${facts}<div><dt>Введённый остаток на ${timeLabel}</dt><dd>${ready ? `${quantity} шт.` : '—'}</dd></div>`
      : `<div><dt>Прогноз продаж с ${timeLabel} · ${forecastNames[hourlyModel]}</dt><dd>${number(predicted)} шт.</dd></div>${facts}`}
      <div><dt>${actualMode ? 'Расчётный остаток по чекам' : 'Ожидаемый излишек'}</dt><dd>${ready ? `${Math.max(0, quantity - demand)} шт.` : '—'}</dd></div>
      <div><dt>${actualMode ? 'Цена в сценарии по чекам' : 'Рекомендованная цена'}</dt><dd>${estimate ? archivePrice(estimate.price) : '—'}</dd></div>
    </dl><p class="muted">${estimate
      ? `От ${archivePrice(price)} по минимальной цене позиции в чеках за смену · ${estimate.discount ? `−${estimate.discount}% по правилу уценки` : 'без скидки'}.`
      : price > 0 ? 'Укажите целый остаток от 0 до 10 000 шт., чтобы рассчитать цену.' : 'Для этой даты нет положительной цены в чеках по позиции.'}</p>`;
  }

  function updateHours() {
    const available = steps(productAt());
    if (!available.some(row => row.hour === hour)) hour = available[0].hour;
    const groups = [
      ['Утро', row => row.hour < 12],
      ['День', row => row.hour >= 12 && row.hour < 17],
      ['Вечер', row => row.hour >= 17],
    ];
    times.innerHTML = groups.map(([label, includes]) => {
      const options = available.filter(includes).map(row =>
        `<option value="${row.hour}"${row.hour === hour ? ' selected' : ''}>${shopTime(row.hour)}</option>`).join('');
      return options ? `<optgroup label="${label}">${options}</optgroup>` : '';
    }).join('');
  }

  function update() {
    const items = data();
    if (!items.some(row => row.sku === sku)) sku = items[0].sku;
    plan.innerHTML = `<table><thead><tr><th scope="col">Позиция</th><th scope="col">${forecastNames[dailyModel]}, шт.</th>
      <th scope="col">${forecastNames[comparison]}, шт.</th><th scope="col">Рекомендация выпуска, шт.</th><th scope="col">Факт, шт.</th></tr></thead>
      <tbody>${items.map(row => `<tr><th scope="row"><div class="history-product">${archivePhoto(row.name) ? `<img src="${archivePhoto(row.name)}" width="48" height="40" alt="" loading="lazy">` : ''}
      <div>${h(nameOf(row.name))}<small>${h(row.name)}</small></div></div></th>
      <td>${number(row[dailyModel])}</td><td>${number(row[comparison])}</td><td><strong>${Math.ceil(row[dailyModel])}</strong></td><td>${row.actual}</td></tr>`).join('')}</tbody></table>`;
    products.innerHTML = items.map(row => `<option value="${row.sku}"${row.sku === sku ? ' selected' : ''}>${h(nameOf(row.name))}</option>`).join('');
    updateHours();
    simulate();
  }
  root.querySelector('#history-day').addEventListener('change', event => { date = event.target.value; update(); });
  products.addEventListener('change', () => { sku = Number(products.value); updateHours(); simulate(); });
  times.addEventListener('change', () => { hour = Number(times.value); simulate(); });
  stock.addEventListener('input', simulate);
  mode.addEventListener('change', simulate);
  root.querySelector('#markdown-inputs').addEventListener('submit', event => event.preventDefault());
  update();
  if (pricing) root.querySelector('#markdown').scrollIntoView();
}
