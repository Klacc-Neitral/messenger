import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomUUID } from 'node:crypto';
import { createApiClient } from '@messenger/shared';
import { AppState } from './nativeAdapter.js';

const adapter = new URL('./nativeAdapter.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (['react-native', 'expo-crypto', 'expo-secure-store'].includes(specifier)) {
      return { url: adapter, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
process.env.EXPO_PUBLIC_API_URL = process.env.MOBILE_TEST_API_URL || 'http://localhost:8000/api/v1';
const NodeSocket = globalThis.WebSocket;
// Адаптер требует явный origin, иначе на Android handshake был бы отклонён сервером.
globalThis.WebSocket = class extends NodeSocket {
  constructor(url, protocols, options) {
    assert.equal(options?.headers?.Origin, 'app://messenger');
    super(url, protocols);
  }
};
const { api } = await import('../src/api.js');
const { queryClient } = await import('../src/queryClient.js');
const { useStore } = await import('../src/store.js');
const { historyKey, loadHistory, startRealtime } = await import('../src/realtime.js');

async function waitFor(predicate) {
  const deadline = Date.now() + 10_000;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error('Не дождались восстановления мобильной сессии');
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

test('Возврат из фона восстанавливает 55 пропущенных сообщений и продолжает WS-доставку', { timeout: 40_000 }, async () => {
  const suffix = randomUUID().replaceAll('-', '').slice(0, 12);
  const credentials = { username: `mobile_${suffix}`, password: randomUUID() };
  let saved = null;
  const peer = createApiClient({ baseUrl: api.baseUrl, storage: {
    getRefreshToken: () => saved, setRefreshToken: (value) => { saved = value; }, clear: () => { saved = null; },
  } });
  let stop;
  try {
    const account = await api.register(credentials);
    const other = await peer.register({ username: `native_peer_${suffix}`, password: randomUUID() });
    const channel = await api.createChannel({ kind: 'direct', member_ids: [other.user.id] });
    stop = startRealtime();
    const synchronized = () => {
      const state = useStore.getState();
      return state.connection === 'connected' && !state.syncing && !state.syncError;
    };
    await waitFor(synchronized);
    queryClient.setQueryData(historyKey(channel.id), await loadHistory(channel.id));
    const initial = await peer.sendMessage(channel.id, { client_message_id: randomUUID(), text: 'До сворачивания' });
    await waitFor(() => queryClient.getQueryData(historyKey(channel.id)).items.length === 1);
    AppState.emit('background');
    assert.equal(useStore.getState().connection, 'disconnected');
    for (let index = 0; index < 55; index += 1) {
      await peer.sendMessage(channel.id, { client_message_id: randomUUID(), text: `В фоне: ${index}` });
    }
    assert.equal(queryClient.getQueryData(historyKey(channel.id)).items.length, 1);
    AppState.emit('active');
    await waitFor(synchronized);
    const history = queryClient.getQueryData(historyKey(channel.id));
    assert.equal(history.items.length, 56);
    assert.equal(history.items[0].id, initial.id);
    assert.equal(new Set(history.items.map((message) => message.id)).size, 56);
    const live = await peer.sendMessage(channel.id, { client_message_id: randomUUID(), text: 'Снова онлайн' });
    await waitFor(() => queryClient.getQueryData(historyKey(channel.id)).items.at(-1)?.id === live.id);
    const bytes = Uint8Array.of(0, 17, 128, 255);
    const file = await peer.sendFile(channel.id, { client_message_id: randomUUID(), name: 'Мобильное вложение.bin', body: bytes });
    await waitFor(() => queryClient.getQueryData(historyKey(channel.id)).items.at(-1)?.id === file.id);
    assert.deepEqual(queryClient.getQueryData(historyKey(channel.id)).items.at(-1).attachment, { name: 'Мобильное вложение.bin', size: bytes.length });
    assert.deepEqual(await api.downloadFile(channel.id, file.id), bytes);
    await api.markRead(channel.id, file.id);
    const profileKey = ['profile', other.user.id];
    queryClient.setQueryData(profileKey, await api.profile(other.user.id));
    const updated = await peer.updateProfile({ display_name: 'Собеседник', bio: 'Описание для общего чата' });
    await waitFor(() => queryClient.getQueryState(profileKey)?.isInvalidated);
    assert.deepEqual(await api.profile(other.user.id), updated);
    const ownProfile = { display_name: 'Имя на телефоне', bio: 'Профиль с мобильного клиента' };
    assert.deepEqual(await api.updateProfile(ownProfile), { ...account.user, ...ownProfile });
    assert.deepEqual(await peer.profile(account.user.id), { ...account.user, ...ownProfile });
    const commonAccount = createApiClient({ baseUrl: api.baseUrl, storage: {
      getRefreshToken: () => null, setRefreshToken: () => {}, clear: () => {},
    } });
    assert.equal((await commonAccount.login(credentials)).user.id, account.user.id);
    assert.equal((await commonAccount.messages(channel.id)).items.at(-1).id, file.id);
    await commonAccount.logout();
  } finally {
    stop?.();
    await api.logout();
    await peer.logout();
    queryClient.clear();
  }
});
