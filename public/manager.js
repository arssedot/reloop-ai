import { extraPages, switchPage } from './catalog-plan.js';
import { batches, hours, originalPlan, scenarios, shift, subscriptionFee, sum, supply, validPlan } from './shift.js';
import { feedback, rub, shopTime } from './ui.js';
import { moscowTime, quote, MIN_DISCOUNT_HOUR } from './pricing-model.js';

// Support Telegram menu buttons issued before the storefront moved.
if (/(?:^#|&)tgWebApp(?:Data|Version|Platform)=/.test(location.hash)) {
  location.replace('/market' + location.search + location.hash);
}

const paths = {
  catalog:'M3 4h14v9a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6z M17 6h2a3 3 0 0 1 0 6h-2',
  pricing:'M19 5L5 19 M9 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0 M19 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  archive:'M3 4h18v5H3z M5 9v12h14V9 M10 13h4',
  training:'M3 8l9-5 9 5-9 5z M6 10v7l6 4 6-4v-7 M21 8v8',
  overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  forecast:'M3 3v18h18 M6 15l5-6 4 3 6-8 M16 4h5v5',
  production:'M4 3h16v18H4z M4 8h16 M8 5.5h.2 M12 5.5h.2 M7 11h10v7H7z',
  supply:'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5 M12 12v10 M7.5 4.5l9 5',
  market:'M3 10l2-7h14l2 7a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0 M5 13v8h14v-8 M10 21v-5h4v5',
  analytics:'M10 3a9 9 0 1 0 11 11H10z M14 2v8h8a9 9 0 0 0-8-8z',
  check:'M4 12l5 5L20 6', next:'M5 12h14m-6-6 6 6-6 6', close:'M6 6l12 12M6 18 18 6',
  menu:'M3 5h18M3 12h18M3 19h18', external:'M5 19 19 5M6 5h13v13',
  reset:'M3 11a9 9 0 1 1 2 7M3 4v7h7',
  plan:'M9 5H5v16h14V5h-4 M9 3h6v4H9z M8 14l3 3 5-6',
  spark:'M10 3Q9 11 2 12q7 1 8 9 1-8 8-9-7-1-8-9z M19 2v6 M16 5h6',
  up:'M4 17l6-6 4 4 7-9 M14 6h7v7', down:'M4 7l6 6 4-4 7 9 M14 18h7v-7',
  edit:'M4 16 17 3l4 4L8 20l-5 1z M14 6l4 4', cash:'M7 21V3h7a5 5 0 0 1 0 10H4m0 4h11',
  help:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M9 9a3 3 0 1 1 4 3q-1 .5-1 2 M12 17v.2',
};
const icon = key => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${paths[key]}"/></svg>`;
const modules = new Map([
  ['overview','Обзор смены'],['forecast','Прогноз спроса'],['production','Производство'],
  ['supply','Закупки'],['market','Продажи'],['analytics','Аналитика'],
]);
const rail = document.querySelector('#rail');
const main = document.querySelector('#main');
const modal = document.querySelector('dialog');
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
rail.innerHTML = `<a href="#overview" class="brand"><img src="/brand.png" alt="">ReLoop<span>AI</span></a>
  <nav aria-label="Управление пекарней"><small>Рабочее место</small>
  ${[...modules].map(([key,title]) => `<a href="#${key}">${icon(key)}${title}</a>`).join('')}
  <small>Кофейни</small>
  <a href="#catalog">${icon('catalog')}Товары кофеен</a>
  <a href="#pricing">${icon('pricing')}Расчёт скидки</a>
  <a href="/market">${icon('market')}Витрина гостей ${icon('external')}</a>
  <a id="cafe-link" href="/demo/business">${icon('catalog')}Меню кофейни ${icon('external')}</a>
  ${local ? `<a href="/business">${icon('plan')}Выдача заказов</a>` : ''}
  <small>Данные</small>
  <a href="#archive">${icon('archive')}Архив</a>
  <a href="#training">${icon('training')}Обучение моделей</a></nav>
  <div class="rail-foot"><button data-act="help">${icon('help')}Как устроено демо</button>
  <button data-act="reset">${icon('reset')}Сбросить демо</button></div>`;
document.querySelector('#top').innerHTML = `<button id="menu" aria-label="Меню" aria-controls="rail" aria-expanded="false">${icon('menu')}</button>
  <div class="shop"><img src="/brand.png" alt="ReLoop AI">${icon('market')}<strong>Тёплая печь</strong><span>Нижний Новгород</span></div>
  <button class="demo" data-act="help"><i></i>Демо</button><div class="profile"><b>АК</b><div>Анна Крылова<small>Управляющая</small></div></div>`;

const shiftHeader = document.querySelector('#top .shop').innerHTML;
const storageKey = 'reloop:shift:v1';
let state = { plan:originalPlan };
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (validPlan(saved?.plan)) state = saved;
} catch { /* Session-only if storage is unavailable. */ }
let view, rows, selected = -1, scenario = 2;
const total = field => sum(rows.map(r => r[field]));
const signed = n => n > 0 ? `+${n}` : String(n).replace('-', '−');
const delta = n => `<span class="delta ${n < 0 ? 'decrease' : n === 0 ? 'equal' : ''}">${signed(n)}</span>`;
const action = (id, text, glyph = 'check', style = 'primary') =>
  `<button class="${style}" data-act="${id}">${icon(glyph)}${text}</button>`;
