const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { app } = require('electron');
const { start } = require('../src/main.cjs');

app.setPath('userData', process.env.MESSENGER_SMOKE_USER_DATA);
const deadline = setTimeout(() => { console.error('Проверка Electron превысила 45 секунд'); app.exit(1); }, 45_000);
const baseUrl = (process.env.VITE_API_URL || 'http://localhost:8000/api/v1').replace(/\/$/, '');

async function check() {
  const { createApiClient } = await import('@messenger/shared');
  const storage = () => ({
    token: null,
    getRefreshToken() { return this.token; },
    setRefreshToken(value) { this.token = value; },
    clear() { this.token = null; },
  });
  const first = createApiClient({ baseUrl, storage: storage() });
  const second = createApiClient({ baseUrl, storage: storage() });
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const credentials = { username: `desktop_${suffix}`, password: randomUUID() };
  const account = await first.register(credentials);
  const peer = await second.register({ username: `peer_${suffix}`, password: randomUUID() });
  const channel = await first.createChannel({ kind: 'direct', member_ids: [peer.user.id] });
  const window = await start({ show: false });
  const preferences = window.webContents.getLastWebPreferences();
  assert.equal(preferences.contextIsolation, true);
  assert.equal(preferences.sandbox, true);
  assert.equal(preferences.nodeIntegration, false);
  assert.equal(preferences.webSecurity, true);
  assert.equal(preferences.webviewTag, false);
  const errors = [];
  window.webContents.on('console-message', (_event, details) => {
    if (details.level === 'error') errors.push(details.message);
  });
  const peerToken = await second.getAccessToken();

  // Выполняем сетевой сценарий в настоящем изолированном renderer с origin app://messenger.
  const result = await window.webContents.executeJavaScript(`(async () => {
    const input = ${JSON.stringify({ baseUrl, credentials, channelId: channel.id, userId: account.user.id, peerToken })};
    const request = async (route, method, body, token) => {
      const response = await fetch(input.baseUrl + route, {
        method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) throw new Error('REST ' + route + ': ' + response.status);
      return response.json();
    };
    const auth = await request('/auth/login', 'POST', input.credentials);
    if (auth.user.id !== input.userId) throw new Error('Аккаунт Electron отличается от общего API');
    const frames = [];
    const socket = new WebSocket(input.baseUrl.replace(/^http/, 'ws') + '/ws');
    socket.onopen = () => socket.send(JSON.stringify({ event: 'auth', payload: { access_token: auth.access_token } }));
    socket.onmessage = (event) => frames.push(JSON.parse(event.data));
    const wait = (predicate) => new Promise((resolve, reject) => {
      const end = Date.now() + 7000;
      const inspect = () => {
        const value = predicate();
        if (value) resolve(value);
        else if (Date.now() >= end) reject(new Error('Нет ожидаемого события WebSocket'));
        else setTimeout(inspect, 20);
      };
      inspect();
    });
    try {
      await wait(() => frames.find((frame) => frame.event === 'ready'));
      const sent = await request('/channels/' + input.channelId + '/messages', 'POST', {
        client_message_id: crypto.randomUUID(), text: 'Сообщение из Electron',
      }, auth.access_token);
      await wait(() => frames.find((frame) => frame.event === 'message.created' && frame.payload.message.id === sent.id));
      const incoming = await request('/channels/' + input.channelId + '/messages', 'POST', {
        client_message_id: crypto.randomUUID(), text: 'Ответ другого клиента',
      }, input.peerToken);
      await wait(() => frames.find((frame) => frame.event === 'message.created' && frame.payload.message.id === incoming.id));
      await request('/channels/' + input.channelId + '/read', 'PUT', { message_id: sent.id }, input.peerToken);
      await wait(() => frames.find((frame) => frame.event === 'read.updated' && frame.payload.last_read_message_id === sent.id));
      await wait(() => document.querySelector('#root form'));
      return {
        origin: location.origin, secure: isSecureContext,
        requireType: typeof window.require, processType: typeof window.process,
        platform: window.desktop?.platform, bridgeKeys: Object.keys(window.desktop || {}),
        rootRendered: document.querySelector('#root').childElementCount > 0,
        sentId: sent.id, incomingId: incoming.id,
        csp: (await fetch('app://messenger/')).headers.get('content-security-policy'),
      };
    } finally { socket.close(); }
  })()`);
  assert.equal(result.origin, 'app://messenger');
  assert.equal(result.secure, true);
  assert.equal(result.requireType, 'undefined');
  assert.equal(result.processType, 'undefined');
  assert.equal(result.platform, process.platform);
  assert.deepEqual(result.bridgeKeys, ['platform']);
  assert.equal(result.rootRendered, true);
  assert.match(result.csp, /script-src 'self'/);
  const history = await first.messages(channel.id);
  assert.equal(history.items.length, 2);
  assert.equal(history.items[0].id, result.sentId);
  assert.equal(history.items[1].id, result.incomingId);
  assert.deepEqual(errors, []);
  await first.logout();
  await second.logout();
  console.log('Electron: React-сборка, sandbox/preload/CSP, общий аккаунт, REST, WebSocket и прочтение — OK');
}

check().then(() => { clearTimeout(deadline); app.exit(0); }).catch((error) => {
  console.error('Проверка Electron не пройдена:', error);
  clearTimeout(deadline);
  app.exit(1);
});
