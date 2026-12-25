import { allergens, api, categories, feedback, h, mapLink, mapWidget, number, orderStates, rub, shopTime, time } from './ui.js';

const telegram = window.Telegram?.WebApp;
telegram?.ready();
if (telegram?.initData) telegram.expand();
const request = (path, options = {}) => api(path, { ...options, headers: telegram?.initData ? { 'X-Telegram-Init-Data': telegram.initData } : {} });
const content = document.querySelector('#content');
const dialog = document.querySelector('#offer-dialog');
const nav = document.querySelector('.navigation');
let catalog, orders = [], distances = null, category = 'all', view = 'catalog', selectedMap = null;
let loadSequence = 0;
const cafePage = location.pathname !== '/market';
let shopFilter = new URLSearchParams(location.search).get('shop') || '', sort = 'default';
const cafeURL = id => '/demo/business?shop=' + encodeURIComponent(id);
if (cafePage) {
  document.querySelector('#cafes').textContent = 'Все товары';
  document.querySelector('#cafes').href = '/market';
  nav.querySelector('[data-view="catalog"]').textContent = 'Кофейня';
}

const botLink = () => `https://t.me/${h(catalog.bot.replace(/^@/, ''))}`;
const signin = () => `<section class="empty"><h2>Войдите через Telegram</h2><p>Откройте витрину в боте, чтобы бронировать, сохранять профиль и получать уведомления.</p><a class="button primary" href="${botLink()}">Открыть бота ↗</a></section>`;
const distance = shop => distances ? `${number(distances[shop.id])} км · ` : '';
const shopFor = offer => catalog.shops.find(shop => shop.id === offer.shop);
function visibleOffers() {
  const offers = catalog.offers.filter(offer =>
    (category === 'all' || offer.category === category) && (!shopFilter || offer.shop === shopFilter));
  if (sort === 'price') return offers.sort((a,b) => a.price - b.price);
  if (sort === 'discount') return offers.sort((a,b) => b.discount - a.discount);
  if (distances) offers.sort((a,b) => distances[a.shop] - distances[b.shop]);
  return offers;
}

const photoTiles = [
  ['cinnamon-roll', 'strelka-roll'],
  ['pain-au-chocolat'],
  ['brioche', 'sormovo-brioche'],
  ['pesto-panini', 'strelka-panini'],
  ['mushroom-quiche', 'sormovo-quiche'],
  ['turkey-ciabatta', 'volga-ciabatta'],
  ['raspberry-tart', 'volga-tart'],
  ['walnut-brownie'],
  ['carrot-cake'],
];

// Dedicated JPEG photos served from public/assets/bakery/.
const ownPhotos = {
  'crumb-pistachio-croissant': 'crumb-pistachio-croissant',
  'crumb-ham-cheese-croissant': 'crumb-ham-cheese-croissant',
  'crumb-apple-pie': 'crumb-apple-pie',
  'crumb-chocolate-cookie': 'crumb-chocolate-cookie',
  'grain-baguette-sandwich': 'grain-baguette-sandwich',
  'grain-seed-bun': 'grain-seed-bun',
  'grain-lemon-tart': 'grain-lemon-tart',
  'grain-cheese-pie': 'grain-cheese-pie',
  'oven-croissant': 'oven-croissant',
  'oven-cinnamon-swirl': 'oven-cinnamon-swirl',
  'oven-chicken-pie': 'oven-chicken-pie',
  'oven-eclair': 'oven-eclair',
  'strelka-cheesecake': 'strelka-cheesecake',
  'strelka-quiche-salmon': 'strelka-quiche-salmon',
  'strelka-bun': 'strelka-bun',
  'sormovo-bread': 'sormovo-bread',
  'sormovo-sandwich': 'sormovo-sandwich',
  'sormovo-cake': 'sormovo-cake',
  'sormovo-croissant': 'sormovo-croissant',
  'volga-croissant': 'volga-croissant',
  'volga-brownie': 'volga-brownie',
  'volga-focaccia': 'volga-focaccia',
  'volga-cinnamon': 'volga-cinnamon',
};

