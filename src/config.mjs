import { resolve } from 'node:path';

export function telegramConfig(env) {
  const username = (env.TELEGRAM_BOT_USERNAME || 'reloopaibot').replace(/^@/, '');
  const token = env.TELEGRAM_BOT_TOKEN || undefined;
  const webhookSecret = env.TELEGRAM_WEBHOOK_SECRET || undefined;
  const url = URL.parse(env.PUBLIC_URL || '');
  if (!/^\w{5,32}$/.test(username)) throw new Error('Некорректный TELEGRAM_BOT_USERNAME');
  if (token && !/^\d+:[\w-]+$/.test(token)) throw new Error('Некорректный TELEGRAM_BOT_TOKEN');
  if (webhookSecret && !/^[\w-]{24,256}$/.test(webhookSecret)) throw new Error('TELEGRAM_WEBHOOK_SECRET: от 24 до 256 букв, цифр, дефисов или подчёркиваний');
  if (env.PUBLIC_URL && !(url?.protocol === 'https:' && url.href === `${url.origin}/`)) {
    throw new Error('PUBLIC_URL должен быть корневым HTTPS-адресом');
  }
  return { username, token, webhookSecret, publicUrl: url?.origin };
}

export function readConfig(env) {
  if (env.DEMO_MODE && !['0', '1'].includes(env.DEMO_MODE)) throw new Error('DEMO_MODE: 0 или 1');
  const demo = env.DEMO_MODE !== '0';
  const telegram = telegramConfig(env);
  const port = Number(env.PORT || 3000);
  const dbPath = env.DB_PATH || `data/${demo ? 'reloop' : 'reloop-pilot'}.sqlite`;
  const adminKey = env.ADMIN_KEY || undefined;
  const posKey = env.POS_KEY || undefined;
  const discountStart = Number(env.DISCOUNT_START_HOUR || 15);
  const discountWindow = Number(env.DISCOUNT_WINDOW_HOURS || 7);

  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT: целое число от 1 до 65535');
  if (!Number.isInteger(discountStart) || discountStart < 15 || discountStart > 23) {
    throw new Error('DISCOUNT_START_HOUR: целый час от 15 до 23');
  }
  if (!Number.isInteger(discountWindow) || discountWindow < 1 || discountWindow > 24) {
    throw new Error('DISCOUNT_WINDOW_HOURS: от 1 до 24 часов');
  }
  if (!demo && (!telegram.token || !telegram.webhookSecret || !telegram.publicUrl || !adminKey)) {
    throw new Error('Для пилота нужны TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, PUBLIC_URL и ADMIN_KEY');
  }
  if ([adminKey, posKey].some(key => key && (key.length < 24 || !/^[\x21-\x7E]+$/.test(key)))) {
    throw new Error('ADMIN_KEY и POS_KEY: не менее 24 печатных ASCII-символов без пробелов');
  }

  return {
    ...telegram, demo, port, adminKey, posKey,
    pricingPolicy: { discountStart, discountWindow },
    host: env.HOST || '127.0.0.1',
    dbPath: dbPath === ':memory:' ? dbPath : resolve(dbPath),
    catalogPath: env.CATALOG_FILE || undefined,
    city: env.CITY || undefined,
  };
}
