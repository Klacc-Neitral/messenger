import { create } from 'zustand';

const emptySession = {
  user: null, connection: 'disconnected', syncing: false, syncError: null,
  presence: {}, typing: {}, pending: {},
};

export const useStore = create((set) => ({
  ...emptySession,
  appState: 'active',
  authState: 'loading',
  authError: null,
  setUser: (user) => set({ ...emptySession, user, authState: 'authenticated', authError: null }),
  clearAuth: () => set({ ...emptySession, authState: 'anonymous', authError: null }),
  setPresence: (id, online) => set((state) => ({ presence: { ...state.presence, [id]: online } })),
  setTyping: (payload) => set((state) => {
    const channel = { ...state.typing[payload.channel_id] };
    if (payload.is_typing) channel[payload.user_id] = Date.parse(payload.expires_at);
    else delete channel[payload.user_id];
    return { typing: { ...state.typing, [payload.channel_id]: channel } };
  }),
  sweepTyping: () => set((state) => ({ typing: Object.fromEntries(
    Object.entries(state.typing).map(([id, users]) => [
      id, Object.fromEntries(Object.entries(users).filter(([, until]) => until > Date.now())),
    ])
  ) })),
  addPending: (id, message) => set((state) => ({ pending: {
    ...state.pending, [id]: { ...state.pending[id], [message.client_message_id]: message },
  } })),
  failPending: (id, clientId, error) => set((state) => {
    const message = state.pending[id]?.[clientId];
    return message ? { pending: { ...state.pending, [id]: {
      ...state.pending[id], [clientId]: { ...message, sending: false, error },
    } } } : state;
  }),
  removePending: (id, clientId) => set((state) => {
    const remaining = { ...state.pending[id] };
    delete remaining[clientId];
    return { pending: { ...state.pending, [id]: remaining } };
  }),
}));
