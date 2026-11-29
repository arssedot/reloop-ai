import { createHmac, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function secretMatches(received, expected) {
  if (typeof received !== 'string' || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function verifyInitData(raw, token, now = Date.now()) {
  if (!raw || !token) return null;
  const fields = new URLSearchParams(raw);
  if (new Set(fields.keys()).size !== [...fields.keys()].length) return null;
  const hash = fields.get('hash');
  fields.delete('hash');
  fields.sort();
  const canonical = [...fields].map(([key, val]) => `${key}=${val}`).join('\n');
  const key = createHmac('sha256', 'WebAppData').update(token).digest();
  const expected = createHmac('sha256', key).update(canonical).digest('hex');
  const age = now / 1000 - Number(fields.get('auth_date'));
  if (!secretMatches(hash, expected) || !Number.isFinite(age) || age < -60 || age > 86400) return null;
  try {
    const user = JSON.parse(fields.get('user'));
    return Number.isSafeInteger(user?.id) && user.id > 0 ? String(user.id) : null;
  } catch {
    return null;
  }
}

export async function botRequest(token, method, body) {
  try {
    const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000), redirect: 'error'
    });
    const data = await response.json();
    if (!data.ok) throw new Error(`Telegram ответил кодом ${data.error_code || response.status}`);
    return data.result;
  } catch (error) {
    if (error.message.startsWith('Telegram ответил')) throw error;
    throw new Error('Запрос к Telegram Bot API не выполнен');
  }
}

export function webAppButton(url) {
  return { text: 'Открыть витрину', web_app: { url } };
}

async function setup() {
  const { TELEGRAM_BOT_TOKEN: token, TELEGRAM_WEBHOOK_SECRET: secret, PUBLIC_URL: publicUrl, TELEGRAM_BOT_USERNAME: username = 'reloopaibot' } = process.env;
  const url = new URL(publicUrl || 'http://localhost');
  if (!/^\d+:[\w-]+$/.test(token || '') || !/^[\w-]{24,256}$/.test(secret || '') || url.protocol !== 'https:' || url.href !== `${url.origin}/`) {
    throw new Error('Нужны TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET и корневой HTTPS-адрес PUBLIC_URL');
  }
  const bot = await botRequest(token, 'getMe', {});
  if (bot.username?.toLowerCase() !== username.toLowerCase()) throw new Error('Токен принадлежит другому боту');
  await botRequest(token, 'setWebhook', { url: `${url.origin}/api/telegram/webhook`, secret_token: secret, allowed_updates: ['message'] });
  await botRequest(token, 'setChatMenuButton', { menu_button: { type: 'web_app', ...webAppButton(url.href) } });
  const webhook = await botRequest(token, 'getWebhookInfo', {});
  console.log(`@${bot.username}: ${webhook.url}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  setup().catch(error => { console.error(error.message); process.exitCode = 1; });
}
