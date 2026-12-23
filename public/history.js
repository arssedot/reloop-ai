import { h, number, rub } from './ui.js';

const names = {
  'TRADITIONAL BAGUETTE': 'Традиционный багет',
  'CROISSANT': 'Круассан',
  'PAIN AU CHOCOLAT': 'Слойка с шоколадом',
  'BANETTE': 'Багет Banette',
  'BAGUETTE': 'Багет',
  'CEREAL BAGUETTE': 'Зерновой багет',
  'SPECIAL BREAD': 'Фирменный хлеб',
  'FORMULE SANDWICH': 'Набор с сэндвичем',
};
const calendar = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeZone: 'UTC' });
const eurRub = 88.6137;
const rateDate = '2026-12-23';
const rateSource = 'https://www.cbr.ru/currency_base/daily/?UniDbQuery.Posted=True&UniDbQuery.To=23.12.2026';
const photoCredits = {
  'TRADITIONAL BAGUETTE': ['tradition', 'Baguette-246424.jpg', 'cocoparisienne', 'CC0 1.0', 'https://creativecommons.org/publicdomain/zero/1.0/'],
  'CROISSANT': ['croissant', 'Croissant,_whole.jpg', 'SKopp', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
  'PAIN AU CHOCOLAT': ['chocolate', 'Pain_au_chocolat_Luc_Viatour.jpg', 'Luc Viatour', 'CC BY-SA 3.0', 'https://creativecommons.org/licenses/by-sa/3.0/'],
  'BANETTE': ['banette', 'Banette_.jpg', 'Geii', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
  'BAGUETTE': ['baguette', '01_Baguettes_de_pain.jpg', 'Nikchick', 'CC BY-SA 2.0', 'https://creativecommons.org/licenses/by-sa/2.0/'],
  'CEREAL BAGUETTE': ['grain', 'Seed_bread_(44040257381).jpg', 'Ella Olsson', 'CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0/'],
  'SPECIAL BREAD': ['bread', 'Mixed_bread_loaves.jpg', 'FotoDawg', 'CC BY 2.0', 'https://creativecommons.org/licenses/by/2.0/'],
  'FORMULE SANDWICH': ['sandwich', 'Sandwich_jambon-beurre.jpg', 'Nat', 'CC BY-SA 4.0', 'https://creativecommons.org/licenses/by-sa/4.0/'],
};

export const nameOf = article => names[article] || article;
export const dateOf = day => calendar.format(new Date(day));
export const archivePrice = cents => rub(cents * eurRub / 100);
export const currencyNote = () => `Чеки пересчитаны по курсу <a href="${h(rateSource)}" target="_blank" rel="noopener">Банка России на ${dateOf(rateDate)}</a> · 1 € = ${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 }).format(eurRub)} ₽.`;
export const priceRange = ({ minPrice, maxPrice }) =>
  archivePrice(minPrice) === archivePrice(maxPrice) ? archivePrice(minPrice) : `${archivePrice(minPrice)} – ${archivePrice(maxPrice)}`;
export const archivePhoto = name => Object.hasOwn(photoCredits, name)
  ? new URL(`./bakery/${photoCredits[name][0]}.jpg`, import.meta.url).pathname
  : null;
export const photoAttribution = () => Object.entries(photoCredits).map(([name, [, file, author, license, link]]) =>
  `<li><a href="https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file)}" target="_blank" rel="noopener">${h(nameOf(name))}</a> · ${h(author)} · <a href="${h(link)}" target="_blank" rel="noopener">${h(license)}</a></li>`).join('');
export const forecastNames = { catboost: 'CatBoost', lightgbm: 'LightGBM' };
export function primaryForecast(bakery, horizon = 'daily', hour) {
  const selection = bakery.selection?.[horizon];
  const period = hour < (bakery.markdownStartHour ?? 15) ? 'beforeMarkdown' : 'markdown';
  const model = hour === undefined ? selection?.model : selection?.byTime?.[period]?.model ?? selection?.model;
  return model === 'lightgbm' ? 'lightgbm' : 'catboost';
}
export function forecastScore(bakery) {
  const score = bakery.showcaseMetrics;
  if (!score) return '';
  const model = primaryForecast(bakery);
  return `WAPE по восьми позициям за ${period(bakery.test)}. ${forecastNames[model]} · <strong>${number(score[model].wape)}%</strong>. Базовый прогноз · <strong>${number(score.baseline.wape)}%</strong>.`;
}
export const period = ({ start, end }) => `${dateOf(start)} – ${dateOf(end)}`;
export const dates = (days, selected) => days.slice().reverse().map(({ date }) =>
  `<option value="${h(date)}"${date === selected ? ' selected' : ''}>${dateOf(date)}</option>`).join('');
