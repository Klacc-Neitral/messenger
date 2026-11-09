const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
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
  const window = await start({ show: false, webRoot: process.env.MESSENGER_TEST_WEB_DIST });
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
      sessionStorage.setItem('messenger.refresh', auth.refresh_token);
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
  await window.loadURL('app://messenger/');
  const name = 'Проверка вложения.bin';
  const expected = [0, 32, 127, 128, 255];
  const target = path.join(app.getPath('userData'), name);
  const downloaded = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Electron не начал или не закончил скачивание')), 12_000);
    window.webContents.session.once('will-download', (event, item) => {
      if (event.defaultPrevented) { clearTimeout(timeout); reject(new Error('Electron заблокировал скачивание вложения')); return; }
      item.setSavePath(target);
      item.once('done', (_event, state) => {
        clearTimeout(timeout);
        if (state === 'completed') resolve(item.getFilename());
        else reject(new Error(`Состояние скачивания: ${state}`));
      });
    });
  });
  const [, fileName] = await Promise.all([
    window.webContents.executeJavaScript(`(async () => {
      const wait = async (selector) => {
        const end = Date.now() + 7000;
        while (Date.now() < end) {
          const node = document.querySelector(selector);
          if (node) return node;
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        throw new Error('Не найден элемент: ' + selector);
      };
      (await wait('.channel-row')).click();
      await wait('.attach-button:not([disabled])');
      const picker = await wait('input[type="file"]');
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(${JSON.stringify(expected)})], ${JSON.stringify(name)}));
      picker.files = data.files;
      picker.dispatchEvent(new Event('change', { bubbles: true }));
      (await wait('.selected-file .text-button')).click();
      (await wait('.attachment-card button:not([disabled])')).click();
    })()`),
    downloaded,
  ]);
  assert.equal(fileName, name);
  assert.deepEqual([...await readFile(target)], expected);
  const attached = (await second.messages(channel.id)).items.at(-1);
  assert.deepEqual(attached.attachment, { name, size: expected.length });
  assert.deepEqual([...await second.downloadFile(channel.id, attached.id)], expected);
  const remote = await second.updateProfile({ display_name: 'Собеседник в Electron', bio: 'Описание собеседника' });
  const own = { display_name: 'Мой профиль в Electron', bio: 'Профиль сохранён через интерфейс' };
  await window.webContents.executeJavaScript(`(async () => {
    const remote = ${JSON.stringify(remote)};
    const own = ${JSON.stringify(own)};
    const wait = async (selector, text) => {
      const end = Date.now() + 7000;
      while (Date.now() < end) {
        const node = document.querySelector(selector);
        if (node && (text === undefined || node.textContent === text)) return node;
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
      throw new Error('Не найден элемент профиля: ' + selector);
    };
    const close = '[aria-label="Закрыть профиль"]';
    (await wait('.chat-profile-link', remote.display_name)).click();
    await wait('.profile-bio', remote.bio);
    if (document.querySelector('.profile-details .primary-button')) throw new Error('Чужой профиль нельзя редактировать');
    (await wait(close)).click();
    (await wait('[aria-label="Мой профиль"]')).click();
    (await wait('.profile-details .primary-button', 'Редактировать профиль')).click();
    for (const [key, value] of Object.entries(own)) {
      const field = await wait('[name="' + key + '"]');
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    (await wait('.profile-details .primary-button:not([disabled])', 'Сохранить')).click();
    await wait('.profile-summary strong', own.display_name);
    await wait('.profile-bio', own.bio);
    (await wait(close)).click();
  })()`);
  assert.deepEqual(await second.profile(account.user.id), { ...account.user, ...own });
  assert.deepEqual(errors, []);
  await first.logout();
  await second.logout();
  console.log('Electron: авторизация, REST/WS, вложения и просмотр/редактирование профиля из интерфейса — OK');
}

check().then(() => { clearTimeout(deadline); app.exit(0); }).catch((error) => {
  console.error('Проверка Electron не пройдена:', error);
  clearTimeout(deadline);
  app.exit(1);
});