const badge = offer => offer.discount ? `<span class="discount">−${offer.discount}%</span>` : '';
const priceLine = offer => offer.discount ? `<strong>${rub(offer.price)}</strong><del>${rub(offer.original)}</del>` : `<strong>${rub(offer.price)}</strong>`;
const bakeryPhotoUrl = name => new URL(`./bakery/${name}.jpg`, import.meta.url).pathname;

function foodPhoto(offer) {
  if (Object.hasOwn(ownPhotos, offer.id)) {
    return `<div class="food-photo ${h(offer.category)}" style="background-image:url('${h(bakeryPhotoUrl(ownPhotos[offer.id]))}');background-size:cover;background-position:center">${badge(offer)}</div>`;
  }
  const tile = photoTiles.findIndex(ids => ids.includes(offer.id));
  const placement = tile >= 0 ? ` style="--photo-x:${(tile % 3) * 50}%;--photo-y:${Math.floor(tile / 3) * 50}%"` : '';
  return `<div class="food-photo ${h(offer.category)}${tile >= 0 ? ' photo-atlas' : ''}"${placement}>${badge(offer)}</div>`;
}

function offerCards() {
  const offers = visibleOffers();
  if (!offers.length) {
    const filtered = category !== 'all' || (!cafePage && shopFilter);
    return `<div class="empty"><h3>Подходящих предложений пока нет</h3>
      ${filtered ? '<button class="button primary" data-reset>Сбросить фильтры</button>' :
        '<p>Загляните позже или проверьте настройки в профиле.</p><button class="button outline" data-go="catalog">Обновить</button>'}</div>`;
  }
  const beforeMarkdown = (catalog.hour ?? 18.5) < 15;
  return offers.map(offer => {
    const shop = shopFor(offer);
    const note = offer.discount
      ? `Со скидкой ${offer.available} шт.`
      : beforeMarkdown
        ? `В наличии ${offer.stock} шт. · скидки с 15:00`
        : `В наличии ${offer.stock} шт. · обычная цена`;
    return `<article class="offer-card">
      ${foodPhoto(offer)}
      <div class="offer-body">
        ${cafePage ? '' : `<p class="offer-shop"><a href="${cafeURL(shop.id)}">${h(shop.name)}</a> · ${h(distance(shop))}до ${shopTime(shop.closing)}</p>`}
        <h3>${h(offer.name)}</h3>
        <p class="offer-description">${cafePage ? h(offer.description) : `<span class="pin-icon" aria-hidden="true"></span>${h(shop.address)}`}</p>
        <div class="offer-bottom">
          <div>${priceLine(offer)}
            <small>${offer.grams} г · ${note}</small></div>
          <button type="button" class="button primary" data-offer="${h(offer.id)}" aria-label="${offer.discount ? 'Выбрать' : 'Подробнее о'} «${h(offer.name)}» за ${rub(offer.price)}">${offer.discount ? 'Выбрать' : 'Подробнее'} <span aria-hidden="true">↗</span></button>
        </div>
      </div></article>`;
  }).join('');
}

function cafeHeader(shop) {
  const item = catalog.offers.find(row => row.shop === shop.id);
  return `<section class="hero cafe-header">
    <div class="hero-copy"><span class="eyebrow"><span class="live-dot"></span>${catalog.demo ? 'Демо · ' : ''}Самовывоз до ${shopTime(shop.closing)}</span>
      <h1>${h(shop.name)}</h1>
      <p>${h(distance(shop))}${h(shop.address)}</p>
      <a href="${h(mapLink(shop))}" target="_blank" rel="noopener">Открыть в Яндекс Картах ↗</a>
    </div>
    ${item ? foodPhoto(item) : '<div class="hero-photo" aria-hidden="true"></div>'}</section>`;
}

