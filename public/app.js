import { allergens, api, categories, feedback, h, mapLink, mapWidget, number, orderStates, rub, shopTime, time } from './ui.js';
import { archivePhoto, currencyNote, dateOf, dates, nameOf, photoAttribution, priceRange } from './history.js';

const telegram = window.Telegram?.WebApp;
telegram?.ready();
if (telegram?.initData) telegram.expand();
const request = (path, options = {}) => api(path, { ...options, headers: telegram?.initData ? { 'X-Telegram-Init-Data': telegram.initData } : {} });
const content = document.querySelector('#content');
const dialog = document.querySelector('#offer-dialog');
const nav = document.querySelector('.navigation');
const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
let catalog, orders = [], distances = null, category = 'all', view = 'catalog', selectedMap = null;
let loadSequence = 0;
let archiveDay;

const botLink = () => `https://t.me/${h(catalog.bot.replace(/^@/, ''))}`;
const signin = () => `<section class="empty"><h2>Войдите через Telegram</h2><p>Откройте витрину в боте, чтобы бронировать, сохранять профиль и получать уведомления.</p><a class="button primary" href="${botLink()}">Открыть бота ↗</a></section>`;
const distance = shop => distances ? `${number(distances[shop.id])} км · ` : '';
const shopFor = offer => catalog.shops.find(shop => shop.id === offer.shop);
const visibleOffers = () => catalog.offers.filter(offer => category === 'all' || offer.category === category)
  .sort((a,b) => distances ? distances[a.shop] - distances[b.shop] : 0);

const photoTiles = [
  ['cinnamon-roll', 'strelka-roll'], ['pain-au-chocolat'], ['brioche', 'sormovo-brioche'],
  ['pesto-panini', 'strelka-panini'], ['mushroom-quiche', 'sormovo-quiche'], ['turkey-ciabatta', 'volga-ciabatta'],
  ['raspberry-tart', 'volga-tart'], ['walnut-brownie'], ['carrot-cake'],
];

function foodPhoto(offer) {
  const tile = photoTiles.findIndex(ids => ids.includes(offer.id));
  const placement = tile >= 0 ? ` style="--photo-x:${(tile % 3) * 50}%;--photo-y:${Math.floor(tile / 3) * 50}%"` : '';
  return `<div class="food-photo ${h(offer.category)}${tile >= 0 ? ' photo-atlas' : ''}"${placement}><span class="discount">−${offer.discount}%</span></div>`;
}

function offerCards() {
  const offers = visibleOffers();
  return offers.length ? offers.map(offer => {
    const shop = shopFor(offer);
    return `<article class="offer-card">
      ${foodPhoto(offer)}
      <div class="offer-body"><p class="offer-shop">${h(shop.name)} <span>·</span> ${h(distance(shop))}до ${shopTime(shop.closing)}</p>
      <h3>${h(offer.name)}</h3><p class="offer-description">${h(offer.description)}</p>
      <div class="offer-bottom"><div><strong>${rub(offer.price)}</strong><del>${rub(offer.original)}</del><small>Доступно ${offer.available} шт.</small></div>
      <button type="button" class="button outline" data-offer="${h(offer.id)}" aria-label="Открыть предложение «${h(offer.name)}»">Забрать <span aria-hidden="true">↗</span></button></div></div></article>`;
  }).join('') : '<div class="empty"><h3>Подходящих предложений пока нет</h3><p>Загляните позже или измените фильтры в профиле.</p></div>';
}