const title = (heading, sub, actions = '') => `<div class="heading"><div><h1>${heading}</h1><p>${sub}</p></div>${actions}</div>`;
const card = (glyph, name, value, note, color) => `<article class="card metric">
  <div><span class="tile ${color}">${icon(glyph)}</span>${name}</div>
  <strong>${value}</strong><small>${note}</small></article>`;
const table = (labels, body, foot = '') => `<div class="scroll"><table><thead><tr>${labels.map(l => `<th scope="col">${l}</th>`).join('')}</tr></thead>
  <tbody>${body}</tbody>${foot ? `<tfoot><tr>${foot}</tr></tfoot>` : ''}</table></div>`;
const product = row => `<span class="product"><i aria-hidden="true" class="pic pic${row.id}"></i>${row.name}</span>`;
const planButton = () => state.approved ? action('edit','Изменить план','edit','secondary') : action('edit','Утвердить план');
const status = () => state.approved ? '<span class="tag">Утверждён</span>' : '<span class="tag pending">Черновик</span>';
function planTable() {
  return `<section class="card"><div class="card-head"><h2>План выпуска ${status()}</h2>
    ${action('edit','Изменить','edit','text')}</div>
    ${table(['Позиция','Сейчас, шт.','Прогноз','План','Изменение','К прогнозу'],
      rows.map(r => `<tr><th>${product(r)}</th><td>${r.current}</td><td>${r.demand}</td><td><strong>${r.quantity}</strong></td>
        <td>${delta(r.quantity - r.current)}</td><td>${r.shortage ? `Дефицит ${r.shortage}` : `Запас ${r.surplus}`}</td></tr>`).join(''),
      `<th>Всего</th><td>${total('current')}</td><td>${total('demand')}</td><td>${total('quantity')}</td><td>${delta(total('quantity') - total('current'))}</td><td>${signed(total('quantity') - total('demand'))} шт.</td>`)}
    </section>`;
}