function renderCatalog() {
  const cafe = cafePage && catalog.shops.find(row => row.id === shopFilter);
  if (cafe) document.title = cafe.name + ' · ReLoop AI';
  const nowHour = catalog.hour ?? 18.5;
  const shown = visibleOffers();
  const discountedCount = shown.filter(row => row.discount > 0).length;
  const timingNote = nowHour < 15
    ? `Сейчас ${shopTime(nowHour)} МСК · Показан весь ассортимент по обычной цене, индивидуальные скидки включатся с 15:00.`
    : `Сейчас ${shopTime(nowHour)} МСК · Со скидкой ${discountedCount} из ${shown.length} позиций — размер скидки рассчитывается моделью индивидуально для каждого товара.`;
  const header = cafe ? cafeHeader(cafe) : `<section class="hero">
      <div class="hero-copy"><span class="eyebrow"><span class="live-dot"></span> ${catalog.demo ? 'Демо · Самовывоз' : 'Самовывоз из кафе'}</span>
        <h1>Еда <em>со скидкой</em></h1>
        <p>${catalog.demo ? 'Выберите блюдо и попробуйте оформить бронь на 45 минут. Деньги не спишутся, забирать заказ не нужно.' : 'Забронируйте блюдо на срок до 45 минут. Покажите код заказа на кассе при получении.'}</p>
      </div><div class="hero-photo" aria-hidden="true"></div>
    </section>`;
  content.innerHTML = `${header}
    <section class="offer-section" id="offers" aria-labelledby="offers-title">
      <div class="section-heading"><div><h2 id="offers-title">${cafe ? 'Меню кофейни' : 'Сегодня на витрине'}</h2><p class="muted" style="margin-top:4px">${timingNote}</p></div>
        <button class="text-button" data-go="map">Яндекс Карты ↗</button>
      </div>
      <div class="market-tools">
        <div class="filters" role="group" aria-label="Категории">${Object.entries({ all:'Всё', ...categories }).map(([id,title]) => `<button class="chip" data-category="${id}" aria-pressed="${category === id}">${title}</button>`).join('')}</div>
        <select id="shop-filter" aria-label="Точка самовывоза">${cafePage ? '' : '<option value="">Все точки</option>'}
          ${catalog.shops.map(shop => `<option value="${h(shop.id)}" ${shopFilter === shop.id ? 'selected' : ''}>${h(shop.name)}</option>`).join('')}
        </select>
        <select id="offer-sort" aria-label="Сортировка">
          <option value="default">${distances ? 'Сначала ближе' : 'По умолчанию'}</option>
          <option value="price" ${sort === 'price' ? 'selected' : ''}>Сначала дешевле</option>
          <option value="discount" ${sort === 'discount' ? 'selected' : ''}>По убыванию скидки</option>
        </select>
      </div>
      <div class="offer-grid" id="offer-grid" aria-live="polite">${offerCards()}</div>
    </section>`;
}

function renderMap() {
  const shops = [...catalog.shops].sort((a,b) => distances ? distances[a.id] - distances[b.id] : 0);
  const selected = shops.find(shop => shop.id === selectedMap);
  content.innerHTML = `<section class="page"><p class="kicker">${catalog.demo ? 'Демонстрационные точки' : 'Кофейни и пекарни'}</p><h1>Точки самовывоза</h1>
    ${shops.length ? `<div class="map-layout"><iframe class="map-frame" title="Яндекс Карты · ${h(selected?.name || catalog.city)}" src="${h(mapWidget(selected, shops))}" loading="lazy"></iframe>
    <div class="stack">${shops.map((shop,index) => `<article class="panel map-row"><button type="button" class="map-label" data-pin="${h(shop.id)}" aria-pressed="${selected?.id === shop.id}"><b aria-hidden="true">${index + 1}</b><span><strong>${h(shop.name)}</strong><small>${h(shop.address)}</small></span></button><p>${h(distance(shop))}Самовывоз до ${shopTime(shop.closing)}</p><div class="map-links"><a class="button primary" href="${cafeURL(shop.id)}">Меню кофейни</a><a href="${h(mapLink(shop))}" target="_blank" rel="noopener">Яндекс Карты ↗</a></div></article>`).join('')}</div></div>` : '<p class="empty">Подключённых точек пока нет.</p>'}</section>`;
}

