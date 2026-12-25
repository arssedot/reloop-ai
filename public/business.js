import { api, feedback, h, number, orderStates, rub, shopTime, time } from './ui.js';
import { showBusinessHistory } from './business-history.js';

const dashboard = document.querySelector('#dashboard');
const logout = document.querySelector('#logout');
const path = location.pathname.replace(/\/$/, '');
const publicDemo = path === '/archive';
let key = '', currentShop = '', report;
let loadSequence = 0;
const request = (path, options = {}) => api(`/api/business/${path}`, { ...options, headers: key ? { Authorization:`Bearer ${key}` } : {} });

async function loadHistory() {
  try {
    const bakery = await api('/api/demo/business');
    if (bakery.days?.length) return bakery;
  } catch (error) {
    if (error.status === 401 || error.status === 403) throw error;
  }
  const { bakery } = await api('/api/insights');
  if (!bakery?.days?.length) throw new Error('Исторические смены пока недоступны');
  return bakery;
}

function login(message = '') {
  dashboard.innerHTML = `<section class="panel login"><p class="kicker">Для партнёров</p><h1>Войти в кабинет</h1>
    <form id="login"><label>Ключ доступа<input name="key" type="password" autocomplete="off" required></label><button class="button primary" type="submit">Войти</button>
    ${message ? `<p class="error-text" role="alert">${h(message)}</p>` : ''}</form></section>`;
  logout.hidden = true;
}