function renderCatalog() {
  content.innerHTML = `<section class="hero">
      <div class="hero-copy"><span class="eyebrow"><span class="live-dot"></span> ${catalog.demo ? 'Демо-витрина' : 'Вечерняя витрина'}</span>
        <h1>Свежая еда.<br><em>Вторая жизнь.</em></h1>
        <p>Забирайте выпечку и десерты из любимых кофеен со скидкой до 50%.</p>
        <a class="button lime" href="#offers">Смотреть предложения <span aria-hidden="true">↓</span></a>
      </div><div class="hero-photo" aria-hidden="true"></div>
    </section>
    <section class="offer-section" id="offers"><div class="section-heading"><div><p class="kicker">Самовывоз из кафе</p><h2>Сегодня на витрине</h2></div>
      <button class="text-button" data-go="map">Точки на карте <span aria-hidden="true">↗</span></button></div>
      <div class="filters" aria-label="Категории">${Object.entries({ all:'Всё', ...categories }).map(([id,title]) => `<button class="chip" data-category="${id}" aria-pressed="${category === id}">${title}</button>`).join('')}</div>
      <div class="offer-grid" id="offer-grid">${offerCards()}</div></section>`;
}

function renderMap() {
  const shops = [...catalog.shops].sort((a,b) => distances ? distances[a.id] - distances[b.id] : 0);
  const selected = shops.find(shop => shop.id === selectedMap) || shops[0];
  content.innerHTML = `<section class="page"><p class="kicker">${catalog.demo ? 'Демонстрационные точки' : 'Кофейни и пекарни'}</p><h1>Точки самовывоза</h1>
    ${selected ? `<div class="map-layout"><iframe class="map-frame" title="Яндекс Карты · ${h(selected.name)}" src="${h(mapWidget(selected))}" loading="lazy"></iframe>
    <div class="stack">${shops.map((shop,index) => `<article class="panel map-row"><button type="button" class="map-label" data-pin="${h(shop.id)}" aria-pressed="${selected.id === shop.id}"><b aria-hidden="true">${index + 1}</b><span><strong>${h(shop.name)}</strong><small>${h(shop.address)}</small></span></button><p>${h(distance(shop))}Самовывоз до ${shopTime(shop.closing)}</p><a href="${h(mapLink(shop))}" target="_blank" rel="noopener">Открыть в Яндекс Картах ↗</a></article>`).join('')}</div></div>` : '<p class="empty">Подключённых точек пока нет.</p>'}</section>`;
}

function renderOrders() {
  const collected = orders.filter(order => order.state === 'picked_up');
  const saved = collected.reduce((sum, order) => sum + (order.original - order.price) * order.quantity, 0);
  const grams = collected.reduce((sum, order) => sum + order.grams * order.quantity, 0);
  content.innerHTML = `<section class="page"><p class="kicker">Самовывоз и история</p><h1>Мои заказы</h1>
    ${catalog.profile ? `<div class="stat-grid"><article class="panel stat"><small>Спасено еды</small><strong>${number(grams / 1000)} кг</strong></article><article class="panel stat"><small>Сэкономлено</small><strong>${rub(saved)}</strong></article></div>
    <div class="stack">${orders.length ? orders.map(order => `<article class="panel order-row"><div><small class="status ${h(order.state)}">${orderStates[order.state]}</small><h2>${h(order.name)} <span>× ${order.quantity}</span></h2><p>${h(order.shop)} · ${h(order.address)}</p>${['reserved','demo_paid'].includes(order.state) ? `<p>Код <strong class="code">${h(order.id)}</strong> · до ${time(order.expires)} МСК</p>` : ''}</div>
    <div class="order-actions"><strong>${rub(order.price * order.quantity)}</strong>${['reserved','demo_paid'].includes(order.state) ? `<button class="text-button" data-cancel="${h(order.id)}">Отменить бронь</button>` : ''}</div></article>`).join('') : '<div class="empty"><h2>Заказов пока нет</h2><button data-go="catalog" class="button primary">К витрине</button></div>'}</div>` : signin()}</section>`;
}

function checkboxes(options, values, name) {
  return Object.entries(options).map(([id,label]) => `<label class="option"><input name="${name}" value="${id}" type="checkbox" ${values.includes(id) ? 'checked' : ''}> ${label}</label>`).join('');
}