function chartData() {
  const list = selected < 0 ? rows : [rows[selected]];
  return hours.map((hour,i) => ({ hour, demand:sum(list.map(r => r.hourly[i])), sales:sum(list.map(r => r.sales[i])) }));
}
function chart() {
  const points = chartData();
  const step = Math.ceil(Math.max(...points.flatMap(p => [p.demand,p.sales])) / 4);
  const y = n => 160 - 40 * n / step;
  function curve(field) {
    return points.map((point,i) => {
      if (!i) return `M0 ${y(point[field])}`;
      const mid = i*50 - 25;
      return `C${mid} ${y(points[i-1][field])} ${mid} ${y(point[field])} ${i*50} ${y(point[field])}`;
    }).join('');
  }
  return `<section class="card graph"><div class="card-head"><h2>Спрос по часам</h2>
    <select aria-label="Позиция на графике" id="sku"><option value="-1">Все позиции</option>${rows.map(r => `<option value="${r.id}" ${selected === r.id ? 'selected':''}>${r.name}</option>`).join('')}</select></div>
    <div class="legend"><span>Прогноз, шт.</span><span>Продажи в похожую смену</span></div>
    <div class="plot">
    ${Array.from({length:5}, (_,i) => `<div class="gridline" style="bottom:${25*i}%"><span>${step*i}</span></div>`).join('')}
    <svg viewBox="0 0 650 160" preserveAspectRatio="none" aria-hidden="true">
      <defs><linearGradient id="wash" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#35be8b" stop-opacity=".29"/><stop offset="1" stop-color="#35be8b" stop-opacity=".01"/></linearGradient></defs>
      <path d="${curve('demand')}L650 160H0Z" fill="url(#wash)"/>
      <path class="line past" d="${curve('sales')}"/><path class="line" d="${curve('demand')}"/>
    </svg>
    ${points.map(({hour,demand,sales},i) => `<div class="point" tabindex="0" style="left:${100*i/13}%;--level:${100*demand/(4*step)}%">
      <small>${shopTime(hour)}</small><span class="tooltip">${shopTime(hour)} · Прогноз ${demand}<br>Продажи ${sales}</span></div>`).join('')}
    </div></section>`;
}
function advice() {
  const top = rows.filter(r => r.quantity !== r.current).sort((a,b) => Math.abs(b.quantity-b.current)-Math.abs(a.quantity-a.current)).slice(0,3);
  return `<section class="card advice"><h2>${icon('spark')}Приоритеты смены</h2>
    ${top.map(r => `<div class="suggest"><span class="tile ${r.quantity > r.current ? 'mint' : 'peach'}">${icon(r.quantity > r.current ? 'up' : 'down')}</span>
      <div><strong>${r.name}</strong><small>${r.current} → ${r.quantity} шт. в плане</small></div>${delta(r.quantity-r.current)}</div>`).join('') || '<p>План совпадает с текущим выпуском.</p>'}
    <button class="text" data-act="explain">Как рассчитан план ${icon('next')}</button></section>`;
}
function overview() {
  const before = sum(rows.map(r => Math.max(0, r.demand - r.current)));
  return title('Обзор смены','Пекарня · Продажи с 07:00 до 21:00', planButton()) +
    `<section class="metrics">
      ${card('forecast','Прогноз спроса',total('demand')+' <em>шт.</em>','По пяти позициям','mint')}
      ${card('plan','План выпуска',total('quantity')+' <em>шт.</em>',signed(total('quantity')-total('current'))+' шт. к текущему выпуску','blue')}
      ${card('supply','Дефицит',total('shortage')+' <em>шт.</em>', 'До пересмотра плана · '+before+' шт.','peach')}
      ${card('cash','Выручка за смену',rub(total('revenue')),'Прогноз без вечерних скидок','lemon')}
    </section><div class="overview-grid">${chart()}${advice()}</div>` + planTable();
}
function forecast() {
  const unavailable = rows.filter(r => r.soldOut >= 0);
  return title('Прогноз спроса','Forecast · Почасовой прогноз и продажи в сопоставимую смену',action('explain','О расчёте','help','secondary')) +
    chart() + `<section class="card"><div class="card-head"><h2>Когда закончился товар</h2></div>
    <p class="note">${unavailable.map(r => `${r.name} — с ${shopTime(hours[r.soldOut]+1)}`).join(' · ')}. Продажи после исчерпания запаса не отражают весь спрос.</p>
    ${table(['Час','Продажи, шт.','Прогноз, шт.','Разница'],chartData().map(p => `<tr><th>${shopTime(p.hour)} – ${shopTime(p.hour+1)}</th><td>${p.sales}</td><td>${p.demand}</td><td>${delta(p.demand-p.sales)}</td></tr>`).join(''))}</section>`;
}
function production() {
  const waves = batches(rows);
  const oven = sum(waves.flat().filter(t => !t.station).map(t => t.duration));
  return title('Производство','Production · До трёх партий на позицию, одна печь и стол сборки',planButton()) +
    `<section class="card"><div class="card-head"><h2>График партий ${status()}</h2><strong>Печь · ${oven} мин</strong></div>
    <div class="waves">${waves.map((wave,i) => `<div><h3>${['Утро','День','Вечер'][i]} · ${sum(wave.map(t => t.quantity))} шт.</h3>
    ${wave.map(t => `<div class="task"><small>${shopTime(t.from/60)} – ${shopTime(t.until/60)} · ${t.station ? 'Сборка':'Печь'}</small><strong>${t.name}</strong><b>${t.quantity} шт.</b></div>`).join('') || '<p>Нет партий</p>'}</div>`).join('')}</div></section>` + planTable();
}
function supplyPage() {
  const list = supply(rows);
  const kg = n => n.toLocaleString('ru-RU');
  return title('Закупки','Supply · Потребность по плану выпуска с округлением до упаковки',
    !state.approved ? planButton() : state.ordered ? '<span class="tag">Заявка утверждена</span>' : action('order','Утвердить заявку')) +
    `<section class="card"><div class="card-head"><h2>Заявка на сырьё</h2><strong>${rub(sum(list.map(i => i.amount)))}</strong></div>
    <p class="note">${!state.approved ? 'Утвердите выпуск, чтобы согласовать закупку. ' : ''}Сначала используйте молоко с остаточным сроком один день.</p>` +
    table(['Ингредиент','Нужно, кг','На складе, кг','Срок','Упаковка, кг','Заказать, кг','Стоимость'],
      list.map(item => `<tr><th>${item.name}</th><td>${kg(item.required)}</td><td>${kg(item.remaining)}</td><td>${item.lifetime}</td><td>${kg(item.pack)}</td><td><strong>${kg(item.order)}</strong></td><td>${rub(item.amount)}</td></tr>`).join('')) +
    `</section><section class="card"><div class="card-head"><h2>Техкарты · граммы на изделие</h2></div>` +
    table(['Позиция','План',...list.map(i=>i.name)],rows.map(r => `<tr><th>${product(r)}</th><td>${r.quantity}</td>${r.recipe.map(q=>`<td>${q || '—'}</td>`).join('')}</tr>`).join('')) + '</section>';
}

