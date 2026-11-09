const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const { createServer } = require('node:http');
const { once } = require('node:events');
const path = require('node:path');
const { app, BrowserWindow } = require('electron');

app.setPath('userData', process.env.MESSENGER_SMOKE_USER_DATA);
app.on('window-all-closed', () => {});
const deadline = setTimeout(() => { console.error('Web-сценарий превысил 120 секунд'); app.exit(1); }, 120_000);
const baseUrl = (process.env.VITE_API_URL || 'http://localhost:8000/api/v1').replace(/\/$/, '');

function ui(window, action, ...args) {
  return window.webContents.executeJavaScript(`(async () => {
    const until = async (predicate, label) => {
      const end = Date.now() + 7500;
      while (Date.now() < end) {
        const result = predicate();
        if (result) return result;
        await new Promise((resolve) => setTimeout(resolve, 25));
      }
      throw new Error('Web: не дождались ' + label);
    };
    const wait = (selector, text) => until(() => [...document.querySelectorAll(selector)]
      .find((node) => text === undefined || node.textContent.trim() === text), selector + ' ' + (text ?? ''));
    const click = async (selector, text) => (await wait(selector + ':not([disabled])', text)).click();
    const type = async (selector, value) => {
      const input = await wait(selector);
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value').set.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    return (${action.toString()})({ until, wait, click, type }, ...${JSON.stringify(args)});
  })()`);
}

async function credentialsForm(window, credentials, mode) {
  await ui(window, async ({ click, type, wait }, credentials, mode) => {
    await click('.auth-card .segmented-control button', mode);
    await type('input[name="username"]', credentials.username);
    await type('input[name="password"]', credentials.password);
    (await wait('.auth-card form')).requestSubmit();
  }, credentials, mode);
}

async function openChat(window, name) {
  await ui(window, async ({ wait }, name) => {
    (await wait('.channel-title', name)).closest('.channel-row').click();
    await wait('.composer textarea:not([disabled])');
  }, name);
}

async function createChat(window, members, title) {
  await ui(window, async ({ click, type, wait }, members, title) => {
    await click('.new-chat');
    if (title) {
      await click('dialog .segmented-control button', 'Группа');
      await type('dialog input[placeholder="Например, команда проекта"]', title);
    }
    await type(title ? 'dialog input[placeholder="alice, bob, carol"]' : 'dialog input[placeholder="username"]', members);
    (await wait('dialog form')).requestSubmit();
    await wait('.chat-heading h2', title || members);
    await wait('.composer textarea:not([disabled])');
  }, members, title ?? null);
}

async function send(window, message) {
  await ui(window, async ({ wait, type }, message) => {
    const input = await wait('.composer textarea:not([disabled])');
    await type('.composer textarea', message);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  }, message);
}

function download(window, target) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Web: загрузка файла не завершилась')), 10_000);
    window.webContents.session.once('will-download', (_event, item) => {
      item.setSavePath(target);
      item.once('done', (_event, state) => {
        clearTimeout(timeout);
        if (state === 'completed') resolve();
        else reject(new Error(`Web: состояние скачивания ${state}`));
      });
    });
  });
}