function thresholdOptions(saved) {
  const values = new Set([15, 25, 30, 35, 40, 45, 50]);
  if (saved !== undefined) values.add(saved);
  return [...values].sort((a, b) => a - b).map(value =>
    `<option value="${value}" ${saved === value ? 'selected' : ''}>от ${value}%</option>`).join('');
}

function renderProfile() {
  const profile = catalog.profile;
  content.innerHTML = `<section class="page"><p class="kicker">Предпочтения и уведомления</p><h1>Мой профиль</h1>
  ${profile ? `<div class="settings-grid"><form class="panel settings" id="prefs"><h2>Что показывать на витрине</h2>
    <fieldset><legend>Исключить аллергены</legend><div class="choices">${checkboxes(allergens, profile.allergens, 'allergens')}</div></fieldset>
    <fieldset><legend>Любимые категории</legend><div class="choices">${checkboxes(categories, profile.categories, 'categories')}</div></fieldset>
    <p class="muted">При аллергии уточняйте состав и возможность контакта с аллергенами у заведения.</p><button class="button primary" type="submit">Сохранить</button></form>
    <section class="panel settings"><h2>Радар скидок</h2><p class="muted">Выберите до пяти точек и порог скидки. Для уведомлений нажмите «Старт» в <a href="${botLink()}">Telegram-боте</a>.</p>
    ${catalog.shops.map(shop => { const subscription = profile.subscriptions.find(s => s.shop === shop.id); return `<form class="subscription" data-shop="${h(shop.id)}"><label>${h(shop.name)}<select name="threshold"><option value="">Выключено</option>${thresholdOptions(subscription?.threshold)}</select></label><button class="button outline" type="submit">Сохранить</button></form>`; }).join('')}</section></div>` : signin()}</section>`;
}

function render() {
  if (catalog.archive) renderArchive();
  else if (view === 'catalog') renderCatalog();
  else if (view === 'map') renderMap();
  else if (view === 'orders') renderOrders();
  else renderProfile();
  content.setAttribute('aria-busy', 'false');
}

function renderArchive() {
  const { archive } = catalog;
  const day = archive.days.find(row => row.date === archiveDay) || archive.days.at(-1);
  archiveDay = day.date;
  content.innerHTML = `<section class="archive-hero">
    <div><p class="kicker">French Bakery Daily Sales</p><h1>Витрина пекарни</h1>
    <p>Ассортимент и цены французской пекарни по кассовым чекам. Покупки и бронирование для архивных дат недоступны.</p></div>
    <a class="button lime" href="/#forecast">Сравнить прогноз с продажами ↗</a>
  </section>
  <section class="offer-section" aria-labelledby="archive-title">
    <div class="section-heading archive-heading"><div><p class="kicker">Архив продаж</p><h2 id="archive-title">Продано ${dateOf(day.date)}</h2></div>
    <label class="select-label">Дата продаж<select id="archive-day">${dates(archive.days, day.date)}</select></label></div>
    <div class="offer-grid">
      ${day.products.map(row => `<article class="offer-card archive-card">${archivePhoto(row.name) ? `<img class="archive-photo" src="${archivePhoto(row.name)}" alt="" width="768" height="512" loading="lazy">` : ''}<div class="offer-body">
      <p class="offer-shop">${h(row.name)}</p><h3>${h(nameOf(row.name))}</h3>
      <div class="offer-bottom"><div><strong>${priceRange(row)}</strong><small>Цена за единицу в чеках</small></div>
      <div><strong>${number(row.sales)} шт.</strong><small>Продано · ${number(row.receipts)} чеков</small></div></div></div></article>`).join('') ||
      '<p class="empty">В выбранную дату нет продаж по этим позициям.</p>'}
    </div>
    <p class="muted archive-source">${currencyNote()} <a href="${h(archive.url)}" target="_blank" rel="noopener">Источник кассовых данных ↗</a></p>
    <details class="muted archive-credits" id="photo-credits"><summary>Фотографии и лицензии</summary><p>Фото иллюстрируют виды выпечки. Изображения уменьшены и кадрированы в карточках.</p><ul>${photoAttribution()}</ul></details>
  </section>`;
  if (location.hash === '#photo-credits') {
    const credits = content.querySelector('#photo-credits');
    credits.open = true;
    credits.scrollIntoView();
  }
}

