import { createApiClient } from '@messenger/shared';
import { queryClient } from './queryClient.js';
import { useStore } from './store.js';

let fallbackToken = null;
const storage = {
  getRefreshToken() {
    try { return sessionStorage.getItem('messenger.refresh') || fallbackToken; }
    catch { return fallbackToken; }
  },
  setRefreshToken(token) {
    fallbackToken = token;
    try { sessionStorage.setItem('messenger.refresh', token); } catch {}
  },
  clear() {
    fallbackToken = null;
    try { sessionStorage.removeItem('messenger.refresh'); } catch {}
  },
};

export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_URL || 'http://localhost:8000/api/v1',
  storage,
  onUser: (user) => useStore.getState().setUser(user),
  onUnauthorized: () => {
    useStore.getState().clearAuth();
    queryClient.clear();
  },
});

export async function restoreSession() {
  useStore.setState({ authState: 'loading', authError: null });
  try {
    if (!await api.restore()) useStore.getState().clearAuth();
  } catch (error) {
    if (error.status === 401) useStore.getState().clearAuth();
    else if (error.code !== 'SESSION_CHANGED') useStore.setState({ authState: 'error', authError: error.message });
  }
}
