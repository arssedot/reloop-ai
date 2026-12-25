import { currencyNote, dateOf, dates, forecastNames, period, nameOf, priceRange, primaryForecast } from './history.js';
import { api, categories, feedback, h, itemThumb, number, rub, shopTime } from './ui.js';
import { demandFamily, FAMILY_LABELS, MIN_DISCOUNT_HOUR, quote, salesRate, similarDemand } from './pricing-model.js';

const modules = {
  overview: ['Обзор смены', 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z'],
  forecast: ['Спрос и остатки', 'M3 3v18h18 M6 15l5-6 4 3 6-8 M16 4h5v5'],
  analytics: ['Расчёт скидки', 'M19 5L5 19 M9 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M19 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0'],
  archive: ['Архив', 'M3 4h18v5H3z M5 9v12h14V9 M10 13h4'],
};
const icon = path => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${path}"/></svg>`;
const main = document.querySelector('#main');
const topBar = document.querySelector('#top');
let plan, report, date, sku = 'all', selected = new URLSearchParams(location.search).get('shop');
let product = '', key = '', sequence = 0, marketHour = 'now';
const approvedPrices = new Set();
const shop = () => plan.shops.find(row => row.id === selected);
const shopById = id => plan.shops.find(row => row.id === id);
const items = () => selected === 'all' ? plan.offers : plan.offers.filter(item => item.shop === selected);
const shopURL = () => selected && selected !== 'all' ? '/demo/business?shop=' + encodeURIComponent(selected) : '/market';
const view = () => location.hash.slice(1);
export const extraPages = new Map([
  ['market','Вечерние продажи'], ['catalog','Товары кофеен'], ['stock','Спрос и остатки'], ['pricing','Расчёт скидки'],
  ['archive','Архив'], ['training','Обучение моделей'],
]);

const sum = (rows, field) => rows.reduce((total, row) => total + row[field], 0);
const heading = (title, subtitle, controls = '') => `<div class="heading"><div><h1>${title}</h1><p>${subtitle}</p></div>${controls}</div>`;
const metric = (title, value, note, color, path) => `<article class="card metric">
  <div><span class="tile ${color}">${icon(path)}</span>${title}</div><strong>${value} <em>шт.</em></strong><small>${note}</small></article>`;
const day = () => report.bakery.days.find(row => row.date === date);
const dailyModel = () => primaryForecast(report.bakery);
const option = (id, name, current) => `<option value="${h(id)}"${id === current ? ' selected' : ''}>${h(name)}</option>`;

const sourceLabel = source => source === 'similar' ? 'Модель ML по аналогам' : source === 'category-rate' ? 'По категории кофейни' : 'По продажам кофейни';
const isCustom = id => String(id || '').startsWith('custom-');
const newBadge = id => isCustom(id) ? ' <span class="tag">Новый</span>' : '';
let lastAdded = null;

function marketView() {
  const isAll = selected === 'all';
  const currentShop = isAll ? null : shop();
  const baseRows = items();
  const chosenHour = marketHour === 'now' ? plan.time.hour : Number(marketHour);
  const rows = baseRows.map(row => {
    const rowShop = shopById(row.shop);
    if (marketHour === 'now') return { ...row, shopName: rowShop.name, closing: rowShop.closing };
    const item = { name: row.name, category: row.category, price: row.original, stock: row.onHand, reserved: row.reserved, floor: row.floor };
    const predict = row.source === 'similar'
      ? ({ hours }) => similarDemand(item, plan.profiles, hours)
      : salesRate([row.sales]);
    const writeOff = () => ({ rate: row.writeOff?.rate ?? null, samples: row.writeOff?.samples ?? 0 });
    const estimate = quote(item, rowShop, { ...plan.time, hour: chosenHour }, predict, { ...plan.policy, nearby: row.busy ? 5 : 0, writeOff });
    return { ...row, ...estimate, shopName: rowShop.name, closing: rowShop.closing };
  });
  const discounted = rows.filter(row => row.discount > 0);
  const surplusUnits = discounted.reduce((n, row) => n + row.surplus, 0);
  const potentialRevenue = discounted.reduce((n, row) => n + row.surplus * row.price, 0);
  const topPairs = [...discounted].sort((a, b) => b.surplus - a.surplus);
  const combo = topPairs.length >= 2 ? [topPairs[0], topPairs[1]] : null;
  const comboCount = combo ? Math.min(combo[0].surplus, combo[1].surplus) : 0;
  const approveKey = `${selected}:${marketHour}`;
  const isApproved = approvedPrices.has(approveKey);
  const subtitle = isAll
    ? `Все кофейни (${plan.shops.length} точек, ${rows.length} товаров) · ${shopTime(chosenHour)} МСК · Скидки рассчитываются моделью индивидуально`
    : `${h(currentShop.name)} · ${h(currentShop.address)} · До ${shopTime(currentShop.closing)} · ${shopTime(chosenHour)} МСК`;
  const actions = `<div class="analysis-links"><a class="secondary" href="#pricing">+ Добавить товар</a>${isAll ? '' : `<a class="secondary" href="${shopURL()}">Витрина кофейни ↗</a>`}<a class="primary" href="/market">Витрина гостей ↗</a></div>`;
  const hourChoices = [['now', `Сейчас (${shopTime(plan.time.hour)})`], [9, '09:00'], [14.5, '14:30'], [15, '15:00'], [16.5, '16:30'], [18.5, '18:30'], [20, '20:00'], [20.5, '20:30']];
  const waitingNote = chosenHour < MIN_DISCOUNT_HOUR
    ? `<p class="note">Скидки начинаются с ${shopTime(MIN_DISCOUNT_HOUR)} МСК. Сейчас (${shopTime(chosenHour)}) все ${rows.length} позиций продаются по обычной цене.</p>`
    : '';
  return heading('Вечерние продажи', subtitle, actions) +
    `<section class="metrics">
      ${metric('В наличии', sum(rows, 'stock'), `${rows.length} позиций в ассортименте`, 'mint', modules.overview[1])}
      ${metric('Прогноз спроса', sum(rows, 'demand'), 'По полной цене до закрытия', 'lemon', modules.forecast[1])}
      ${metric('Со скидкой', surplusUnits, `${discounted.length} из ${rows.length} позиций`, 'peach', modules.analytics[1])}
      <article class="card metric"><div><span class="tile blue">${icon('M7 21V3h7a5 5 0 0 1 0 10H4m0 4h11')}</span>Потенциал выручки</div><strong>${rub(potentialRevenue)}</strong><small>При продаже излишков со скидкой</small></article>
    </section>
    <section class="card"><div class="card-head"><h2>Ассортимент и индивидуальные скидки · ${rows.length} поз.</h2>
      <div class="market-controls">
        <select aria-label="Кофейня" id="market-shop">
          <option value="all"${isAll ? ' selected' : ''}>Все кофейни (${plan.offers.length})</option>
          ${plan.shops.map(row => option(row.id, `${row.name} (${plan.offers.filter(o => o.shop === row.id).length})`, selected)).join('')}
        </select>
        <select aria-label="Время расчёта" id="market-hour">
          ${hourChoices.map(([v, label]) => `<option value="${v}"${String(marketHour) === String(v) ? ' selected' : ''}>${label}</option>`).join('')}
        </select>
      </div></div>
    ${waitingNote}
    <div class="scroll"><table class="compact"><thead><tr><th>Позиция</th><th>Остаток</th><th>Спрос</th><th>Излишек</th><th>Обычная цена</th><th>Цена сейчас</th><th>Скидка</th><th></th></tr></thead>
    <tbody>${rows.map(row => `<tr>
      <th scope="row"><span class="product">${itemThumb(row)}<span><strong>${h(row.name)}</strong>${newBadge(row.id)}<small>${isAll ? `${h(row.shopName)} · ` : ''}${sourceLabel(row.source)}</small></span></span></th>
      <td data-label="Остаток">${row.stock} шт.</td>
      <td data-label="Спрос">${row.demand} шт.</td>
      <td data-label="Излишек">${row.surplus} шт.</td>
      <td data-label="Обычная цена">${rub(row.original)}</td>
      <td data-label="Цена сейчас"><strong>${rub(row.price)}</strong></td>
      <td data-label="Скидка">${row.discount ? `<span class="delta decrease">−${row.discount}%</span>${row.writeOff?.extraDiscount ? `<small>+${row.writeOff.extraDiscount} п.п. риск</small>` : ''}` : '—'}</td>
      <td><div class="analysis-links" style="justify-content:flex-end;gap:10px"><button class="text calculate" data-item="${h(row.id)}" data-shop="${h(row.shop)}">Рассчитать →</button>${isCustom(row.id) ? `<button class="text" style="color:#9e3c28" data-delete-item="${h(row.id)}">Удалить</button>` : ''}</div></td>
    </tr>`).join('')}</tbody></table></div>
    ${combo && comboCount > 0 ? `<div class="card-head"><strong>Вечерний набор «${h(combo[0].name)} + ${h(combo[1].name)}» · до ${comboCount} шт. по ${rub(combo[0].price + combo[1].price)}</strong>
      ${isApproved ? '<span class="tag">Цены утверждены</span>' : '<button type="button" class="primary" id="approve-market-prices">Утвердить цены</button>'}</div>`
      : `<div class="card-head"><strong>${surplusUnits ? `К уценке предложено ${surplusUnits} шт.` : 'Сейчас все позиции по обычной цене'}</strong>
      ${surplusUnits ? (isApproved ? '<span class="tag">Цены утверждены</span>' : '<button type="button" class="primary" id="approve-market-prices">Утвердить цены</button>') : ''}</div>`}
    <p class="note">Для каждого товара кофейни скидка рассчитывается индивидуально с 15:00 по прогнозу спроса (CatBoost + LightGBM / история POS), объёму излишка и риску списания.</p></section>
    <div class="analysis-links">
      <a class="text" href="#pricing">Рассчитать цену нового товара →</a>
      <a class="text" href="/demo/pricing">Как скорость продаж и списания меняют скидку →</a>
    </div>`;
}

function overview() {
  const rows = items();
  const discount = rows.filter(row => row.discount);
  const title = 'Товары кофеен';
  const subtitle = `${h(shop().address)} · До ${shopTime(shop().closing)} · ${plan.demo ? 'Демо, ' : ''}${shopTime(plan.time.hour)} МСК`;
  const quick = `<div class="analysis-links"><button class="secondary" id="refresh">Обновить</button>
    <a class="secondary" href="#stock">По часам</a><a class="secondary" href="#pricing">+ Добавить товар</a><a class="primary" href="${shopURL()}">Витрина кофейни ↗</a></div>`;
  if (!rows.length) return heading(title, subtitle, quick) + '<p>У этой точки пока нет товаров.</p>';
  const total = Math.max(1, ...rows.map(row => Math.max(row.stock, row.demand)));
  return heading(title, subtitle, quick) +
    `<section class="metrics">
      ${metric('Свободно', sum(rows,'stock'), 'Без активных броней', 'mint', modules.overview[1])}
      ${metric('В бронях', sum(rows,'reserved'), 'Ожидают выдачи', 'blue', 'M4 7h16l1 14H3z M8 10V6a4 4 0 1 1 8 0v4')}
      ${metric('Спрос', sum(rows,'demand'), 'Прогноз до закрытия', 'lemon', modules.forecast[1])}
      ${metric('Со скидкой', sum(discount,'surplus'), 'Можно заказать сейчас', 'peach', modules.analytics[1])}
    </section>
    <div class="overview-grid">
      <section class="card"><div class="card-head"><h2>До закрытия</h2></div>
        <div class="bar-key"><span>Свободно</span><span>Ожидаемый спрос</span></div>
        <div class="bars">${rows.map(row => `<div class="bar-row"><strong>${h(row.name)}</strong>
          <div class="bar-pair">${['stock','demand'].map(field => `<div><i style="width:${100 * row[field] / total}%"></i><b>${row[field]}</b></div>`).join('')}</div></div>`).join('')}</div>
      </section>
      <section class="card advice"><h2>Рекомендации</h2>
        ${rows.map(row => `<div class="suggest"><div><strong>${h(row.name)}</strong><small>${row.discount ? `Предложить ${row.surplus} шт. по ${rub(row.price)}` : row.stock ? 'Оставить обычную цену' : 'Свободных порций нет'}</small></div>
        ${row.discount ? `<span class="delta decrease">−${row.discount}%</span>` : ''}</div>`).join('')}
        <a class="text" href="#pricing" id="new-item">Проверить цену нового товара →</a>
      </section>
    </div>
    <section class="card"><div class="card-head"><h2>Ассортимент кофейни</h2></div>
    <div class="scroll"><table class="compact"><thead><tr><th>Товар</th><th>Свободно</th><th>Спрос</th><th>Излишек</th><th>Цена</th><th>Действие</th></tr></thead>
    <tbody>${rows.map(row => `<tr><th scope="row"><span class="product">${itemThumb(row)}<span><strong>${h(row.name)}</strong>${newBadge(row.id)}<small>${sourceLabel(row.source)}</small></span></span></th>
    <td data-label="Свободно">${row.stock} шт.</td><td data-label="Спрос">${row.demand} шт.</td><td data-label="Излишек">${row.surplus} шт.</td>
    <td data-label="Цена">${row.discount ? `<del>${rub(row.original)}</del> ` : ''}<strong>${rub(row.price)}</strong></td>
    <td><div class="analysis-links" style="justify-content:flex-end;gap:10px"><button class="text calculate" data-item="${h(row.id)}">Рассчитать →</button>${isCustom(row.id) ? `<button class="text" style="color:#9e3c28" data-delete-item="${h(row.id)}">Удалить</button>` : ''}</div></td></tr>`).join('')}</tbody></table></div></section>`;
}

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
    <label class="analysis-select">Позиция<select id="sku"><option value="all">Все товары</option>
    ${days.at(-1).products.map(row => `<option value="${row.sku}"${sku === String(row.sku) ? ' selected' : ''}>${h(nameOf(row.name))}</option>`).join('')}</select></label></div>
    <div class="legend historical-legend"><span>Прогноз</span><span>Базовый прогноз</span><span>Факт</span></div>
    <div class="plot">
      ${Array.from({ length: 5 }, (_, i) => `<div class="gridline" style="bottom:${25 * i}%"><span>${scale * i}</span></div>`).join('')}
      <svg viewBox="0 0 ${chartWidth} ${chartHeight}" preserveAspectRatio="none" role="img" aria-label="Штуки за день. Сравнение продаж и прогноза.">
        <path class="line selected-day" d="M${x(active)} 0V${chartHeight}"/>
        <path class="line past" d="${path('actual')}"/><path class="line comparison" d="${path('baseline')}"/><path class="line" d="${path('forecast')}"/>
      </svg><div class="chart-date"><span>${dateOf(points[0].date)}</span><span>${dateOf(points.at(-1).date)}</span></div>
    </div>
    <p class="chart-selection">Выбрано ${dateOf(date)} · Прогноз ${number(points[active].forecast)} шт. · Базовый прогноз ${number(points[active].baseline)} шт. · Факт ${number(points[active].actual)} шт.</p>
    </section>`;
}


function forecast() {
  const title = heading('Спрос и остатки', 'Сколько порций может понадобиться до закрытия, если запас не изменится.',
    '<a href="#pricing" class="primary">Рассчитать новый товар →</a>');
  const rows = items();
  if (!rows.length) return title + '<p>У этой точки пока нет товаров.</p>';
  const hours = [...new Set([plan.time.hour, ...rows[0].ladder.map(step => step.hour)])].sort((a,b) => a-b);
  return title + rows.map(row => {
    const steps = hours.map(hour => hour === plan.time.hour ? { ...row, hour } : row.ladder.find(step => step.hour === hour));
    return `<section class="card"><div class="card-head"><div><h2>${h(row.name)}</h2>
      <p>Свободно ${row.stock} шт. · В бронях ${row.reserved} шт.</p></div>
      <button class="text" data-item="${h(row.id)}">Изменить расчёт →</button></div>
      <div class="waves hourly">${steps.map(step => `<div class="task ${step.hour === plan.time.hour ? 'current' : ''}">
        <strong>${shopTime(step.hour)}${step.hour === plan.time.hour ? ' · сейчас' : ''}</strong><b>${rub(step.price)}</b>
        <small>Спрос до закрытия · ${step.demand} шт.</small>
        <small>${step.discount ? `Со скидкой ${step.discount}% · ${step.surplus} шт.` : 'Без скидки'}</small>
      </div>`).join('')}</div></section>`;
  }).join('');
}

const newItemPresets = [
  { name: 'Матча-эклер', category: 'dessert', price: 270, stock: 10, grams: 105 },
  { name: 'Сэндвич с тунцом', category: 'savory', price: 390, stock: 7, grams: 215 },
  { name: 'Ягодный тарт', category: 'dessert', price: 310, stock: 8, grams: 145 },
  { name: 'Круассан с малиной', category: 'bakery', price: 295, stock: 9, grams: 120 },
];

function calculator() {
  const rows = items();
  const current = rows.find(row => row.id === product);
  if (!current) product = '';
  const hour = Math.min(shop().closing, Math.floor(plan.time.hour * 2) / 2);
  return heading('Расчёт скидки и добавление товара', 'Проверьте прогноз спроса и скидку для любого товара. Новый товар можно сразу добавить в ассортимент выбранной кофейни — он появится в каталоге, продажах и на витрине.') +
    `<div class="calc-layout"><form class="card calc-form" id="calculator">
      <h2>Параметры товара · ${h(shop().name)}</h2>
      <label class="wide">Товар<select id="product" name="product">
        ${option('','+ Новый товар (добавить в кофейню)',product)}${rows.map(row => option(row.id,row.name + (isCustom(row.id) ? ' · Новый' : ''),product)).join('')}</select></label>
      ${current ? '' : `<div class="wide" style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><small style="width:100%">Быстрые примеры новых товаров:</small>${newItemPresets.map((preset, i) => `<button type="button" class="secondary" style="min-height:30px;padding:4px 10px;font-size:12px" data-preset="${i}">${h(preset.name)}</button>`).join('')}</div>
        <label class="wide">Название<input name="name" required maxlength="120" value="${h(newItemPresets[0].name)}" placeholder="Например, матча-эклер"></label>
        <label class="wide">Категория<select name="category">${Object.entries(categories).map(([id,title]) => option(id,title,newItemPresets[0].category)).join('')}</select></label>`}
      <label>Обычная цена, ₽<input type="number" name="price" value="${current?.original ?? newItemPresets[0].price}" min="1" max="100000" required></label>
      <label>Свободно, шт.<input type="number" name="stock" value="${current?.stock ?? newItemPresets[0].stock}" min="0" max="10000" required></label>
      ${current ? '' : `<label>Вес, г<input type="number" name="grams" value="${newItemPresets[0].grams}" min="1" max="15000" required></label>
        <label>Время расчёта, МСК<select name="hour">${Array.from({length:2*(shop().closing-6)+1},(_,i) => 6+i/2)
          .map(t => option(t,shopTime(t),Math.max(6,hour))).join('')}</select></label>
        <label class="wide">Описание для витрины (необязательно)<input name="description" maxlength="300" placeholder="Краткий состав или описание блюда"></label>
        <button class="primary wide" type="button" id="add-new-item">+ Добавить в «${h(shop().name)}»</button>`}
      ${current ? `<label class="wide">Время расчёта, МСК<select name="hour">${Array.from({length:2*(shop().closing-6)+1},(_,i) => 6+i/2)
        .map(t => option(t,shopTime(t),Math.max(6,hour))).join('')}</select></label>
        <button class="primary wide" type="submit">Пересчитать</button>
        ${isCustom(current.id) ? `<button class="secondary wide" type="button" style="color:#9e3c28" data-delete-item="${h(current.id)}">Удалить товар из кофейни</button>` : ''}` : ''}
    </form><section class="card estimate" id="estimate" aria-live="polite"></section></div>`;
}

function simulate() {
  const form = document.querySelector('#calculator');
  const result = document.querySelector('#estimate');
  const data = new FormData(form);
  const current = items().find(row => row.id === product);
  if (!form.matches(':valid') || (!current && !data.get('name').trim())) {
    result.innerHTML = '<h2>Рекомендация</h2><p>Заполните название, цену и свободный остаток. Для товара без истории модель определит семейство аналогов и рассчитает индивидуальный спрос и скидку.</p>';
    return;
  }
  const price = Number(data.get('price')), stock = Number(data.get('stock')), hour = Number(data.get('hour'));
  const item = { name:current?.name ?? data.get('name'), category:current?.category ?? data.get('category'),
    price, stock, reserved:0, floor:current ? Math.min(current.floor,price) : Math.ceil(price / 2) };
  const local = current?.source === 'pos-rate';
  const predict = local ? salesRate([current.sales]) : ({hours}) => similarDemand(item, plan.profiles, hours);
  const family = demandFamily(item);
  const signals = { ...plan.policy, nearby:(current ?? items()[0])?.busy ? 5 : 0, writeOff:() => current?.writeOff ?? {rate:null} };
  const { demand, surplus, discount, price:final } = quote(item, shop(), { ...plan.time, hour }, predict, signals);
  const units = discount ? surplus : 0;
  const startHour = Math.max(plan.policy?.discountStart ?? 15, 15);
  const curveHours = [...new Set([startHour, startHour + 1.5, shop().closing - 3.5, shop().closing - 1.5, shop().closing - 0.5])]
    .filter(t => t >= startHour && t < shop().closing)
    .sort((a, b) => a - b);
  const curve = curveHours.map(t => ({ hour: t, ...quote(item, shop(), { ...plan.time, hour: t }, predict, signals) }));
  result.innerHTML = `<div class="result-head"><small>Рекомендованная цена</small><strong>${rub(final)}</strong>
    <p>${h(item.name)} · ${discount ? `Индивидуальная скидка −${discount}%` : 'Без скидки'}</p></div>
    <dl><div><dt>Спрос до ${shopTime(shop().closing)}</dt><dd>${demand} шт.</dd></div>
    <div><dt>Ожидаемый излишек</dt><dd>${surplus} шт.</dd></div>
    <div><dt>По обычной цене</dt><dd>${stock-units} шт.</dd></div><div><dt>Со скидкой</dt><dd>${units} шт.</dd></div>
    ${local ? '' : `<div><dt>Семейство аналогов (ML)</dt><dd>${h(FAMILY_LABELS[family] || family)}</dd></div>`}</dl>
    <p>${hour >= shop().closing ? 'Кофейня закрыта.' : !stock ? 'Свободных порций нет.' : hour < startHour ? `До ${shopTime(startHour)} уценка не применяется — все порции продаются по обычной цене.` : discount ? `Предложите ${units} шт. по ${rub(final)} (−${discount}%). Остальные ${stock - units} шт. оставьте по обычной цене.` : 'Прогноз спроса покрывает весь остаток — скидка не нужна.'}</p>
    <div class="waves hourly" style="padding:0;margin:12px 0">${curve.map(step => `<div class="task ${Math.abs(step.hour - hour) < 0.26 ? 'current' : ''}">
      <strong>${shopTime(step.hour)}</strong><b>${rub(step.price)}</b>
      <small>Спрос ${step.demand} · изл. ${step.surplus}</small>
      <small>${step.discount ? `Скидка −${step.discount}%` : 'Без скидки'}</small>
    </div>`).join('')}</div>
    <small>${local ? 'Расчёт по собственной истории продаж этой позиции в кофейне.' : 'Прогноз ансамбля CatBoost + LightGBM с учётом семейства товара, дня недели, времени до закрытия и ценовой эластичности.'}</small>
    ${current && lastAdded === current.id ? `<div class="analysis-links" style="margin-top:12px"><a class="secondary" href="#catalog">В «Товары кофеен» →</a><a class="secondary" href="#market">В «Продажи» →</a><a class="primary" href="${shopURL()}">На витрине ↗</a></div>` : ''}
    <a class="text" href="#training">Как проверяли прогноз →</a>`;
}

function archive() {
  const model = dailyModel();
  const rows = day().products.filter(row => sku === 'all' || String(row.sku) === sku);
  return heading('Архив продаж', 'Французская пекарня · Закрытые смены', `<label class="analysis-select">Дата смены<select id="day">${dates(report.bakery.days, date)}</select></label>`) +
    salesChart() +
    `<section class="card"><div class="card-head"><h2>Продажи за смену</h2><a class="text" href="/archive">Расчёт по чекам ↗</a></div>
    <div class="scroll"><table class="compact"><thead><tr><th>Товар</th><th>Прогноз</th><th>Продано</th><th>Чеков</th><th>Цена</th></tr></thead><tbody>
    ${rows.map(row => `<tr><th scope="row">${h(nameOf(row.name))}</th><td data-label="Прогноз">${number(row[model])}</td><td data-label="Продано">${row.actual}</td>
    <td data-label="Чеков">${row.market?.receipts ?? '—'}</td><td data-label="Цена">${row.market ? priceRange(row.market) : '—'}</td></tr>`).join('')}</tbody></table></div></section>
    <p>${currencyNote()}</p>`;
}

function training() {
  const { bakery, freshRetail, newProducts } = report;
  const labels = {catboost:'CatBoost',lightgbm:'LightGBM',combined:'Среднее двух прогнозов',rounded:'После округления',recommended:'Выбор по времени',baseline:'Базовый прогноз'};
  const scores = (title, values) => `<section class="card"><div class="card-head"><h2>${title}</h2></div>
    <div class="scroll"><table class="compact"><thead><tr><th>Расчёт</th><th>MAE</th><th>RMSE</th><th>WAPE</th></tr></thead><tbody>
    ${Object.entries(labels).filter(([id]) => values[id]).map(([id,label]) => {
      const row = values[id];
      return `<tr><th scope="row">${label}</th><td data-label="MAE">${number(row.mae)}</td><td data-label="RMSE">${number(row.rmse)}</td><td data-label="WAPE">${row.wape == null ? '—' : number(row.wape)+'%'}</td></tr>`;
    }).join('')}</tbody></table></div></section>`;
  const source = (dataset, text) => `<article class="card methods"><h2>${h(dataset.name)}</h2>
    <p>${number(dataset.history.rows)} строк · ${period(dataset.history)}</p>
    <p>Обучение · ${period(dataset.train)}<br>Проверка · ${period(dataset.test)}</p><p>${text}</p>
    <a class="text" href="${h(dataset.url)}" target="_blank" rel="noopener">Источник данных ↗</a></article>`;
  const score = newProducts.metrics.rounded;
  return heading('Обучение моделей','Данные, проверка и ограничения прогноза', '<a class="primary" href="#pricing">Проверить новый товар →</a>') +
    `<section class="card methods"><h2>Как рассчитывается спрос на новинки</h2>
      <p>CatBoost и LightGBM обучены на ${number(newProducts.train.rows)} примерах для ${newProducts.items} позиций за период ${period(newProducts.train)}. Один пример — продажи одного товара от выбранного времени до закрытия.</p>
      <p>Название и категория определяют группу похожих товаров. Обе модели учитывают эту группу, день недели и время до закрытия. Приложение усредняет прогнозы в штуках и округляет до целого. После поступления истории с кассы используется собственный темп продаж товара.</p>
      <p>Проверка · ${period(newProducts.test)}. Взяли ${number(newProducts.test.rows)} примеров для трёх товаров, которых модели не видели при обучении. Это слойка с яблоком, флан и сэндвич с ветчиной и сыром.</p>
      <p class="caution"><strong>Ошибка в среднем ${number(score.mae)} шт.</strong> Сумма абсолютных ошибок составляет ${number(score.wape)}% от объёма продаж. При небольших остатках перепроверьте рекомендацию вручную. Точность на новых кофейнях ещё не измерена.</p>
    </section>` + scores('Товары без собственной истории',newProducts.metrics) +
    `<section class="card methods"><h2>Как читать таблицы</h2><p>MAE показывает среднюю абсолютную ошибку, RMSE сильнее учитывает крупные промахи. WAPE сравнивает сумму абсолютных ошибок с объёмом продаж. Чем меньше значение, тем точнее прогноз.</p></section>
    <div class="dataset-grid">${source(bakery,'Для архива используются отдельные модели с историей продаж каждой позиции. Они сравниваются на более ранних сменах.')}
    ${source(freshRetail,'Отдельная проверка на розничных магазинах. Объёмы нормированы и не измеряются в штуках. Эти данные не задают цены в кофейнях.')}</div>
    <section class="card methods"><h2>Выбор модели для архива</h2>
    <p>Период выбора · ${period(bakery.selection.daily)}. План выпуска рассчитывает ${forecastNames[primaryForecast(bakery)]}. До начала уценки работает ${forecastNames[primaryForecast(bakery,'evening',7)]}, после начала — ${forecastNames[primaryForecast(bakery,'evening',bakery.markdownStartHour)]}.</p>
    <a class="text" href="#archive">Открыть архив смен →</a></section>` +
    scores('Архив · восемь позиций за день',bakery.showcaseMetrics) + scores('Пекарня · все позиции за день',bakery.metrics) +
    scores('Пекарня · прогноз с 07:00 до 20:00',bakery.intradayMetrics) + scores('Пекарня · вечерние продажи',bakery.eveningMetrics) +
    scores('FreshRetailNet · нормированные продажи',freshRetail.metrics);
}

async function render(refresh = false) {
  const id = ++sequence;
  const page = view();
  if (!extraPages.has(page)) return;
  const header = topBar.querySelector('.shop');
  main.setAttribute('aria-busy','true');
  try {
    if (page === 'archive' || page === 'training') {
      header.innerHTML = '<strong>ReLoop AI</strong><span>Данные и прогнозы</span>';
      if (!report) report = await api('/api/insights');
      if (id !== sequence) return;
      date ||= report.bakery.days.at(-1).date;
      main.innerHTML = page === 'training' ? training() : archive();
      return;
    }
    if (!plan || refresh) {
      const data = await api('/api/plan', {headers:key ? {Authorization:'Bearer ' + key} : {}});
      if (id !== sequence) return;
      plan = data;
    }
    if (page !== 'market' && (!shop() || selected === 'all')) selected = plan.shops[0]?.id;
    if (page === 'market' && selected !== 'all' && !shop()) selected = plan.shops[0]?.id;
    if (!plan.shops.length) {
      header.innerHTML = '';
      main.innerHTML = '<section class="card methods"><h1>Пока нет кофеен</h1><p>Подключите каталог заведения.</p><button id="refresh" class="secondary">Обновить</button></section>';
      return;
    }
    const shopOptions = (page === 'market' ? `<option value="all"${selected === 'all' ? ' selected' : ''}>Все кофейни</option>` : '') +
      plan.shops.map(row => option(row.id, row.name, selected)).join('');
    header.innerHTML = `<label class="analysis-select">Кофейня<select id="shop-filter">${shopOptions}</select></label>`;
    document.querySelector('#cafe-link').href = shopURL();
    main.innerHTML = page === 'market' ? marketView() : page === 'pricing' ? calculator() : page === 'stock' ? forecast() : overview();
    if (page === 'pricing') simulate();
  } catch (error) {
    if (id !== sequence) return;
    header.innerHTML = '';
    if (error.status === 401) {
      main.innerHTML = `<form id="login" class="card calc-form"><h2>Вход в аналитику</h2><label class="wide">Ключ кабинета<input type="password" name="key" required></label>
        ${key ? '<p class="wide" role="alert">Проверьте ключ</p>' : ''}<button class="primary wide">Войти</button></form>`;
    } else main.innerHTML = `<section class="card methods"><p>${h(error.message)}</p><button id="refresh" class="secondary">Повторить</button></section>`;
  } finally { if (id === sequence) main.setAttribute('aria-busy','false'); }
}

function selectShop(nextShop) {
  selected = nextShop;
  product = '';
  const url = new URL(location.href);
  if (selected && selected !== 'all') url.searchParams.set('shop', selected);
  else url.searchParams.delete('shop');
  history.replaceState(null, '', url);
  render();
}

topBar.addEventListener('change', event => {
  if (event.target.id !== 'shop-filter') return;
  selectShop(event.target.value);
  document.querySelector('#shop-filter')?.focus();
});
main.addEventListener('change', event => {
  if (!extraPages.has(view())) return;
  if (event.target.id === 'day') date = event.target.value;
  else if (event.target.id === 'sku') sku = event.target.value;
  else if (event.target.id === 'product') product = event.target.value;
  else if (event.target.id === 'market-shop') { selectShop(event.target.value); document.getElementById('market-shop')?.focus(); return; }
  else if (event.target.id === 'market-hour') marketHour = event.target.value;
  else return;
  render();
  document.getElementById(event.target.id)?.focus();
});
main.addEventListener('input', event => {
  if (event.target.closest('#calculator') && event.target.id !== 'product') simulate();
});
main.addEventListener('submit', event => {
  event.preventDefault();
  if (event.target.id === 'login') { key = event.target.elements.key.value.trim(); render(true); }
  else {
    simulate();
    document.querySelector('#estimate').scrollIntoView({ block:'nearest' });
  }
});
main.addEventListener('click', async event => {
  if (event.target.closest('#refresh')) return render(true);
  if (event.target.closest('a[href="#pricing"]')) { product = ''; lastAdded = null; }
  const presetBtn = event.target.closest('[data-preset]');
  if (presetBtn) {
    const preset = newItemPresets[Number(presetBtn.dataset.preset)];
    const form = document.querySelector('#calculator');
    if (preset && form) {
      form.elements.name.value = preset.name;
      form.elements.category.value = preset.category;
      form.elements.price.value = preset.price;
      form.elements.stock.value = preset.stock;
      if (form.elements.grams) form.elements.grams.value = preset.grams;
      simulate();
    }
    return;
  }
  const addBtn = event.target.closest('#add-new-item');
  if (addBtn) {
    const form = document.querySelector('#calculator');
    if (!form?.reportValidity()) return;
    const data = new FormData(form);
    const name = String(data.get('name') || '').trim();
    if (!name) return feedback('Укажите название товара', true);
    addBtn.disabled = true;
    try {
      const created = await api('/api/plan', {
        method: 'POST',
        headers: key ? { Authorization: 'Bearer ' + key } : {},
        body: {
          action: 'add',
          shop: selected,
          name,
          category: data.get('category'),
          price: Number(data.get('price')),
          stock: Number(data.get('stock')),
          grams: Number(data.get('grams')) || 140,
          description: String(data.get('description') || '').trim(),
        },
      });
      plan = created;
      product = created.id;
      lastAdded = created.id;
      render();
      feedback(`«${name}» добавлен в «${shop().name}»`);
    } catch (error) {
      feedback(error.message, true);
      addBtn.disabled = false;
    }
    return;
  }
  const delBtn = event.target.closest('[data-delete-item]');
  if (delBtn) {
    const id = delBtn.dataset.deleteItem;
    delBtn.disabled = true;
    try {
      const updated = await api('/api/plan', {
        method: 'POST',
        headers: key ? { Authorization: 'Bearer ' + key } : {},
        body: { action: 'delete', id },
      });
      plan = updated;
      if (product === id) product = '';
      if (lastAdded === id) lastAdded = null;
      render();
      feedback('Товар удалён из кофейни');
    } catch (error) {
      feedback(error.message, true);
      delBtn.disabled = false;
    }
    return;
  }
  if (event.target.closest('#approve-market-prices')) {
    approvedPrices.add(`${selected}:${marketHour}`);
    render();
    feedback('Цены утверждены в демо');
    return;
  }
  const button = event.target.closest('[data-item]');
  if (button) {
    if (button.dataset.shop) selected = button.dataset.shop;
    product = button.dataset.item;
    location.hash = 'pricing';
  }
});
export function switchPage(page) {
  ++sequence;
  main.setAttribute('aria-busy','false');
  if (extraPages.has(page)) {
    main.innerHTML = '<section class="card methods">Загружаем данные…</section>';
    render(true);
  }
}