async function load(next = view) {
  const sequence = ++loadSequence;
  view = next;
  for (const button of nav.querySelectorAll('button')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
  }
  content.setAttribute('aria-busy', 'true');
  try {
    const result = await request('/api/catalog');
    const history = next === 'orders' && result.profile ? await request('/api/orders') : [];
    if (sequence !== loadSequence) return;
    catalog = result;
    orders = history;
    nav.hidden = Boolean(catalog.archive);
    document.querySelector('#location').hidden = Boolean(catalog.archive);
    document.querySelector('#local-business').hidden = Boolean(catalog.archive) || !local;
    document.querySelector('#city').textContent = catalog.city || '';
    document.querySelector('#mode').textContent = catalog.archive ? '· архив продаж' : catalog.demo ? '· демонстрация' : '';
    render();
  } catch (error) {
    if (sequence !== loadSequence) return;
    content.innerHTML = `<section class="empty"><h2>Не удалось открыть раздел</h2><p>${h(error.message)}</p><button class="button primary" data-go="${view}">Обновить</button></section>`;
    content.setAttribute('aria-busy', 'false');
  }
}

content.addEventListener('change', event => {
  if (event.target.id !== 'archive-day') return;
  archiveDay = event.target.value;
  renderArchive();
  document.querySelector('#archive-day').focus();
});

function showOffer(id) {
  const offer = catalog.offers.find(row => row.id === id);
  if (!offer) return;
  const shop = shopFor(offer);
  dialog.innerHTML = `<button class="close" type="button" aria-label="Закрыть">×</button>${foodPhoto(offer)}
  <div class="dialog-body"><p class="kicker">${h(shop.name)} · до ${shopTime(shop.closing)}</p><h2 id="dialog-title">${h(offer.name)}</h2>
  <p>${h(offer.description)} ${offer.grams} г.</p><p class="muted">Аллергены: ${offer.allergens.length ? offer.allergens.map(id => allergens[id].toLowerCase()).join(', ') : 'по карточке заведения не указаны'}.</p>
  <p>${h(shop.address)} · <a href="${h(mapLink(shop))}" target="_blank" rel="noopener">Яндекс Карты ↗</a></p>
  ${catalog.profile ? `<form id="booking-form" data-item="${h(id)}"><label>Количество<select name="quantity">${Array.from({length:Math.min(offer.available,10)},(_,i) => `<option value="${i+1}">${i+1} шт.</option>`).join('')}</select></label>
  <label>Оплата<select name="payment"><option value="pickup">При получении</option>${catalog.demo ? '<option value="demo_sbp">СБП · без списания</option>' : ''}</select></label>
  <button class="button primary" type="submit">Забронировать за ${rub(offer.price)}</button><p id="booking-error" role="alert" hidden></p></form>` : `<a class="button primary" href="${botLink()}">Бронь через Telegram ↗</a>`}</div>`;
  dialog.showModal();
}

function navigate(next) {
  window.scrollTo({ top: 0 });
  load(next);
}

nav.addEventListener('click', event => {
  const button = event.target.closest('[data-view]');
  if (button) navigate(button.dataset.view);
});

