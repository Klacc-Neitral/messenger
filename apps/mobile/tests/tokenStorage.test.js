import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTokenStorage } from '../src/tokenStorage.js';

test('Выход ожидает незавершённую запись SecureStore и удаляет её результат', async () => {
  let release;
  let value = null;
  const storage = createTokenStorage({
    getItemAsync: async () => value,
    setItemAsync: async (_key, token) => { await new Promise((resolve) => { release = resolve; }); value = token; },
    deleteItemAsync: async () => { value = null; },
  });
  const write = storage.setRefreshToken('refresh-before-logout');
  await Promise.resolve();
  const clear = storage.clear();
  release();
  await Promise.all([write, clear]);
  assert.equal(await storage.getRefreshToken(), null);
});

test('Ошибка хранилища передаётся клиенту и не блокирует следующую операцию', async () => {
  let value = null;
  const storage = createTokenStorage({
    getItemAsync: async () => value,
    setItemAsync: async () => { throw new Error('SecureStore недоступен'); },
    deleteItemAsync: async () => { value = null; },
  });
  await assert.rejects(storage.setRefreshToken('token'), /SecureStore недоступен/);
  await storage.clear();
  assert.equal(await storage.getRefreshToken(), null);
});
