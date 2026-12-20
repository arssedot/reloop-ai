import { telegramConfig } from '../src/config.mjs';
import { botRequest, webAppButton } from '../src/telegram.mjs';

async function setup() {
  const [option, ...rest] = process.argv.slice(2);
  if (rest.length || (option && option !== '--profile-only')) throw new Error('Допустимый аргумент: --profile-only');
  const { token, webhookSecret, publicUrl, username } = telegramConfig(process.env);
  if (!token) throw new Error('Укажите TELEGRAM_BOT_TOKEN');
  const profileOnly = option === '--profile-only';
  if (!profileOnly && (!webhookSecret || !publicUrl)) throw new Error('Укажите TELEGRAM_WEBHOOK_SECRET и PUBLIC_URL');
  const call = (method, parameters = {}) => botRequest(token, method, parameters);
  const bot = await call('getMe');
  if (bot.username?.toLowerCase() !== username.toLowerCase()) throw new Error('Токен принадлежит другому боту');

  if (!profileOnly) {
    const health = await fetch(`${publicUrl}/healthz`, { signal: AbortSignal.timeout(8000), redirect: 'error' });
    if (!health.ok || (await health.json()).ok !== true) throw new Error('Сервер не прошёл проверку /healthz');
  }
  await call('setMyCommands', { commands: [
    { command: 'start', description: 'Открыть витрину' },
    { command: 'help', description: 'Как забронировать и забрать заказ' },
  ] });
  await call('setMyShortDescription', { short_description: 'Вечерние предложения кофеен и пекарен рядом с вами.' });
  await call('setMyDescription', { description: 'ReLoop AI показывает выпечку и десерты со скидкой. Выберите предложение, забронируйте порцию и покажите код на кассе при самовывозе.' });
  if (profileOnly) {
    console.log(`@${bot.username}: команды и описания обновлены`);
    return;
  }

  const url = `${publicUrl}/api/telegram/webhook`;
  await call('setWebhook', { url, secret_token: webhookSecret, allowed_updates: ['message'] });
  await call('setChatMenuButton', { menu_button: { type: 'web_app', ...webAppButton(`${publicUrl}/`) } });
  const [webhook, menu] = await Promise.all([call('getWebhookInfo'), call('getChatMenuButton')]);
  if (webhook.url !== url || menu.web_app?.url !== webAppButton(publicUrl).web_app.url) throw new Error('Telegram не подтвердил настройки');
  console.log(`@${bot.username}: ${webhook.url}`);
  if (webhook.last_error_message) console.warn(`Последняя ошибка доставки Telegram: ${webhook.last_error_message}`);
}

setup().catch(error => { console.error(error.message); process.exitCode = 1; });
