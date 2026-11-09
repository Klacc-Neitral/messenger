/** Сравнение положительных BIGINT без преобразования в Number. */
export function compareIds(first, second) {
  if (first === second) return 0;
  return first.length - second.length || (first < second ? -1 : 1);
}

/** @param {...import('./contracts.js').Message[]} batches */
export function mergeMessages(...batches) {
  return [...new Map(batches.flat().map((message) => [message.id, message])).values()]
    .sort((first, second) => compareIds(first.id, second.id));
}

/** @param {import('./contracts.js').Message} message @param {import('./contracts.js').Channel} channel */
export function isMessageRead(message, channel) {
  const others = channel.members.filter((member) => member.id !== message.sender_id);
  const receipts = new Map(channel.read_receipts.map((receipt) => [receipt.user_id, receipt.last_read_message_id]));
  return others.length > 0 && others.every((member) => {
    const id = receipts.get(member.id);
    return id != null && compareIds(id, message.id) >= 0;
  });
}

/** UUID v4; нативный клиент может передать собственный генератор в WS-клиент. */
export function createId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
export const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function fileSizeError(size) {
  if (!Number.isSafeInteger(size) || size <= 0) return 'Файл пуст или недоступен';
  if (size > MAX_FILE_BYTES) return 'Максимальный размер файла — 10 МиБ';
  return null;
}

export function formatFileSize(size) {
  if (size < 1024) return `${size} Б`;
  const [value, unit] = size < 1024 ** 2 ? [size / 1024, 'КиБ'] : [size / 1024 ** 2, 'МиБ'];
  return `${new Intl.NumberFormat('ru', { maximumFractionDigits: 1 }).format(value)} ${unit}`;
}
