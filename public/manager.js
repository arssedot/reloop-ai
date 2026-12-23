import { currencyNote, dateOf, dates, forecastNames, forecastScore, nameOf, period, priceRange, primaryForecast } from './history.js';
import { api, h, number } from './ui.js';

if (/(?:^#|&)tgWebApp(?:Data|Version|Platform)=/.test(location.hash)) {
  location.replace('/market' + location.search + location.hash);
}

const modules = {
  overview: ['Обзор смены', 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  forecast: ['Прогноз спроса', 'M3 3v18h18 M6 15l5-6 4 3 6-8 M16 4h5v5'],
  production: ['Производство', 'M4 3h16v18H4z M4 8h16 M7 11h10v7H7z'],
  supply: ['Закупки', 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10'],
  market: ['Продажи', 'M3 10l2-7h14l2 7a3 3 0 0 1-6 0 3 3 0 0 1-6 0 M5 13v8h14v-8'],
  analytics: ['Аналитика моделей', 'M10 3a9 9 0 1 0 11 11H10z M14 2v8h8a9 9 0 0 0-8-8z'],
};
const labels = { ...forecastNames, baseline: 'Исторический базовый прогноз' };
const icon = path => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
const rail = document.querySelector('#rail');
const main = document.querySelector('#main');
let report, date, sku = 'all';

rail.innerHTML = `<a href="#overview" class="brand"><img src="/brand.png" alt="">ReLoop<span>AI</span></a>
  <nav aria-label="Управление пекарней"><small>Рабочее место</small>
  ${Object.entries(modules).map(([id, [title, path]]) => `<a href="#${id}">${icon(path)}${title}</a>`).join('')}
  <small>Витрины</small><a href="/demo/business">${icon(modules.production[1])}Кабинет кофейни ↗</a>
  <a href="/market">${icon(modules.market[1])}Клиентская витрина ↗</a></nav>`;
document.querySelector('#top').innerHTML = `<button id="menu" aria-label="Меню" aria-controls="rail" aria-expanded="false">${icon('M3 5h18M3 12h18M3 19h18')}</button>
  <div class="shop"><img src="/brand.png" alt=""><strong>Французская пекарня</strong><span>French Bakery Daily Sales</span></div>`;
const menu = document.querySelector('#menu');
function toggleMenu(open) {
  document.body.classList.toggle('open', open);
  menu.setAttribute('aria-expanded', String(open));
}
menu.addEventListener('click', () => toggleMenu(menu.getAttribute('aria-expanded') !== 'true'));
rail.addEventListener('click', event => { if (event.target.closest('a')) toggleMenu(false); });
document.addEventListener('keydown', event => { if (event.key === 'Escape') toggleMenu(false); });

const sum = (products, field) => products.reduce((total, row) => total + row[field], 0);
const table = (labels, body) => `<div class="scroll"><table><thead><tr>
  ${labels.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
const heading = (title, subtitle, controls = '') => `<div class="heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${controls}</div>`;
const dateSelect = () => `<label class="analysis-select">Дата смены<select id="day">${dates(report.bakery.days, date)}</select></label>`;
const day = () => report.bakery.days.find(row => row.date === date);
const dailyModel = () => primaryForecast(report.bakery);
const card = (section, title, value, note, color) => `<article class="card metric">
  <div><span class="tile ${color}">${icon(modules[section][1])}</span>${title}</div><strong>${value}</strong><small>${note}</small></article>`;
const source = dataset => `<a class="text" href="${h(dataset.url)}" target="_blank" rel="noopener">${h(dataset.name)} ↗</a>`;

function salesChart() {
  const { days } = report.bakery;
  const model = dailyModel();
  const points = days.map(({ products, date }) => {
    const subset = sku === 'all' ? products : products.filter(row => String(row.sku) === sku);
    return { date, actual: sum(subset, 'actual'), forecast: sum(subset, model), baseline: sum(subset, 'baseline') };
  });
  const scale = Math.max(1, Math.ceil(Math.max(...points.flatMap(row => [row.actual, row.forecast, row.baseline])) / 4));
  const chartWidth = 640, chartHeight = 160;
  const x = index => index * chartWidth / Math.max(1, points.length - 1);
  const y = value => chartHeight - (chartHeight / 4) * value / scale;
  const path = field => points.map((row, i) => `${i ? 'L' : 'M'}${x(i)} ${y(row[field])}`).join(' ');
  const active = points.findIndex(row => row.date === date);
  return `<section class="card graph historic-graph"><div class="card-head"><h2>Продажи и прогноз по дням</h2>
    <label class="analysis-select">Позиция<select id="sku"><option value="all">Все восемь позиций</option>
    ${days.at(-1).products.map(row => `<option value="${row.sku}"${sku === String(row.sku) ? ' selected' : ''}>${h(nameOf(row.name))}</option>`).join('')}</select></label></div>
    <div class="legend historical-legend"><span>${forecastNames[model]}</span><span>Базовый прогноз</span><span>Факт</span></div>
    <div class="plot">
      ${Array.from({ length: 5 }, (_, i) => `<div class="gridline" style="bottom:${25 * i}%"><span>${scale * i}</span></div>`).join('')}
      <svg viewBox="0 0 ${chartWidth} ${chartHeight}" preserveAspectRatio="none" role="img" aria-label="Штуки за день. Точные значения в таблице прогноза.">
        <path class="line selected-day" d="M${x(active)} 0V${chartHeight}"/>
        <path class="line past" d="${path('actual')}"/><path class="line comparison" d="${path('baseline')}"/><path class="line" d="${path('forecast')}"/>
      </svg><div class="chart-date"><span>${dateOf(points[0].date)}</span><span>${dateOf(points.at(-1).date)}</span></div>
    </div>
    <p class="chart-selection">Выбрано ${dateOf(date)} · ${forecastNames[model]} ${number(points[active].forecast)} шт. · Базовый прогноз ${number(points[active].baseline)} шт. · Факт ${number(points[active].actual)} шт.</p>
    <p class="chart-selection model-error">${forecastScore(report.bakery)}</p></section>`;
}

function productTable(production = false) {
  const model = dailyModel();
  const comparison = model === 'lightgbm' ? 'catboost' : 'lightgbm';
  return `<section class="card"><div class="card-head"><h2>${production ? 'План выпуска по SKU' : 'Прогноз по SKU'}</h2></div>
    ${table(['Позиция', `${forecastNames[model]}, шт.`, `${forecastNames[comparison]}, шт.`, production ? 'Выпустить, шт.' : 'Базовый прогноз, шт.', 'Факт, шт.'],
      day().products.map(row => `<tr><th scope="row">${h(nameOf(row.name))}<small>${h(row.name)}</small></th>
      <td>${number(row[model])}</td><td>${number(row[comparison])}</td><td>${production ? Math.ceil(row[model]) : number(row.baseline)}</td><td>${row.actual}</td></tr>`).join(''))}</section>`;
}

function overview() {
  const { products } = day();
  const model = dailyModel();
  const toBake = products.reduce((total, row) => total + Math.ceil(row[model]), 0);
  return heading('Обзор смены', 'Историческая смена французской пекарни · восемь позиций', dateSelect()) +
    `<section class="metrics">
      ${card('forecast', `Прогноз ${forecastNames[model]}`, `${number(sum(products, model))} <em>шт.</em>`, 'Продажи за смену', 'mint')}
      ${card('forecast', 'Базовый прогноз', `${number(sum(products, 'baseline'))} <em>шт.</em>`, 'Историческое правило', 'blue')}
      ${card('production', 'План выпуска', `${number(toBake)} <em>шт.</em>`, 'Прогноз с округлением по SKU', 'lemon')}
      ${card('market', 'Продажи по кассе', `${number(sum(products, 'actual'))} <em>шт.</em>`, 'Факт за выбранную дату', 'peach')}
    </section>` + salesChart() + productTable() +
    `<div class="analysis-links"><a class="primary" href="/demo/pricing">Рассчитать вечернюю уценку ↗</a>
    <a class="text" href="#analytics">Сравнить точность моделей</a></div>`;
}

function forecast() {
  return heading('Прогноз спроса', 'Прогноз на один день по данным, известным до начала смены', dateSelect()) + salesChart() + productTable();
}

function production() {
  return heading('Производство', `Рекомендованный объём выпуска по дневному прогнозу ${forecastNames[dailyModel()]}`, dateSelect()) +
    productTable(true) + `<div class="analysis-links"><a class="primary" href="/demo/pricing">Рассчитать вечернюю уценку ↗</a></div>`;
}

function supply() {
  return heading('Закупки', 'Расчёт объёма сырья требует техкарт и остатков ингредиентов') +
    `<section class="card methods"><h2>Объём выпуска для заявки</h2><p>Кассовая история содержит количество проданных изделий. Объём по каждой позиции можно посмотреть в плане производства.</p>
    <a class="text" href="#production">Открыть план выпуска ↗</a></section>`;
}

function market() {
  return heading('Продажи по кассе', 'Количество, чеки по позиции и цены французской пекарни', dateSelect()) +
    `<section class="card"><div class="card-head"><h2>Чеки за выбранную смену</h2></div>
    ${table(['Позиция', 'Продано, шт.', 'Чеки по позиции', 'Цена в чеках'],
      day().products.filter(row => row.market).map(row => `<tr><th scope="row">${h(nameOf(row.name))}</th>
      <td>${number(row.market.sales)}</td><td>${number(row.market.receipts)}</td><td>${priceRange(row.market)}</td></tr>`).join(''))}</section>
    <p>${currencyNote()}</p><a class="text" href="/market">Открыть клиентскую витрину ↗</a>`;
}

function scoreTable(title, metrics) {
  const metricLabels = { recommended: 'Выбранный по времени прогноз', ...labels };
  return `<section class="card"><div class="card-head"><h2>${title}</h2></div>
    ${table(['Модель', 'MAE', 'RMSE', 'WAPE'],
      Object.entries(metricLabels).filter(([id]) => metrics[id]).map(([id, label]) => {
        const score = metrics[id];
        return `<tr><th scope="row">${label}</th><td>${number(score.mae)}</td><td>${number(score.rmse)}</td>
        <td>${score.wape === null ? '—' : number(score.wape) + '%'}</td></tr>`;
      }).join(''))}</section>`;
}

function analytics() {
  const { bakery, freshRetail: fresh } = report;
  const selection = bakery.selection;
  const model = dailyModel();
  const dailyScore = bakery.showcaseMetrics;
  const relative = dailyScore ? 100 * (1 - dailyScore[model].wape / dailyScore.baseline.wape) : null;
  const datasetCard = (dataset, note) => `<section class="card methods"><h2>${h(dataset.name)}</h2>
    <p>${number(dataset.history.rows)} исходных строк · ${period(dataset.history)}</p>
    <p>Обучение · ${period(dataset.train)} · ${number(dataset.train.rows)} примеров<br>
    Проверка · ${period(dataset.test)} · ${number(dataset.test.rows)} примеров</p><p>${note}</p>${source(dataset)}</section>`;
  return heading('Аналитика моделей', 'Сравнение CatBoost и LightGBM на отложенных по времени данных') +
    (selection && dailyScore ? `<section class="card methods"><h2>План выпуска · ${forecastNames[model]}</h2>
      <p>${forecastScore(bakery)} ${relative > 0 ? `Ошибка ниже на <strong>${number(relative)}%</strong>.` : ''}</p>
      <p>Период выбора модели · ${period(selection.daily)}. WAPE LightGBM · ${number(selection.daily.wape.lightgbm)}%. CatBoost · ${number(selection.daily.wape.catboost)}%.</p>
      <p>Модели прогноза до закрытия выбраны на том же периоде. До начала уценки используется ${forecastNames[primaryForecast(bakery, 'evening', 7)]}, после начала уценки — ${forecastNames[primaryForecast(bakery, 'evening', bakery.markdownStartHour ?? 15)]}.</p>
    </section>` : '') +
    `<div class="dataset-grid">
      ${datasetCard(bakery, 'Строки обучения и проверки включают дневную цель и три вечерних горизонта. Ошибка измеряется в штуках.')}
      ${datasetCard(fresh, `${number(fresh.cohort.series)} рядов магазин × SKU. У ${number(fresh.cohort.stockoutRows)} строк отмечено отсутствие запаса с 06:00 до 22:00. Такие строки исключены из целевых наблюдений. Продажи нормированы источником.`)}
    </div>` +
    (bakery.showcaseMetrics ? scoreTable('French Bakery · восемь позиций витрины', bakery.showcaseMetrics) : '') +
    scoreTable('French Bakery · продажи за день по всем SKU', bakery.metrics) +
    (bakery.intradayMetrics ? scoreTable('French Bakery · прогноз до закрытия по часам с 07:00 до 20:00', bakery.intradayMetrics) : '') +
    scoreTable('French Bakery · прогноз после 15:00, 17:00 и 19:00', bakery.eveningMetrics) +
    scoreTable('FreshRetailNet · нормированные продажи за день', fresh.metrics) +
    `<section class="card methods"><h2>Как читать оценку</h2><p>MAE показывает среднюю абсолютную ошибку, RMSE сильнее реагирует на крупные ошибки. WAPE — сумма абсолютных ошибок в процентах от объёма продаж. Меньшее значение лучше.</p>
    <p>Базовый прогноз берёт продажи за тот же день недели. Если они неизвестны, берёт среднее за 7 или 28 предыдущих дней.</p></section>`;
}

const pages = { overview, forecast, production, supply, market, analytics };
function render() {
  const view = Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
  rail.querySelectorAll('a[href^="#"]').forEach(link => {
    if (link.hash === `#${view}`) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
  if (report) main.innerHTML = pages[view]();
}
main.addEventListener('change', event => {
  if (event.target.id === 'day') date = event.target.value;
  else if (event.target.id === 'sku') sku = event.target.value;
  else return;
  render();
  document.getElementById(event.target.id)?.focus();
});
window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
main.innerHTML = '<section class="card methods"><p>Загружаем результаты обучения…</p></section>';
try {
  report = await api('/api/insights');
  date = report.bakery.days.at(-1).date;
  render();
} catch (error) {
  main.innerHTML = `<section class="card methods"><h1>Аналитика недоступна</h1><p>${h(error.message)}</p></section>`;
}
