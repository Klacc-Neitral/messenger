import { fetch as expoFetch } from 'expo/fetch';
import { getDocumentAsync } from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { isAvailableAsync, shareAsync } from 'expo-sharing';
import { fileSizeError } from '@messenger/shared';
import { api } from './api.js';

export async function pickAttachment() {
  const result = await getDocumentAsync({ multiple: false, copyToCacheDirectory: true });
  if (result.canceled) return null;
  const asset = result.assets[0];
  const file = { uri: asset.uri, name: asset.name, size: asset.size ?? new File(asset.uri).size };
  const error = fileSizeError(file.size);
  if (error) {
    discardPickedFile(file);
    throw new Error(error);
  }
  return file;
}

export function discardPickedFile(file) {
  // Удаляем только копию, созданную picker в кэше приложения.
  if (!file.uri.startsWith(`${Paths.cache.uri.replace(/\/$/, '')}/`)) return;
  try { new File(file.uri).delete(); } catch {}
}

export async function sendAttachment(channelId, clientMessageId, file) {
  const message = await api.sendFile(channelId, {
    client_message_id: clientMessageId, name: file.name, body: new File(file.uri),
  }, expoFetch);
  discardPickedFile(file);
  return message;
}

export async function saveAttachment(channelId, messageId, attachment) {
  if (!await isAvailableAsync()) throw new Error('На устройстве недоступно меню сохранения файла');
  const bytes = await api.downloadFile(channelId, messageId, expoFetch);
  if (bytes.length !== attachment.size) throw new Error('Размер скачанного файла не совпадает');
  const folder = new Directory(Paths.cache, 'messenger-files', channelId, messageId);
  folder.create({ intermediates: true, idempotent: true });
  const file = new File(folder, attachment.name);
  file.create({ overwrite: true });
  await file.write(bytes);
  // Системному получателю нужна копия после закрытия меню; её очищает ОС как кэш.
  await shareAsync(file.uri, { dialogTitle: 'Сохранить или открыть файл' });
}