content.addEventListener('click', async event => {
  const button = event.target.closest('button');
  if (!button) return;
  const data = button.dataset;
  if (data.go) navigate(data.go);
  if (data.category) {
    category = data.category;
    content.querySelectorAll('[data-category]').forEach(filter => filter.setAttribute('aria-pressed', String(filter.dataset.category === category)));
    document.querySelector('#offer-grid').innerHTML = offerCards();
  }
  if (data.pin && button.getAttribute('aria-pressed') !== 'true') {
    const shop = catalog.shops.find(row => row.id === data.pin);
    selectedMap = shop.id;
    const frame = content.querySelector('.map-frame');
    frame.title = `Яндекс Карты · ${shop.name}`;
    frame.src = mapWidget(shop);
    content.querySelector('[data-pin][aria-pressed="true"]').setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', 'true');
  }
  if (data.offer) showOffer(data.offer);
  if (data.cancel) {
    button.disabled = true;
    try { await request('/api/orders/cancel', { method:'POST', body:{ id:data.cancel } }); feedback('Бронь отменена'); await load(); }
    catch (error) { feedback(error.message, true); button.disabled = false; }
  }
});

content.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const data = new FormData(form);
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    if (form.id === 'prefs') await request('/api/profile', { method:'PUT', body:{ allergens:data.getAll('allergens'), categories:data.getAll('categories') } });
    else await request('/api/subscriptions', { method:'PUT', body:{ shop:form.dataset.shop, threshold:Number(data.get('threshold')) || null } });
    feedback('Настройки сохранены');
    await load();
  } catch (error) { feedback(error.message, true); button.disabled = false; }
});

dialog.addEventListener('click', event => {
  if (dialog.getAttribute('aria-busy') !== 'true' && (event.target === dialog || event.target.closest('.close'))) dialog.close();
});
dialog.addEventListener('cancel', event => {
  if (dialog.getAttribute('aria-busy') === 'true') event.preventDefault();
});
dialog.addEventListener('change', event => {
  const form = event.target.closest('form');
  const offer = catalog.offers.find(row => row.id === form?.dataset.item);
  if (offer) {
    form.querySelector('button').textContent = `Забронировать за ${rub(offer.price * Number(form.elements.quantity.value))}`;
    delete form.dataset.request;
  }
});
dialog.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  const offer = catalog.offers.find(row => row.id === form.dataset.item);
  const data = new FormData(form);
  const errorNode = form.querySelector('#booking-error');
  const controls = dialog.querySelectorAll('button, select');
  if (!offer || dialog.getAttribute('aria-busy') === 'true') return;
  errorNode.hidden = true;
  dialog.setAttribute('aria-busy', 'true');
  controls.forEach(control => { control.disabled = true; });
  form.dataset.request ||= crypto.randomUUID();
  try {
    await request('/api/orders', { method:'POST', body:{ item:offer.id, quantity:Number(data.get('quantity')), expected:offer.price, requestId:form.dataset.request, payment:data.get('payment') } });
    dialog.close();
    feedback('Бронь создана');
    navigate('orders');
  } catch (error) {
    if (error.status === 409) { dialog.close(); await load(); feedback(error.message, true); return; }
    errorNode.textContent = error.message;
    errorNode.hidden = false;
  } finally {
    dialog.removeAttribute('aria-busy');
    controls.forEach(control => { control.disabled = false; });
  }
});

document.querySelector('#location').addEventListener('click', () => {
  if (!catalog?.profile) return feedback('Для геопоиска откройте витрину через Telegram', true);
  const accept = async (lat, lon) => {
    try { distances = await request('/api/nearby', { method:'POST', body:{ lat, lon } }); feedback('Точки отсортированы по расстоянию'); await load(); }
    catch (error) { feedback(error.message, true); }
  };
  const fail = () => feedback('Геопозиция недоступна. Выберите точку на карте.', true);
  if (telegram?.LocationManager && telegram?.initData) {
    telegram.LocationManager.init(() => {
      if (telegram.LocationManager.isLocationAvailable) telegram.LocationManager.getLocation(location => location ? accept(location.latitude,location.longitude) : fail());
      else fail();
    });
  } else if (navigator.geolocation) navigator.geolocation.getCurrentPosition(({ coords }) => accept(coords.latitude,coords.longitude), fail, { timeout:8000 });
  else fail();
});

load();
