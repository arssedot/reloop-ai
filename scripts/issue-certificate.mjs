import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const domain = process.argv[2];
assert.match(domain ?? '', /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i, 'Укажите публичное DNS-имя');
const workspace = new URL('../data/acme/', import.meta.url);
const acme = createRequire(new URL('package.json', workspace))('acme-client');
const output = new URL('issued/', workspace);
const challengeDir = new URL('webroot/.well-known/acme-challenge/', workspace);
await Promise.all([mkdir(output, { recursive: true }), mkdir(challengeDir, { recursive: true })]);

const accountPath = new URL('account.pem', output);
let accountKey;
try {
  accountKey = await readFile(accountPath);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  accountKey = await acme.crypto.createPrivateRsaKey();
  await writeFile(accountPath, accountKey, { mode: 0o600, flag: 'wx' });
}

const client = new acme.Client({ directoryUrl: acme.directory.letsencrypt.production, accountKey });
const [privateKey, csr] = await acme.crypto.createCsr({ altNames: [domain] });
const challengePath = token => {
  assert.match(token, /^[A-Za-z0-9_-]+$/);
  return new URL(token, challengeDir);
};

const fullchain = await client.auto({
  csr,
  termsOfServiceAgreed: true,
  challengePriority: ['http-01'],
  async challengeCreateFn(_authorization, { token }, value) {
    await writeFile(challengePath(token), value);
    const response = await fetch(`http://${domain}/.well-known/acme-challenge/${token}`, { signal: AbortSignal.timeout(8000) });
    assert.equal(response.status, 200, 'Публичный маршрут HTTP-01 не вернул HTTP 200');
    assert.ok((await response.text()).trim() === value, 'Публичный маршрут вернул неверный ответ HTTP-01');
  },
  async challengeRemoveFn(_authorization, { token }) {
    await rm(challengePath(token), { force: true });
  },
});

const [leaf, ...chain] = fullchain.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? [];
assert.ok(leaf && chain.length, 'Let’s Encrypt не вернул полную цепочку');
const certificate = new X509Certificate(leaf);
assert.equal(certificate.checkHost(domain), domain);
await Promise.all([
  writeFile(new URL('certificate.pem', output), `${leaf}\n`),
  writeFile(new URL('chain.pem', output), `${chain.join('\n')}\n`),
  writeFile(new URL('private-key.pem', output), privateKey, { mode: 0o600 }),
  ...chain.map((entry, index) => writeFile(new URL(`intermediate-${index + 1}.pem`, output), `${entry}\n`)),
]);
console.log(`Сертификат ${domain} действителен до ${certificate.validTo}`);
console.log(`Файлы для импорта сохранены в ${fileURLToPath(output)}`);