function renderOrders() {
  const collected = orders.filter(order => order.state === 'picked_up');
  const saved = collected.reduce((sum, order) => sum + (order.original - order.price) * order.quantity, 0);
  const grams = collected.reduce((sum, order) => sum + order.grams * order.quantity, 0);
  content.innerHTML = `<section class="page"><p class="kicker">${catalog.demo ? 'Демо · Без оплаты и выдачи' : 'Самовывоз и история'}</p><h1>Мои заказы</h1>
    ${catalog.profile ? `${collected.length ? `<div class="stat-grid"><article class="panel stat"><small>Спасено еды</small><strong>${number(grams / 1000)} кг</strong></article><article class="panel stat"><small>Сэкономлено</small><strong>${rub(saved)}</strong></article></div>` : ''}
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
  content.innerHTML = `<section class="page"><p class="kicker">Настройки витрины</p><h1>Мой профиль</h1>
  ${profile ? `<div class="settings-grid"><form class="panel settings" id="prefs"><h2>Что показывать на витрине</h2>
    <fieldset><legend>Исключить аллергены</legend><div class="choices">${checkboxes(allergens, profile.allergens, 'allergens')}</div></fieldset>
    <fieldset><legend>Любимые категории</legend><div class="choices">${checkboxes(categories, profile.categories, 'categories')}</div></fieldset>
    <p class="muted">При аллергии уточняйте состав и возможность контакта с аллергенами у заведения.</p><button class="button primary" type="submit">Сохранить</button></form>
    ${catalog.notifications ? `<section class="panel settings"><h2>Радар скидок</h2><p class="muted">Выберите до пяти точек и порог скидки. Для уведомлений нажмите «Старт» в <a href="${botLink()}">Telegram-боте</a>.</p>
    ${catalog.shops.map(shop => { const subscription = profile.subscriptions.find(s => s.shop === shop.id); return `<form class="subscription" data-shop="${h(shop.id)}"><label>${h(shop.name)}<select name="threshold"><option value="">Выключено</option>${thresholdOptions(subscription?.threshold)}</select></label><button class="button outline" type="submit">Сохранить</button></form>`; }).join('')}</section>` : ''}</div>` : signin()}</section>`;
}

function render() {
  if (view === 'catalog') renderCatalog();
  else if (view === 'map') renderMap();
  else if (view === 'orders') renderOrders();
  else renderProfile();
  content.setAttribute('aria-busy', 'false');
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
    if (!catalog.shops.some(shop => shop.id === shopFilter)) shopFilter = cafePage ? catalog.shops[0]?.id || '' : '';
    if (view === 'catalog' || (view === 'map' && !selectedMap)) selectedMap = shopFilter || null;
    document.querySelector('#city').textContent = catalog.city || '';
    document.querySelector('#mode').textContent = catalog.demo ? '· демонстрация' : '';
    render();
  } catch (error) {
    if (sequence !== loadSequence) return;
    content.innerHTML = `<section class="empty"><h2>Не удалось открыть раздел</h2><p>${h(error.message)}</p><button class="button primary" data-go="${view}">Обновить</button></section>`;
    content.setAttribute('aria-busy', 'false');
  }
}

