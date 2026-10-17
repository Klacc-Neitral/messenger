/**
 * Очередь не позволяет поздней записи SecureStore восстановить токен после выхода.
 * @param {{getItemAsync: Function, setItemAsync: Function, deleteItemAsync: Function}} secureStore
 * @returns {import('@messenger/shared/contracts').TokenStorage}
 */
export function createTokenStorage(secureStore) {
  const key = 'messenger.refresh';
  let pending = Promise.resolve();
  function enqueue(operation) {
    const result = pending.then(operation, operation);
    pending = result.catch(() => {});
    return result;
  }
  return {
    getRefreshToken: () => enqueue(() => secureStore.getItemAsync(key)),
    setRefreshToken: (token) => enqueue(() => secureStore.setItemAsync(key, token)),
    clear: () => enqueue(() => secureStore.deleteItemAsync(key)),
  };
}
