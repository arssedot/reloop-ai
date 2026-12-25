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

export async function api(path, { method = 'GET', body, headers = {} } = {}) {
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
