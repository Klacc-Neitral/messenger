const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { mkdtemp, writeFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { resolveAsset, createAssetHandler } = require('../src/protocol.cjs');

test('Протокол ограничивает origin, каталог и специальные пути Windows', () => {
  const root = path.resolve('web-dist');
  assert.equal(resolveAsset(root, 'app://messenger/'), path.join(root, 'index.html'));
  assert.equal(resolveAsset(root, 'app://messenger/assets/main.js?v=1'), path.join(root, 'assets/main.js'));
  for (const url of [
    'https://messenger/', 'app://other/index.html', 'app://messenger:80/',
    'app://user@messenger/', 'app://messenger/%2e%2e%2fsecret',
    'app://messenger/%5c..%5csecret', 'app://messenger/C%3a/secret',
    'app://messenger/index.html%3asecret', 'app://messenger/%00', 'app://messenger/%zz',
  ]) assert.throws(() => resolveAsset(root, url), url);
});

test('Существующий файл получает CSP; отсутствующий ресурс не превращается в HTML', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'messenger-protocol-'));
  try {
    await writeFile(path.join(root, 'index.html'), '<main>Мессенджер</main>');
    const handler = createAssetHandler(root, async () => new Response('<main>Мессенджер</main>', {
      headers: { 'Content-Type': 'text/html' },
    }));
    const response = await handler(new Request('app://messenger/'));
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await handler(new Request('app://messenger/missing.js'))).status, 404);
    assert.equal((await handler(new Request('app://other/'))).status, 403);
    assert.equal((await handler(new Request('app://messenger/', { method: 'POST' }))).status, 405);
    const head = await handler(new Request('app://messenger/', { method: 'HEAD' }));
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
  } finally { await rm(root, { recursive: true, force: true }); }
});
