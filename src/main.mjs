import { readConfig } from './config.mjs';
import { createApp } from './server.mjs';

try {
  const config = readConfig(process.env);
  const { server } = createApp(config);
  server.on('error', error => {
    console.error(`Сервер ReLoop AI: ${error.message}`);
    process.exitCode = 1;
  });
  server.listen(config.port, config.host, () => {
    console.log(`ReLoop AI · http://${config.host}:${config.port} · ${config.demo ? 'демо' : 'пилот'}`);
  });
  process.once('SIGINT', () => server.close());
  process.once('SIGTERM', () => server.close());
} catch (error) {
  console.error(`Запуск ReLoop AI: ${error.message}`);
  process.exitCode = 1;
}