function render() {
  const { shops, offers, orders, totals, time: now, demo } = report;
  const items = offers.filter(offer => !currentShop || offer.shop === currentShop);
  dashboard.innerHTML = `<div class="dashboard-title"><div><p class="kicker">${demo ? `Тестовый каталог · ${shopTime(now.hour)} МСК` : `${shopTime(now.hour)} МСК`}</p><h1>Кабинет кофейни</h1></div>
    <button class="button outline" type="button" id="refresh">Обновить ↻</button></div>
    <div class="stat-grid three"><article class="panel stat"><small>Выручка от выдач</small><strong>${rub(totals.revenue)}</strong></article>
    <article class="panel stat"><small>Спасено еды</small><strong>${number(totals.grams / 1000)} кг</strong></article><article class="panel stat"><small>Выдано порций</small><strong>${totals.units}</strong></article></div>
    <section class="panel dashboard-panel"><div class="section-heading"><div><p class="kicker">Планирование и цена</p><h2>Остатки и прогноз</h2></div>
    <label class="select-label">Точка<select id="shop-filter"><option value="">Все точки</option>${shops.map(shop => `<option value="${h(shop.id)}" ${currentShop === shop.id ? 'selected' : ''}>${h(shop.name)}</option>`).join('')}</select></label></div>
    ${items.length ? `<div class="table-scroll"><table><thead><tr><th scope="col">Позиция</th><th scope="col">На витрине / в бронях</th><th scope="col">Прогноз продаж</th><th scope="col">Излишек</th><th scope="col">Прогноз списаний</th><th scope="col">Цена сейчас</th><th scope="col">Остаток</th></tr></thead><tbody>
    ${items.map(item => `<tr><th scope="row"><strong>${h(item.name)}</strong><small>${h(shops.find(shop => shop.id === item.shop)?.name)}</small></th><td>${item.onHand} / ${item.reserved}</td><td>${item.demand === null ? '—<small>Нет истории продаж POS</small>' : `${item.demand} шт.<small>${item.source === 'similar' ? 'По похожим товарам' : item.source === 'category-rate' ? 'По категории точки' : 'По продажам точки'}</small>`}</td>
    <td>${item.surplus} шт.${item.demand === null ? '<small>Доступный остаток</small>' : ''}</td><td>${item.writeOff.expected === null ? `<small>Мало данных · ${item.writeOff.samples}/4</small>` : `<strong>${number(item.writeOff.expected)} шт.</strong><small>${item.writeOff.samples} наблюд.</small>`}</td>
    <td><strong>${rub(item.price)}</strong><small>${item.discount ? `−${item.discount}%` : 'Без скидки'}${item.writeOff.extraDiscount ? ` · +${item.writeOff.extraDiscount} п.п. за риск списания` : ''}</small></td>
    <td><form class="stock-form" data-stock="${h(item.id)}"><input type="number" name="quantity" min="0" max="10000" value="${item.onHand}" required aria-label="Остаток: ${h(item.name)}"><button class="button outline" type="submit">Сохранить</button></form></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">В выбранной точке пока нет товаров.</p>'}
    <details><summary>Как изменится скидка</summary><div class="curves">${items.map(item => `<article><strong>${h(item.name)}</strong><ol>${item.ladder.map(step => `<li><span>${shopTime(step.hour)}</span><span>${rub(step.price)} · ${step.discount ? `−${step.discount}%` : 'без скидки'}</span></li>`).join('')}</ol></article>`).join('')}</div></details></section>
    <section class="panel dashboard-panel"><div class="section-heading"><div><p class="kicker">Самовывоз</p><h2>Выдача заказов</h2></div></div>
    <form class="pickup-form" id="pickup"><label>Код брони<input name="id" placeholder="12 символов" pattern="[a-fA-F0-9]{12}" maxlength="12" required></label><button class="button primary" type="submit">Подтвердить выдачу</button></form>
    ${orders.length ? `<div class="table-scroll"><table><thead><tr><th scope="col">Код</th><th scope="col">Позиция</th><th scope="col">Сумма</th><th scope="col">Статус</th></tr></thead><tbody>${orders.map(order => `<tr><th scope="row"><span class="code">${h(order.id)}</span></th>
    <td>${h(order.name)} × ${order.quantity}<small>${h(order.shop)}</small></td><td>${rub(order.price * order.quantity)}</td><td><span class="status ${h(order.state)}">${orderStates[order.state]}</span><small>${['reserved','demo_paid'].includes(order.state) ? `До ${time(order.expires)} МСК` : ''}</small></td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">Бронирования появятся после первого заказа.</p>'}</section>`;
  logout.hidden = !key;
}

async function load(message) {
  const sequence = ++loadSequence;
  dashboard.setAttribute('aria-busy','true');
  try {
    const result = await (publicDemo ? loadHistory() : request('dashboard'));
    if (sequence !== loadSequence) return;
    if (publicDemo) showBusinessHistory(dashboard, result);
    else {
      report = result;
      render();
    }
  }
  catch (error) {
    if (sequence !== loadSequence) return;
    if (error.status === 401) { key = ''; login(message || ''); }
    else dashboard.innerHTML = `<section class="empty"><h2>Кабинет недоступен</h2><p>${h(error.message)}</p><button class="button primary" id="refresh">Обновить</button></section>`;
  } finally {
    if (sequence === loadSequence) dashboard.setAttribute('aria-busy','false');
  }
}

dashboard.addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.target;
  if (publicDemo || form.id === 'markdown-inputs') return;
  const data = new FormData(form);
  const button = form.querySelector('button');
  button.disabled = true;
  if (form.id === 'login') {
    key = data.get('key').trim();
    await load('Проверьте ключ доступа');
    return;
  }
  try {
    if (form.dataset.stock) await request('stock',{ method:'POST', body:{ item:form.dataset.stock, quantity:Number(data.get('quantity')) } });
    else await request('pickup',{ method:'POST', body:{ id:data.get('id').toUpperCase() } });
    feedback(form.dataset.stock ? 'Остаток обновлён' : 'Заказ выдан');
    await load();
  } catch (error) { feedback(error.message,true); button.disabled = false; }
});
dashboard.addEventListener('click', event => { if (event.target.closest('#refresh')) load(); });
dashboard.addEventListener('change', event => { if (event.target.id === 'shop-filter') { currentShop = event.target.value; render(); document.querySelector('#shop-filter').focus(); } });
logout.addEventListener('click', () => { key = ''; load(); });
load();
