import { createApiClient } from '@messenger/shared';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { createTokenStorage } from './tokenStorage.js';
import { queryClient } from './queryClient.js';
import { useStore } from './store.js';

// На физическом телефоне EXPO_PUBLIC_API_URL должен содержать LAN-адрес компьютера.
export const api = createApiClient({
  baseUrl: process.env.EXPO_PUBLIC_API_URL || (Platform.OS === 'android'
    ? 'http://10.0.2.2:8000/api/v1' : 'http://localhost:8000/api/v1'),
  storage: createTokenStorage(SecureStore),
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
