import { randomUUID } from 'node:crypto';

// Только адаптер тестовой среды: приложение использует настоящие React Native и Expo-модули.
const listeners = new Map();
let token = null;
export { randomUUID };
export const Platform = { OS: 'ios' };
export const AppState = {
  currentState: 'active',
  addEventListener(event, callback) {
    const group = listeners.get(event) || new Set();
    group.add(callback);
    listeners.set(event, group);
    return { remove: () => group.delete(callback) };
  },
  emit(state) {
    this.currentState = state;
    for (const callback of listeners.get('change') || []) callback(state);
  },
};
export const getItemAsync = async () => token;
export const setItemAsync = async (_key, value) => { token = value; };
export const deleteItemAsync = async () => { token = null; };
