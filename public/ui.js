export const categories = { bakery: 'Выпечка', savory: 'Сытное', dessert: 'Десерты' };
export const allergens = { gluten: 'Глютен', milk: 'Молоко', eggs: 'Яйца', nuts: 'Орехи', fish: 'Рыба', soy: 'Соя', sesame: 'Кунжут' };
export const orderStates = { reserved: 'Забронирован', demo_paid: 'Демо-оплата', picked_up: 'Выдан', expired: 'Истёк', cancelled: 'Отменён' };

export const photoTiles = [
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

export const ownPhotos = {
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

export const bakeryPhotoUrl = name => new URL(`./bakery/${name}.jpg`, import.meta.url).pathname;

// For manually added custom items, pick the closest matching bakery photo by name and category.
export function customPhotoName({ name = '', category = 'bakery' }) {
  const title = String(name);
  if (/эклер|eclair/i.test(title)) return 'oven-eclair';
  if (/круассан|круасан|croissant/i.test(title)) {
    if (/фисташк|pistach/i.test(title)) return 'crumb-pistachio-croissant';
    if (/ветчин|сыр|ham|cheese/i.test(title)) return 'crumb-ham-cheese-croissant';
    if (/шоколад|chocolat/i.test(title)) return 'sormovo-croissant';
    return 'oven-croissant';
  }
  if (/сэндвич|сендвич|панини|чиабатт|sandwich|panini/i.test(title)) {
    return /лосос|рыб|тунц|salmon|tuna/i.test(title) ? 'grain-baguette-sandwich' : 'sormovo-sandwich';
  }
  if (/киш|quiche/i.test(title)) return 'strelka-quiche-salmon';
  if (/фокачч|focaccia/i.test(title)) return 'volga-focaccia';
  if (/тарт|тарталет|корзинк|tart/i.test(title)) return 'grain-lemon-tart';
  if (/пирог|pie/i.test(title)) return category === 'savory' ? 'oven-chicken-pie' : 'crumb-apple-pie';
  if (/чизкейк|cheesecake/i.test(title)) return 'strelka-cheesecake';
  if (/брауни|brownie/i.test(title)) return 'volga-brownie';
  if (/печень|cookie/i.test(title)) return 'crumb-chocolate-cookie';
  if (/торт|медовик|cake|тирамису|наполеон/i.test(title)) return 'sormovo-cake';
  if (/кориц|улитк|cinnamon|синабон/i.test(title)) return /орех|пекан|walnut|pecan/i.test(title) ? 'oven-cinnamon-swirl' : 'volga-cinnamon';
  if (/хлеб|багет|bread|baguette/i.test(title)) return 'sormovo-bread';
  if (/слойк|даниш|danish|ягод/i.test(title)) return category === 'savory' ? 'grain-cheese-pie' : 'strelka-bun';
  if (/булочк|бриош|bun|brioche/i.test(title)) return 'grain-seed-bun';
  return null;
}

export function resolvedPhotoName(item) {
  if (Object.hasOwn(ownPhotos, item.id)) return ownPhotos[item.id];
  if (String(item.id || '').startsWith('custom-')) return customPhotoName(item);
  return null;
}

export function itemThumb(item) {
  const photo = resolvedPhotoName(item);
  if (photo) {
    return `<i aria-hidden="true" class="thumb" style="background-image:url('${h(bakeryPhotoUrl(photo))}');background-size:cover;background-position:center"></i>`;
  }
  const tile = photoTiles.findIndex(ids => ids.includes(item.id));
  if (tile >= 0) {
    const extUrl = new URL('./food-extended.webp', import.meta.url).pathname;
    return `<i aria-hidden="true" class="thumb" style="background-image:url('${h(extUrl)}');background-size:300% 300%;background-position:${(tile % 3) * 50}% ${Math.floor(tile / 3) * 50}%"></i>`;
  }
  const foodUrl = new URL('./food.webp', import.meta.url).pathname;
  const pos = item.category === 'savory' ? '50% 50%' : item.category === 'dessert' ? '100% 50%' : '0% 50%';
  return `<i aria-hidden="true" class="thumb" style="background-image:url('${h(foodUrl)}');background-size:300% auto;background-position:${pos}"></i>`;
}
const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
const clock = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Moscow' });
const escaped = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const h = value => String(value ?? '').replace(/[&<>"']/g, char => escaped[char]);
export const rub = value => money.format(value);
export const number = value => decimal.format(value);
export const time = value => clock.format(value);
export function shopTime(value) {
  const minutes = Math.floor(value * 60 + 1e-9);
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
function yandexMap(path, { lat, lon }, zoom) {
  const coordinates = `${lon},${lat}`;
  return `https://yandex.ru${path}?${new URLSearchParams({ ll: coordinates, pt: coordinates, z: zoom })}`;
}

export const mapLink = shop => yandexMap('/maps/', shop, 17);
export function mapWidget(shop, shops = [shop]) {
  const lat = shops.map(row => row.lat), lon = shops.map(row => row.lon);
  const mid = values => (Math.min(...values) + Math.max(...values)) / 2;
  const center = shop || { lat:mid(lat), lon:mid(lon) };
  const url = new URL(yandexMap('/map-widget/v1/', center, shop || shops.length === 1 ? 15 : 11));
  url.searchParams.set('pt', shops.map(row => `${row.lon},${row.lat},${row.id === shop?.id ? 'pm2rdm' : 'pm2gnm'}`).join('~'));
  return url.href;
}

// Demo clock: '' = default 18:30, 'real' = actual Moscow time, otherwise an hour such as '10' or '16.5'.
export const demoClockValue = () => { try { return localStorage.getItem('reloop:demo-hour') || ''; } catch { return ''; } };
export function demoHour() {
  const value = demoClockValue();
  if (value === 'real') { const m = new Date(Date.now() + 3 * 3600000); return m.getUTCHours() + m.getUTCMinutes() / 60; }
  return value ? Number(value) : 18.5;
}
export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const clock = demoClockValue();
  if (clock && path.startsWith('/api/')) path += (path.includes('?') ? '&' : '?') + 'demo_hour=' + encodeURIComponent(clock);
  const response = await fetch(path, { method, headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const isJson = response.headers.get('content-type')?.includes('application/json');
  const data = isJson ? await response.json() : null;
  if (!response.ok) {
    const error = new Error(data?.error || (response.status >= 500 ? 'Сервис временно недоступен. Попробуйте обновить страницу.' : 'Не удалось выполнить запрос'));
    error.status = response.status;
    throw error;
  }
  if (!isJson) throw new Error('Сервис вернул неожиданный ответ. Попробуйте обновить страницу.');
  return data;
}

let feedbackTimer;
export function feedback(message, error = false) {
  const node = document.querySelector('#feedback');
  node.textContent = message;
  node.hidden = false;
  node.classList.toggle('error', error);
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { node.hidden = true; }, 5500);
}

async function installDemoClock() {
  if (!document.body || document.querySelector('#demo-clock')) return;
  try { if (!(await (await fetch('/api/catalog')).json()).demo) return; } catch { return; }
  const real = demoClockValue() === 'real';
  const hour = demoHour();
  const sliderHour = Math.min(22, Math.max(6, Math.round(hour * 2) / 2));
  let collapsed = false;
  try { collapsed = localStorage.getItem('reloop:demo-clock-collapsed') === '1'; } catch {}
  const presets = [['09:00', 9], ['14:30', 14.5], ['15:00', 15], ['16:30', 16.5], ['18:30', 18.5], ['20:30', 20.5]];
  const style = document.createElement('style');
  style.textContent = `
    body.has-demo-clock{padding-bottom:156px}
    body.has-demo-clock.demo-clock-mini{padding-bottom:68px}
    .feedback,#feedback{z-index:60!important}
    #demo-clock{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:50;width:min(580px,calc(100vw - 24px));box-sizing:border-box;padding:12px 16px 14px;border-radius:18px;background:#0e241f;color:#f4f1e8;border:1px solid #2b4d43;font:13px/1.35 system-ui,-apple-system,'Segoe UI',sans-serif;box-shadow:0 12px 34px rgba(0,20,16,.38)}
    #demo-clock.collapsed{left:auto;right:14px;transform:none;width:auto;padding:8px 12px;border-radius:99px}
    #demo-clock *{box-sizing:border-box}
    #demo-clock .dc-top{display:flex;align-items:center;justify-content:space-between;gap:10px}
    #demo-clock .dc-left{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}
    #demo-clock .dc-title{font-size:11px;font-weight:700;letter-spacing:.07em;text-transform:uppercase;color:#9cc0b4}
    #demo-clock .dc-time{font:700 24px/1 ui-monospace,SFMono-Regular,Consolas,monospace;color:#d2f56e;font-variant-numeric:tabular-nums}
    #demo-clock .dc-right{display:flex;align-items:center;gap:8px}
    #demo-clock .dc-state{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;padding:4px 10px;border-radius:99px;background:#ffffff1a;color:#e6efe9;white-space:nowrap}
    #demo-clock .dc-state.on{background:#d2f56e;color:#0e241f}
    #demo-clock .dc-toggle{display:inline-flex;align-items:center;justify-content:center;min-height:0;width:28px;height:28px;padding:0;border-radius:99px;border:1px solid #ffffff30;background:#ffffff14;color:#f4f1e8;font:700 15px/1 system-ui,sans-serif;cursor:pointer}
    #demo-clock .dc-toggle:hover{background:#ffffff2b}
    #demo-clock .dc-slider-wrap{margin:10px 0 4px}
    #demo-clock input[type=range]{-webkit-appearance:none;appearance:none;display:block;width:100%;min-height:0;height:24px;margin:0;padding:0;border:0;border-radius:0;background:transparent;box-shadow:none;cursor:pointer;accent-color:#d2f56e}
    #demo-clock input[type=range]:focus-visible{outline:2px solid #d2f56e;outline-offset:2px;border-radius:8px}
    #demo-clock input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:99px;background:linear-gradient(to right,#ffffff33 0%,#ffffff33 56.25%,#d2f56e80 56.25%,#d2f56e 100%)}
    #demo-clock input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:18px;height:18px;margin-top:-6px;border-radius:50%;background:#d2f56e;border:2px solid #0e241f;box-shadow:0 1px 4px rgba(0,0,0,.4)}
    #demo-clock input[type=range]::-moz-range-track{height:6px;border-radius:99px;background:linear-gradient(to right,#ffffff33 0%,#ffffff33 56.25%,#d2f56e80 56.25%,#d2f56e 100%)}
    #demo-clock input[type=range]::-moz-range-thumb{width:18px;height:18px;border-radius:50%;background:#d2f56e;border:2px solid #0e241f;box-shadow:0 1px 4px rgba(0,0,0,.4)}
    #demo-clock .dc-scale{display:flex;justify-content:space-between;font-size:11px;color:#9cc0b4;user-select:none}
    #demo-clock .dc-scale b{color:#d2f56e;font-weight:700}
    #demo-clock .dc-chips{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:9px}
    #demo-clock .dc-chip{display:inline-flex;align-items:center;justify-content:center;gap:4px;min-height:0;height:auto;font:600 12px/1.2 system-ui,sans-serif;color:#f4f1e8;background:#ffffff14;border:1px solid #ffffff2e;border-radius:99px;padding:5px 10px;cursor:pointer;white-space:nowrap}
    #demo-clock .dc-chip:hover{background:#ffffff2b;border-color:#ffffff52}
    #demo-clock .dc-chip[aria-pressed=true]{background:#d2f56e;border-color:#d2f56e;color:#0e241f}
    #demo-clock .dc-spacer{flex:1}
    #demo-clock .dc-mini{display:none;align-items:center;gap:8px;min-height:0;padding:0;border:0;background:transparent;color:#f4f1e8;font:600 13px/1 system-ui,sans-serif;cursor:pointer}
    #demo-clock .dc-dot{width:8px;height:8px;border-radius:50%;background:#9cc0b4}
    #demo-clock .dc-dot.on{background:#d2f56e}
    #demo-clock .dc-mini strong{font:700 15px/1 ui-monospace,SFMono-Regular,Consolas,monospace;color:#d2f56e}
    #demo-clock.collapsed .dc-body{display:none}
    #demo-clock.collapsed .dc-mini{display:inline-flex}
    @media(max-width:540px){body.has-demo-clock{padding-bottom:188px}#demo-clock{padding:10px 12px 12px}#demo-clock .dc-time{font-size:21px}#demo-clock .dc-chip{padding:5px 8px;font-size:11.5px}}`;
  document.head.append(style);
  document.body.classList.add('has-demo-clock');
  const box = document.createElement('div');
  box.id = 'demo-clock';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Демо-время');
  const statusText = value => value >= 15 ? 'Скидки активны' : 'Скидки с 15:00';
  box.innerHTML = `<button type="button" class="dc-mini" id="dc-expand" aria-label="Развернуть панель демо-времени"><span class="dc-dot${hour >= 15 ? ' on' : ''}"></span><strong>${shopTime(hour)}</strong><span>МСК · ${statusText(hour)}</span></button>
    <div class="dc-body">
      <div class="dc-top">
        <div class="dc-left"><span class="dc-title">Демо-время · МСК</span><span class="dc-time" id="dc-time">${shopTime(hour)}</span></div>
        <div class="dc-right"><span class="dc-state${hour >= 15 ? ' on' : ''}" id="dc-state">${statusText(hour)}</span><button type="button" class="dc-toggle" id="dc-collapse" title="Свернуть" aria-label="Свернуть панель демо-времени">−</button></div>
      </div>
      <div class="dc-slider-wrap"><input id="dc-range" type="range" min="6" max="22" step="0.5" value="${sliderHour}" aria-label="Время суток по Москве"></div>
      <div class="dc-scale"><span>06:00</span><span>10:00</span><b>15:00</b><span>18:30</span><span>22:00</span></div>
      <div class="dc-chips">${presets.map(([label, value]) => `<button type="button" class="dc-chip" data-hour="${value}" aria-pressed="${!real && Math.abs(value - hour) < 0.01}">${label}</button>`).join('')}<span class="dc-spacer"></span><button type="button" class="dc-chip" data-hour="real" aria-pressed="${real}">Реальное</button></div>
    </div>`;
  const applyCollapsed = state => {
    collapsed = state;
    box.classList.toggle('collapsed', state);
    document.body.classList.toggle('demo-clock-mini', state);
    try { localStorage.setItem('reloop:demo-clock-collapsed', state ? '1' : '0'); } catch {}
  };
  applyCollapsed(collapsed);
  const set = value => { try { value ? localStorage.setItem('reloop:demo-hour', value) : localStorage.removeItem('reloop:demo-hour'); } catch {} location.reload(); };
  const range = box.querySelector('#dc-range');
  const timeEl = box.querySelector('#dc-time');
  const stateEl = box.querySelector('#dc-state');
  range.addEventListener('input', () => {
    const val = Number(range.value);
    timeEl.textContent = shopTime(val);
    stateEl.textContent = statusText(val);
    stateEl.classList.toggle('on', val >= 15);
  });
  range.addEventListener('change', () => set(range.value));
  box.addEventListener('click', event => {
    if (event.target.closest('#dc-collapse')) return applyCollapsed(true);
    if (event.target.closest('#dc-expand')) return applyCollapsed(false);
    const button = event.target.closest('button[data-hour]');
    if (button) set(button.dataset.hour);
  });
  document.body.append(box);
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installDemoClock); else installDemoClock();
}
