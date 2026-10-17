import { create } from 'zustand';

const emptySession = {
  user: null, selectedChannelId: null, connection: 'disconnected',
  syncing: false, syncError: null, presence: {}, typing: {}, pending: {},
};

export const useStore = create((set) => ({
  ...emptySession,
  authState: 'loading',
  authError: null,
  setUser: (user) => set({ ...emptySession, user, authState: 'authenticated', authError: null }),
  clearAuth: () => set({ ...emptySession, authState: 'anonymous', authError: null }),
  selectChannel: (selectedChannelId) => set({ selectedChannelId }),
  setPresence: (userId, online) => set((state) => ({ presence: { ...state.presence, [userId]: online } })),
  setTyping: (payload) => set((state) => {
    const channel = { ...state.typing[payload.channel_id] };
    if (payload.is_typing) channel[payload.user_id] = Date.parse(payload.expires_at);
    else delete channel[payload.user_id];
    return { typing: { ...state.typing, [payload.channel_id]: channel } };
  }),
  sweepTyping: () => set((state) => {
    const now = Date.now();
    const typing = Object.fromEntries(Object.entries(state.typing).map(([id, users]) => [
      id, Object.fromEntries(Object.entries(users).filter(([, deadline]) => deadline > now)),
    ]));
    return { typing };
  }),
  addPending: (channelId, message) => set((state) => ({ pending: {
    ...state.pending, [channelId]: {
      ...state.pending[channelId], [message.client_message_id]: message,
    },
  } })),
  failPending: (channelId, clientId, error) => set((state) => {
    const message = state.pending[channelId]?.[clientId];
    if (!message) return state;
    return { pending: { ...state.pending, [channelId]: {
      ...state.pending[channelId], [clientId]: { ...message, sending: false, error },
    } } };
  }),
  removePending: (channelId, clientId) => set((state) => {
    const messages = { ...state.pending[channelId] };
    delete messages[clientId];
    return { pending: { ...state.pending, [channelId]: messages } };
  }),
}));