// Discounts come from the demand model per product and only from 15:00,
// not from one flat percentage applied to every item.
function marketQuotes() {
  const now = moscowTime(Date.now()).hour;
  const chosen = state.markdownHour === undefined || state.markdownHour === 'now' ? now : Number(state.markdownHour);
  const hour = Math.min(20, Math.floor(chosen));
  const quotes = rows.map(r => {
    const slot = Math.max(0, hour - hours[0]);
    const sold = Math.min(r.quantity, sum(r.hourly.slice(0, slot)));
    const remaining = sum(r.hourly.slice(slot));
    const item = { stock: Math.max(0, r.quantity - sold), reserved: 0, price: r.price, floor: Math.ceil(r.price / 2) };
    return { ...r, original: r.price, ...quote(item, { closing: hours.at(-1) + 1 }, { weekday: moscowTime(Date.now()).weekday, hour }, () => ({ demand: remaining, source: 'shift' })) };
  });
  return { hour, quotes };
}

function market() {
  const { hour, quotes } = marketQuotes();
  const selectedHour = state.markdownHour ?? 'now';
  const surplus = quotes.reduce((n, r) => n + (r.discount ? r.surplus : 0), 0);
  const pairs = Math.min(quotes[0].discount ? quotes[0].surplus : 0, quotes[1].discount ? quotes[1].surplus : 0);
  const waiting = hour < MIN_DISCOUNT_HOUR ? `<p class="note">Скидки начинаются с ${shopTime(MIN_DISCOUNT_HOUR)}. До этого времени все товары продаются по обычной цене.</p>` : '';
  return title('Вечерние продажи','Market · Скидка считается моделью для каждого товара отдельно',
    `<a class="primary" href="/market">Витрина гостей ${icon('external')}</a>`) +
    `<section class="card"><div class="card-head"><h2>Со скидкой · ${surplus} шт.</h2>
      <select aria-label="Время расчёта" id="markdown-hour">${[['now','Сейчас'], ...[15,16,17,18,19,20].map(h => [String(h), shopTime(h)])].map(([v, l]) => `<option value="${v}" ${String(selectedHour) === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    ${waiting}
    ${table(['Позиция','Излишек','Обычная цена','Цена сейчас','Скидка'],quotes.map(r=>
      `<tr><th>${product(r)}</th><td>${r.discount ? r.surplus : 0} шт.</td><td>${rub(r.original)}</td><td>${rub(r.price)}</td><td>${r.discount ? '−' + r.discount + '%' : '—'}</td></tr>`).join(''))}
    <div class="card-head"><strong>Набор «Круассан и слойка» · до ${pairs} шт.</strong>
    ${state.priced ? '<span class="tag">Цены утверждены</span>' : surplus ? action('prices','Утвердить цены') : ''}</div>
    <p class="note">Скидка зависит от прогноза спроса до закрытия и размера излишка по каждой позиции. Утверждение сохраняет пример в этом браузере. Витрина Telegram работает на отдельном демо-каталоге.</p></section>
    <a class="text" href="#pricing">Рассчитать цену нового товара →</a>
    <a class="text" href="/demo/pricing">Как скорость продаж и списания меняют скидку ${icon('next')}</a>`;
}
function analytics() {
  const item = scenarios[scenario];
  const change = item.profit - scenarios[0].profit;
  return title('Аналитика','Analytics · Расчётные сценарии за месяц из бизнес-плана',
    `<div class="analysis-links"><a class="text" href="#training">Обучение моделей →</a><select aria-label="Сценарий" id="scenario">${scenarios.map((s,i)=>`<option value="${i}" ${i===scenario?'selected':''}>${s.name}</option>`).join('')}</select></div>`) +
    `<div class="metrics">
    ${card('cash','Выручка',rub(item.revenue),'За месяц','mint')}
    ${card('supply','Расходы',rub(item.expenses),scenario ? `Включая подписку ${rub(subscriptionFee)}` : 'До внедрения','peach')}
    ${card('forecast','Чистая прибыль',rub(item.profit),`Прирост ${rub(change)}`,'blue')}
    ${card('analytics','Рентабельность',item.margin+'%','Цель от 10%','lemon')}</div>
    ${scenario===2?`<section class="card"><div class="card-head"><h2>Из чего складывается прирост прибыли</h2></div>
    <div class="drivers">${['Снижение дефицита','Продажа остатков','Цена и ассортимент','Сокращение выпуска','Закупки и порча','Сверхурочные','Подписка'].map((name,i)=>{
      const value = [45000,27000,20000,27000,17000,13000,-subscriptionFee][i];
      return `<div>${name}<div><i style="width:${Math.abs(value)/500}%;background:${value<0?'#ec9b6a':'#21936b'}"></i></div><b>${rub(value)}</b></div>`;
    }).join('')}</div></section>`:''}
    <section class="card"><div class="card-head"><h2>Маржа по позициям за смену</h2></div>
    <p class="note">Выручка по прогнозу минус переменные затраты на весь план выпуска. Изменения смены влияют только на эту таблицу.</p>
    ${table(['Позиция','Цена','Затраты за шт.','Выручка','Маржа'],rows.map(r=>`<tr><th>${product(r)}</th><td>${rub(r.price)}</td><td>${rub(r.cost)}</td><td>${rub(r.revenue)}</td><td>${rub(r.contribution)}</td></tr>`).join(''),
      `<th>Всего</th><td></td><td></td><td>${rub(total('revenue'))}</td><td>${rub(total('contribution'))}</td>`)}</section>`;
}

function render() {
  const hash = location.hash.slice(1);
  view = modules.has(hash) || extraPages.has(hash) ? hash : 'overview';
  rows = shift(state.plan);
  for (const link of rail.querySelectorAll('nav a')) {
    if (link.hash === '#'+(view === 'stock' ? 'catalog' : view)) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  document.title = (modules.get(view) ?? extraPages.get(view))+' · ReLoop AI';
  document.body.classList.toggle('additional',extraPages.has(view));
  switchPage(view);
  if (extraPages.has(view)) return;
  document.querySelector('#top .shop').innerHTML = shiftHeader;
  main.innerHTML = ({ overview, forecast, production, supply:supplyPage, market, analytics })[view]();
  for (const grid of main.querySelectorAll('table')) {
    const labels = [...grid.tHead.rows[0].cells].map(cell => cell.textContent);
    if (labels.length < 5) continue;
    grid.classList.add('compact');
    for (const cell of grid.querySelectorAll('td')) cell.dataset.label = labels[cell.cellIndex];
  }
}

function save(message) {
  try { localStorage.setItem(storageKey,JSON.stringify(state)); }
  catch { message += ' · Только до перезагрузки страницы'; }
  render();
  feedback(message);
}

function showDialog(name, body, buttons = '') {
  modal.innerHTML = `<form><div class="card-head"><h2 id="modal-heading">${name}</h2><button type="button" aria-label="Закрыть" data-act="close">${icon('close')}</button></div>
    ${body}<div class="buttons">${buttons || action('close','Понятно')}</div></form>`;
  modal.showModal();
}
const actions = {
  close: () => modal.close(),
  help: () => showDialog('Как устроено демо',`<p>Перед вами учебная смена одной пекарни. Начните с прогноза, проверьте партии и утвердите план. В разделе «Закупки» появится заявка на сырьё.</p>
    <p>Дневные объёмы и месячные сценарии взяты из презентации ReLoop AI. Почасовые продажи, техкарты и цены смоделированы. Решения хранятся в этом браузере.</p>
    <p>Для товаров кофеен доступны расчёт скидки и прогноз по похожим позициям. В разделе «Данные» можно открыть архив и проверить качество моделей.</p>
    <p>Витрина гостей и выдача заказов используют собственные данные. Изменения плана не отправляют заявки поставщикам и не меняют цены гостей.</p>`),
  explain: () => showDialog('Как рассчитан план',`<p>В примере из презентации при выпуске 400 шт. не хватает 28 сэндвичей и 14 багетов. При этом у трёх других позиций остаются излишки.</p>
    <p>Предложенный выпуск — 392 шт. на 371 ожидаемую продажу. Резерв в 21 шт. распределён между пятью позициями. Почасовой график иллюстрирует этот прогноз.</p>
    <p>В вашем плане ${total('quantity')} шт. Ожидаемые остатки составляют ${total('surplus')} шт., дефицит — ${total('shortage')} шт. Выручка равна сумме продаж по полной цене в пределах выпуска и спроса по каждому товару.</p>`),
  edit: () => showDialog('План выпуска',`<p>Укажите от 0 до 150 шт. на позицию. Изменение плана отменяет согласование закупки и цен.</p>
    ${rows.map(r=>`<label>${product(r)}<input name="qty" type="number" min="0" max="150" value="${r.quantity}" required></label>`).join('')}
    <output>Всего ${total('quantity')} шт.</output>`, '<button value="draft" class="secondary">В черновик</button><button value="approve" class="primary">Утвердить</button>'),
  order: () => showDialog('Утвердить закупку?',`<p>Сумма по заявке ${rub(sum(supply(rows).map(i=>i.amount)))}. Поставщик не получит заказ.</p>`,'<button class="primary" value="order">Утвердить</button>'),
  prices: () => showDialog('Подтвердить скидку?',`<p>Цены будут согласованы только в демонстрационной смене.</p>`,'<button class="primary" value="prices">Утвердить</button>'),
  reset: () => showDialog('Сбросить демо?',`<p>План смены вернётся к исходному примеру. Согласования этой смены будут удалены.</p>`,'<button class="primary" value="reset">Сбросить</button>'),
};
const menu = document.querySelector('#menu');
function toggleMenu(open) {
  document.body.classList.toggle('open',open);
  menu.setAttribute('aria-expanded',String(open));
}
document.addEventListener('click', event => {
  if (menu.contains(event.target)) return toggleMenu(!document.body.classList.contains('open'));
  const closeMenu = document.body.classList.contains('open');
  toggleMenu(false);
  if (closeMenu && !rail.contains(event.target)) return;
  const button = event.target.closest('[data-act]');
  if (button) {
    event.preventDefault();
    actions[button.dataset.act]();
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') toggleMenu(false);
});
modal.addEventListener('input', () => {
  const values = new FormData(modal.querySelector('form')).getAll('qty').map(Number);
  modal.querySelector('output').textContent = `Всего ${sum(values)} шт.`;
});
modal.addEventListener('submit', event => {
  event.preventDefault();
  const kind = event.submitter?.value;
  modal.close();
  if (kind === 'reset') {
    state = { plan:originalPlan };
    selected = -1;
    scenario = 2;
    save('Исходные значения восстановлены');
  } else if (kind === 'order' && state.approved) {
    state.ordered = true;
    save('Заявка утверждена в демо');
  } else if (kind === 'prices') {
    state.priced = true;
    save('Цены утверждены в демо');
  } else if (kind === 'draft' || kind === 'approve') {
    const plan = new FormData(event.target).getAll('qty').map(Number);
    if (!validPlan(plan)) return;
    if (kind === 'draft' || plan.some((q,i) => q !== state.plan[i])) state = {};
    state.plan = plan;
    state.approved = kind === 'approve';
    save(state.approved ? 'План утверждён' : 'Черновик сохранён');
  }
});
main.addEventListener('change', event => {
  if (extraPages.has(view)) return;
  const {id,value} = event.target;
  if (id === 'sku') selected = Number(value);
  if (id === 'scenario') scenario = Number(value);
  if (id === 'discount') {
    state.discount = Number(value);
    state.priced = false;
    save('Скидка изменена в черновике');
  } else render();
  document.getElementById(id)?.focus({preventScroll:true});
});
window.addEventListener('hashchange', () => {
  modal.close();
  render();
  window.scrollTo(0,0);
});
render();
