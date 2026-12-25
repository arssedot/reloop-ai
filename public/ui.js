export const categories = { bakery: 'Выпечка', savory: 'Сытное', dessert: 'Десерты' };
export const allergens = { gluten: 'Глютен', milk: 'Молоко', eggs: 'Яйца', nuts: 'Орехи', fish: 'Рыба', soy: 'Соя', sesame: 'Кунжут' };
export const orderStates = { reserved: 'Забронирован', demo_paid: 'Демо-оплата', picked_up: 'Выдан', expired: 'Истёк', cancelled: 'Отменён' };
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
  const steps = Array.from({ length: 33 }, (_, i) => 6 + i / 2);
  const current = demoClockValue();
  const style = document.createElement('style');
  style.textContent = '#demo-clock{position:fixed;right:12px;bottom:12px;z-index:50;display:flex;gap:6px;align-items:center;flex-wrap:wrap;max-width:calc(100vw - 24px);padding:8px 10px;border-radius:12px;background:#1f2a24;color:#fff;font:13px system-ui,sans-serif;box-shadow:0 4px 18px #0004}#demo-clock select,#demo-clock button{font:inherit;border-radius:8px;border:0;padding:4px 8px}#demo-clock small{opacity:.75}';
  document.head.append(style);
  const box = document.createElement('div');
  box.id = 'demo-clock';
  box.setAttribute('role', 'group');
  box.setAttribute('aria-label', 'Демо-время');
  box.innerHTML = '<strong>Демо-время (МСК)</strong><button type="button" data-step="-0.5" aria-label="Раньше на 30 минут">−30</button>'
    + '<select aria-label="Время" id="demo-clock-select"><option value="">18:30 по умолчанию</option><option value="real">Реальное время</option>'
    + steps.map(t => '<option value="' + t + '"' + (String(t) === current ? ' selected' : '') + '>' + shopTime(t) + '</option>').join('') + '</select>'
    + '<button type="button" data-step="0.5" aria-label="Позже на 30 минут">+30</button><small>Скидки только с 15:00</small>';
  box.querySelector('select').value = current;
  const set = value => { try { value ? localStorage.setItem('reloop:demo-hour', value) : localStorage.removeItem('reloop:demo-hour'); } catch {} location.reload(); };
  box.addEventListener('change', event => { if (event.target.id === 'demo-clock-select') set(event.target.value); });
  box.addEventListener('click', event => {
    const step = Number(event.target.dataset?.step);
    if (step) set(String(Math.min(22, Math.max(6, demoHour() + step))));
  });
  document.body.append(box);
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installDemoClock); else installDemoClock();
}
