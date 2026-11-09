import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomUUID } from 'node:crypto';
import { createApiClient } from '@messenger/shared';
import { choose, files, Paths, shared } from './attachmentAdapter.js';

const native = new URL('./nativeAdapter.js', import.meta.url).href;
const storage = new URL('./attachmentAdapter.js', import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (['react-native', 'expo-secure-store'].includes(specifier)) return { url: native, shortCircuit: true };
    if (['expo/fetch', 'expo-document-picker', 'expo-file-system', 'expo-sharing'].includes(specifier)) return { url: storage, shortCircuit: true };
    return next(specifier, context);
  },
});
process.env.EXPO_PUBLIC_API_URL = process.env.MOBILE_TEST_API_URL || 'http://localhost:8000/api/v1';
const { api } = await import('../src/api.js');
const { pickAttachment, sendAttachment, saveAttachment } = await import('../src/attachmentFiles.js');

test('Выбор файла: отмена, проверка размера и очистка только копий в кэше', async () => {
  choose({ canceled: true, assets: null });
  assert.equal(await pickAttachment(), null);
  for (const uri of ['file:///qa-cache/large.bin', 'file:///documents/original.bin']) {
    files.set(uri, Uint8Array.of(1));
    choose({ canceled: false, assets: [{ uri, name: 'large.bin', size: 10 * 1024 * 1024 + 1 }] });
    await assert.rejects(pickAttachment(), /10 МиБ/);
  }
  assert.equal(files.has('file:///qa-cache/large.bin'), false);
  assert.deepEqual(files.get('file:///documents/original.bin'), Uint8Array.of(1));
});

test('Мобильный адаптер сохраняет файл при ошибке и передаёт скачанные байты в системное меню', { timeout: 20_000 }, async () => {
  const peer = createApiClient({ baseUrl: api.baseUrl, storage: { getRefreshToken: () => null, setRefreshToken: () => {}, clear: () => {} } });
  try {
    await api.register({ username: `mobile_file_${randomUUID().slice(0, 8)}`, password: randomUUID() });
    const other = await peer.register({ username: `file_peer_${randomUUID().slice(0, 8)}`, password: randomUUID() });
    const channel = await api.createChannel({ kind: 'direct', member_ids: [other.user.id] });
    const uri = 'file:///qa-cache/picked.bin';
    const name = 'Мобильный отчёт.bin';
    const bytes = Uint8Array.of(0, 128, 255);
    files.set(uri, bytes);
    choose({ canceled: false, assets: [{ uri, name }] });
    const picked = await pickAttachment();
    assert.equal(picked.size, bytes.length);
    const key = randomUUID();
    await assert.rejects(sendAttachment(randomUUID(), key, picked), (error) => error.status === 404);
    assert.deepEqual(files.get(uri), bytes);
    const message = await sendAttachment(channel.id, key, picked);
    assert.equal(files.has(uri), false);
    assert.deepEqual((await peer.messages(channel.id)).items[0].attachment, { name, size: bytes.length });
    await assert.rejects(saveAttachment(channel.id, message.id, { name, size: bytes.length + 1 }), /Размер скачанного/);
    assert.equal(shared.length, 0);
    await saveAttachment(channel.id, message.id, message.attachment);
    assert.deepEqual(shared, [{ uri: `${Paths.cache.uri}messenger-files/${channel.id}/${message.id}/${name}`, bytes }]);
  } finally {
    await api.logout();
    await peer.logout();
    files.clear();
    shared.length = 0;
  }
});