async function check() {
  await app.whenReady();
  const { createApiClient } = await import('@messenger/shared');
  const host = '127.0.0.1';
  const port = Number(process.env.MESSENGER_TEST_WEB_PORT || 5173);
  const root = process.env.MESSENGER_TEST_WEB_DIST || path.resolve(__dirname, '../dist');
  const server = createServer(async (request, response) => {
    const file = request.url === '/' ? 'index.html' : /^\/assets\/[\w.-]+\.(?:js|css)$/.test(request.url) ? request.url.slice(1) : null;
    if (!file) { response.writeHead(404).end(); return; }
    try {
      const data = await readFile(path.join(root, file));
      const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'application/javascript' };
      response.writeHead(200, { 'Content-Type': types[path.extname(file)] }).end(data);
    } catch { response.writeHead(404).end(); }
  });
  server.listen(port, host);
  await once(server, 'listening');
  console.log(`Web: Chromium проверяет production-сборку на http://${host}:${port}.`);
  const windows = [];
  async function browser() {
    const window = new BrowserWindow({ show: false, width: 1000, height: 780, webPreferences: {
      partition: `qa-${randomUUID()}`, sandbox: true, nodeIntegration: false, contextIsolation: true, backgroundThrottling: false,
    } });
    windows.push(window);
    await window.loadURL(`http://${host}:${port}`);
    window.webContents.debugger.attach('1.3');
    await window.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', { enabled: true });
    return window;
  }
  const testUser = (prefix) => ({ username: `${prefix}_${randomUUID().slice(0, 8)}`, password: randomUUID() });
  function client() {
    let refresh = null;
    return createApiClient({ baseUrl, storage: {
      getRefreshToken: () => refresh, setRefreshToken: (token) => { refresh = token; }, clear: () => { refresh = null; },
    } });
  }

  try {
    const [alice, bob] = await Promise.all([browser(), browser()]);
    const [a, b, c] = ['web_alice', 'web_bob', 'web_carol'].map(testUser);
    const author = client();
    const reader = client();
    const third = client();
    await Promise.all([credentialsForm(alice, a, 'Регистрация'), credentialsForm(bob, b, 'Регистрация'), third.register(c)]);
    for (const window of [alice, bob]) await ui(window, ({ wait }) => wait('.profile-trigger').then(() => true));
    await ui(bob, ({ click }) => click('[aria-label="Выйти из аккаунта"]'));
    await credentialsForm(bob, { ...b, password: 'wrong-password' }, 'Вход');
    await ui(bob, ({ wait }) => wait('.auth-card .form-error', 'Неверный username или пароль').then(() => true));
    await credentialsForm(bob, b, 'Вход');
    await ui(bob, ({ wait }) => wait('.profile-trigger').then(() => true));
    await bob.loadURL(`http://${host}:${port}`);
    await ui(bob, ({ wait }) => wait('.profile-trigger').then(() => true));
    console.log('Web: регистрация, неверный пароль, вход, выход и восстановление сессии.');

    await createChat(alice, b.username);
    await ui(alice, async ({ wait, type }) => {
      await wait('.chat-heading > span', 'в сети');
      await type('.composer textarea', 'Личное сообщение');
    });
    await ui(bob, ({ wait }) => wait('.channel-preview.typing-text', 'Печатает…').then(() => true));
    await send(alice, 'Личное сообщение');
    await ui(alice, ({ wait }) => wait('.receipt[aria-label="Отправлено"]').then(() => true));
    await ui(bob, ({ wait }) => wait('.unread-badge', '1').then(() => true));
    await openChat(bob, a.username);
    await ui(bob, ({ wait }) => wait('.message-text', 'Личное сообщение').then(() => true));
    assert.equal(await ui(bob, () => document.querySelectorAll('.day-separator').length), 1);
    await ui(alice, ({ wait }) => wait('.receipt[aria-label="Прочитано"]').then(() => true));
    await ui(bob, ({ until }) => until(() => !document.querySelector('.unread-badge'), 'сброса непрочитанных'));
    console.log('Web: личный чат, онлайн, печатает, доставка и прочтение.');

    await Promise.all([author.login(a), reader.login(b)]);
    const direct = (await author.channels()).items.find((channel) => channel.kind === 'direct');
    const requestPath = `/channels/${direct.id}/messages`;
    alice.webContents.session.webRequest.onBeforeRequest((details, callback) => {
      callback({ cancel: details.method === 'POST' && new URL(details.url).pathname.endsWith(requestPath) });
    });
    await send(alice, 'Отправка после сбоя');
    await ui(alice, ({ wait }) => wait('.retry-message').then(() => true));
    alice.webContents.session.webRequest.onBeforeRequest(null);
    await ui(alice, ({ click }) => click('.retry-message'));
    await ui(bob, ({ wait }) => wait('.message-text', 'Отправка после сбоя').then(() => true));
    assert.equal((await reader.messages(direct.id)).items.filter(({ text }) => text === 'Отправка после сбоя').length, 1);

    bob.webContents.session.webRequest.onBeforeRequest((details, callback) => callback({ cancel: details.resourceType === 'webSocket' }));
    await ui(bob, () => { window.dispatchEvent(new Event('online')); });
    await ui(alice, ({ wait }) => wait('.chat-heading > span', 'не в сети').then(() => true));
    for (let index = 0; index < 55; index += 1) {
      await author.sendMessage(direct.id, { client_message_id: randomUUID(), text: `Пропуск ${index}` });
    }
    assert.equal(await ui(bob, () => [...document.querySelectorAll('.message-text')].filter((node) => node.textContent.startsWith('Пропуск ')).length), 0);
    bob.webContents.session.webRequest.onBeforeRequest(null);
    await ui(bob, () => { window.dispatchEvent(new Event('online')); });
    await ui(bob, ({ until }) => until(() => {
      const missed = [...document.querySelectorAll('.message-text')].map((node) => node.textContent).filter((text) => text.startsWith('Пропуск '));
      const scroll = document.querySelector('.message-scroll');
      return missed.length === 55 && new Set(missed).size === 55 && scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90;
    }, 'догрузки 55 сообщений без дублей и прокрутки к последнему'));
    await bob.loadURL(`http://${host}:${port}`);
    await openChat(bob, a.username);
    assert.equal(await ui(bob, () => document.querySelectorAll('.message-bubble').length), 50);
    await ui(bob, async ({ click, until }) => {
      await click('.load-older');
      await until(() => document.querySelectorAll('.message-bubble').length === 57, 'загрузки ранней страницы');
    });
    bob.setContentSize(390, 800);
    await ui(bob, async ({ click, until }) => {
      await until(() => window.innerWidth < 650 && getComputedStyle(document.querySelector('.mobile-back')).display !== 'none', 'узкого интерфейса');
      await click('.mobile-back');
      await until(() => !document.querySelector('.chat-panel') && getComputedStyle(document.querySelector('.sidebar')).display !== 'none', 'возврата к чатам');
    });
    console.log('Web: повтор отправки, отключение WS, восстановление истории, пагинация и узкий интерфейс.');

    const groupName = 'Группа автотеста';
    await createChat(alice, `${b.username}, ${c.username}`, groupName);
    await send(alice, 'Сообщение группе');
    await openChat(bob, groupName);
    await ui(bob, ({ wait }) => wait('.message-text', 'Сообщение группе').then(() => true));
    await ui(alice, ({ wait }) => wait('.receipt[aria-label="Отправлено"]').then(() => true));
    const group = (await author.channels()).items.find((channel) => channel.title === groupName);
    const groupMessage = (await third.messages(group.id)).items[0];
    await third.markRead(group.id, groupMessage.id);
    await ui(alice, ({ wait }) => wait('.receipt[aria-label="Прочитано"]').then(() => true));

    const name = 'Вложение из браузера.bin';
    const bytes = [0, 37, 128, 255];
    await ui(alice, async ({ wait, click }, name, bytes) => {
      const input = await wait('input[type="file"]');
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], name));
      input.files = data.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
      await click('.selected-file .text-button', 'Отправить файл');
    }, name, bytes);
    const target = path.join(app.getPath('userData'), 'download.bin');
    await Promise.all([download(bob, target), ui(bob, ({ click }) => click('.attachment-card button'))]);
    assert.deepEqual([...await readFile(target)], bytes);

    const profile = { display_name: 'Имя из браузера', bio: 'Описание из браузера' };
    await ui(alice, async ({ click, type, wait }, profile) => {
      await click('.profile-trigger');
      await click('.profile-details .primary-button', 'Редактировать профиль');
      await type('[name="display_name"]', profile.display_name);
      await type('[name="bio"]', profile.bio);
      await click('.profile-details .primary-button', 'Сохранить');
      await wait('.profile-bio', profile.bio);
    }, profile);
    await ui(bob, async ({ click, wait }, profile) => {
      await click('.message-sender', profile.display_name);
      await wait('.profile-bio', profile.bio);
      if (document.querySelector('.profile-details .primary-button')) throw new Error('Web: чужой профиль доступен для редактирования');
    }, profile);
    console.log('Web: групповой чат, прочтение всеми, вложение с проверкой байтов и профили.');
  } finally {
    for (const window of windows) if (!window.isDestroyed()) window.destroy();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
}

check().then(() => { clearTimeout(deadline); app.exit(0); }).catch((error) => {
  console.error('Web-сценарий не пройден:', error);
  clearTimeout(deadline);
  app.exit(1);
});