content.addEventListener('change', event => {
  if (event.target.id === 'shop-filter') {
    shopFilter = event.target.value;
    selectedMap = shopFilter || null;
    category = 'all';
    const url = new URL(location.href);
    if (shopFilter) url.searchParams.set('shop',shopFilter);
    else url.searchParams.delete('shop');
    history.replaceState(null,'',url);
    renderCatalog();
    document.querySelector('#shop-filter').focus();
    return;
  }
  else if (event.target.id === 'offer-sort') sort = event.target.value;
  else return;
  document.querySelector('#offer-grid').innerHTML = offerCards();
});

function showOffer(id) {
  const offer = catalog.offers.find(row => row.id === id);
  if (!offer) return;
  const shop = shopFor(offer);
  dialog.innerHTML = `<button class="close" type="button" aria-label="Закрыть">×</button>${foodPhoto(offer)}
  <div class="dialog-body"><p class="kicker">${h(shop.name)} · до ${shopTime(shop.closing)}</p><h2 id="dialog-title">${h(offer.name)}</h2>
  <p class="unit-price">${priceLine(offer)} · ${offer.grams} г</p>
  <p>${h(offer.description)}</p><p class="muted">Аллергены: ${offer.allergens.length ? offer.allergens.map(id => allergens[id].toLowerCase()).join(', ') : 'по карточке заведения не указаны'}.</p>
  <p>${h(shop.address)} · <a href="${h(mapLink(shop))}" target="_blank" rel="noopener">Яндекс Карты ↗</a></p>
  ${!offer.discount ? `<p class="muted">${(catalog.hour ?? 18.5) < 15 ? 'Сейчас товар по обычной цене. Динамические скидки включаются с 15:00 по московскому времени на основании прогноза излишка.' : 'По прогнозу модели этот товар раскупят по обычной цене до закрытия, поэтому скидка сейчас не применяется.'}</p>` : catalog.profile ? `<form id="booking-form" data-item="${h(id)}"><label>Количество<select name="quantity">${Array.from({length:Math.min(offer.available,10)},(_,i) => `<option value="${i+1}">${i+1} шт.</option>`).join('')}</select></label>
  <label>Оплата<select name="payment"><option value="pickup">При получении</option>${catalog.demo ? '<option value="demo_sbp">СБП · без списания</option>' : ''}</select></label>
  <p class="muted">${catalog.demo ? 'Пробный заказ без списания денег и выдачи товара.' : 'Бронь действует до 45 минут, но не дольше чем до закрытия.'}</p>
  <p id="savings" aria-live="polite">Экономия ${rub(offer.original - offer.price)}</p>
  <button class="button primary" type="submit">Забронировать за ${rub(offer.price)}</button><p id="booking-error" role="alert" hidden></p></form>` : `<a class="button primary" href="${botLink()}">Бронь через Telegram ↗</a>`}</div>`;
  dialog.showModal();
  dialog.scrollTop = 0;
}

function navigate(next) {
  if (!location.hash || location.hash === '#map') {
    const url = new URL(location.href);
    url.hash = next === 'map' ? 'map' : '';
    history.replaceState(null,'',url);
  }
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
  if (data.reset !== undefined) {
    category = 'all';
    if (!cafePage) {
      shopFilter = '';
      selectedMap = null;
      history.replaceState(null,'',location.pathname + location.hash);
    }
    renderCatalog();
  }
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
    frame.src = mapWidget(shop, catalog.shops);
    frame.scrollIntoView({block:'nearest'});
    content.querySelector('[data-pin][aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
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
    const count = Number(form.elements.quantity.value);
    form.querySelector('#savings').textContent = `Экономия ${rub((offer.original - offer.price) * count)}`;
    form.querySelector('button').textContent = `Забронировать за ${rub(offer.price * count)}`;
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
    try { distances = await request('/api/nearby', { method:'POST', body:{ lat, lon } }); sort = 'default'; feedback('Точки отсортированы по расстоянию'); await load(); }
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

load(location.hash === '#map' ? 'map' : 'catalog');
