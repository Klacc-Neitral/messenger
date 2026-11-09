import assert from 'node:assert/strict';
import test from 'node:test';
import { createApiClient, createRealtimeClient, mergeMessages, isMessageRead, reconnectDelay } from '../src/index.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const memory = () => {
  let value = null;
  return { getRefreshToken: () => value, setRefreshToken: (token) => { value = token; }, clear: () => { value = null; } };
};
const auth = { user: { id: 'user', username: 'alice' }, access_token: 'old', refresh_token: 'refresh' };

test('Одновременные 401 используют один refresh и повторяют запросы с новым access', async () => {
  let refreshes = 0;
  const client = createApiClient({ baseUrl: 'http://test/api/v1', storage: memory(), fetchImpl: async (url, options) => {
    if (url.endsWith('/auth/login')) return json(auth);
    if (url.endsWith('/auth/refresh')) {
      refreshes += 1;
      await new Promise((resolve) => setTimeout(resolve, 15));
      return json({ access_token: 'new' });
    }
    return options.headers.Authorization === 'Bearer new' ? json({ items: [] }) : json({ error: { code: 'INVALID_TOKEN', message: 'Истёк JWT' } }, 401);
  } });
  await client.login({ username: 'alice', password: 'password' });
  const results = await Promise.all([client.channels(), client.channels(), client.channels()]);
  assert.equal(refreshes, 1);
  assert.deepEqual(results, [{ items: [] }, { items: [] }, { items: [] }]);
});

test('Поздний refresh после выхода не восстанавливает сессию', async () => {
  let complete;
  let requested;
  const waiting = new Promise((resolve) => { requested = resolve; });
  let cleared = 0;
  const storage = memory();
  const client = createApiClient({ baseUrl: 'http://test', storage, onUnauthorized: () => { cleared += 1; }, fetchImpl: async (url) => {
    if (url.endsWith('/auth/login')) return json(auth);
    requested();
    return new Promise((resolve) => { complete = resolve; });
  } });
  await client.login({ username: 'alice', password: 'password' });
  const refresh = client.refreshAccess();
  await waiting;
  await client.logout();
  complete(json({ access_token: 'late' }));
  await assert.rejects(refresh, (error) => error.code === 'SESSION_CHANGED');
  assert.equal(storage.getRefreshToken(), null);
  assert.equal(cleared, 1);
});

test('Сбой сети при refresh сохраняет refresh для последующей попытки', async () => {
  const storage = memory();
  let offline = true;
  const client = createApiClient({ baseUrl: 'http://test', storage, fetchImpl: async (url) => {
    if (url.endsWith('/auth/login')) return json(auth);
    if (offline) throw new TypeError('offline');
    return json({ access_token: 'new' });
  } });
  await client.login({ username: 'alice', password: 'password' });
  await assert.rejects(client.refreshAccess(), (error) => error.code === 'NETWORK_ERROR');
  assert.equal(storage.getRefreshToken(), 'refresh');
  offline = false;
  assert.equal(await client.refreshAccess(), 'new');
});

test('Слияние сохраняет точность BIGINT, а группа считается прочитанной всеми адресатами', () => {
  const first = { id: '9007199254740992', sender_id: 'alice' };
  const second = { id: '9007199254740993', sender_id: 'alice' };
  assert.deepEqual(mergeMessages([second], [first, second]), [first, second]);
  const channel = { members: [{ id: 'alice' }, { id: 'bob' }, { id: 'carol' }], read_receipts: [
    { user_id: 'bob', last_read_message_id: second.id }, { user_id: 'carol', last_read_message_id: first.id },
  ] };
  assert.equal(isMessageRead(first, channel), true);
  assert.equal(isMessageRead(second, channel), false);
});

test('При 401 загрузка файла повторяется с теми же байтами, именем и ключом', async () => {
  const bytes = Uint8Array.of(0, 32, 255);
  const name = 'Файл + №1.bin';
  const sent = [];
  const client = createApiClient({ baseUrl: 'http://test', storage: memory(), fetchImpl: async (url) => {
    if (url.endsWith('/auth/login')) return json(auth);
    if (url.endsWith('/auth/refresh')) return json({ access_token: 'new' });
    throw new Error('Для файла нужен выделенный транспорт');
  } });
  const transport = async (url, options) => {
    sent.push([url, options.headers.Authorization]);
    assert.equal(decodeURIComponent(options.headers['X-File-Name']), name);
    assert.deepEqual(options.body, bytes);
    return sent.length === 1 ? json({ error: { code: 'INVALID_TOKEN' } }, 401) : json({ id: '7', attachment: { name, size: 3 } }, 201);
  };
  await client.login({ username: 'alice', password: 'password' });
  const result = await client.sendFile('channel', { client_message_id: 'same-key', name, body: bytes }, transport);
  assert.deepEqual(result.attachment, { name, size: 3 });
  assert.deepEqual(sent, [
    ['http://test/channels/channel/messages/file?client_message_id=same-key', 'Bearer old'],
    ['http://test/channels/channel/messages/file?client_message_id=same-key', 'Bearer new'],
  ]);
  await assert.rejects(client.downloadFile('channel', '7', async () => new Response('<html>Proxy</html>', {
    headers: { 'Content-Type': 'text/html' },
  })), (error) => error.code === 'INVALID_RESPONSE');
});

test('После WS 4401 access обновляется, а новое соединение сначала отправляет auth', async () => {
  const sockets = [];
  const statuses = [];
  let refreshes = 0;
  class Socket {
    constructor() { this.readyState = 0; this.sent = []; sockets.push(this); }
    send(value) { this.sent.push(JSON.parse(value)); }
    close(code = 1000) { this.readyState = 3; this.onclose?.({ code }); }
    open() { this.readyState = 1; this.onopen?.(); }
  }
  const client = createRealtimeClient({
    api: { baseUrl: 'http://test/api/v1', getAccessToken: async () => refreshes ? 'new' : 'old', refreshAccess: async () => { refreshes += 1; } },
    WebSocketImpl: Socket, random: () => 0,
    onStatus: (status) => statuses.push(status), onEvent: () => {},
  });
  try {
    client.start();
    await new Promise((resolve) => setImmediate(resolve));
    sockets[0].open();
    assert.deepEqual(sockets[0].sent[0], { event: 'auth', payload: { access_token: 'old' } });
    sockets[0].close(4401);
    await new Promise((resolve) => setTimeout(resolve, 850));
    sockets[1].open();
    assert.equal(refreshes, 1);
    assert.equal(sockets[1].sent[0].payload.access_token, 'new');
    assert.ok(statuses.includes('reconnecting'));
  } finally { client.stop(); }
  assert.equal(reconnectDelay(0, () => 0.5), 1000);
  assert.equal(reconnectDelay(4, () => 0.5), 16_000);
  assert.equal(reconnectDelay(20, () => 1), 30_000);
});
