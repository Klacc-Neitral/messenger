import { AppState } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { compareIds, createRealtimeClient, mergeMessages } from '@messenger/shared';
import { api } from './api.js';
import { queryClient } from './queryClient.js';
import { useStore } from './store.js';
import { NativeWebSocket } from './nativeSocket.js';

let client = null;
let syncVersion = 0;
let buffering = false;
let events = [];
let refreshTimer;
const anchors = new Map();
const initialMessages = new Map();
export const historyKey = (id) => ['messages', id];

function refreshChannels() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => {
    if (useStore.getState().user) void queryClient.invalidateQueries({ queryKey: ['channels'] });
  }, 70);
}

function mergeIntoHistory(id, messages) {
  queryClient.setQueryData(historyKey(id), (current) => current && {
    ...current, items: mergeMessages(current.items, messages),
  });
}

export function receiveMessage(message) {
  const key = historyKey(message.channel_id);
  const state = queryClient.getQueryState(key);
  if (!state?.data && state?.fetchStatus === 'fetching') {
    initialMessages.set(message.channel_id, mergeMessages(initialMessages.get(message.channel_id) || [], [message]));
  }
  mergeIntoHistory(message.channel_id, [message]);
  useStore.getState().removePending(message.channel_id, message.client_message_id);
  refreshChannels();
}

/** Очередь закрывает промежуток между REST-снимком и сохранением результата запроса. */
export async function loadHistory(id, signal) {
  const version = syncVersion;
  const page = await api.messages(id, { signal });
  anchors.set(id, page.items.at(-1)?.id || null);
  const queued = initialMessages.get(id) || [];
  initialMessages.delete(id);
  // Если WS восстановился во время первого REST-запроса, проверяем пропуски после записи страницы в кеш.
  if (version !== syncVersion && useStore.getState().connection === 'connected') setTimeout(retrySync, 0);
  return { ...page, items: mergeMessages(page.items, queued) };
}

function applyEvent({ event, payload }) {
  if (event === 'message.created') receiveMessage(payload.message);
  else if (event === 'channel.updated') refreshChannels();
  else if (event === 'profile.updated') {
    void queryClient.invalidateQueries({ queryKey: ['profile', payload.user_id] });
    refreshChannels();
  }
  else if (event === 'presence.updated') useStore.getState().setPresence(payload.user_id, payload.online);
  else if (event === 'typing.updated') useStore.getState().setTyping(payload);
  else if (event === 'read.updated') {
    queryClient.setQueryData(['channels'], (current) => current && ({ items: current.items.map((channel) => {
      if (channel.id !== payload.channel_id) return channel;
      const old = channel.read_receipts.find((receipt) => receipt.user_id === payload.user_id);
      if (old?.last_read_message_id && (!payload.last_read_message_id || compareIds(old.last_read_message_id, payload.last_read_message_id) > 0)) return channel;
      return { ...channel, read_receipts: [
        ...channel.read_receipts.filter((receipt) => receipt.user_id !== payload.user_id), payload,
      ] };
    }) }));
  }
}

async function synchronize(version) {
  buffering = true;
  useStore.setState({ syncing: true, syncError: null, typing: {} });
  const active = () => version === syncVersion && useStore.getState().user != null;
  try {
    await queryClient.cancelQueries({ queryKey: ['channels'] });
    const channels = await queryClient.fetchQuery({
      queryKey: ['channels'], queryFn: ({ signal }) => api.channels(signal), staleTime: 0,
    });
    if (!active()) return;
    useStore.setState({ presence: Object.fromEntries(channels.items.flatMap(
      (channel) => channel.members.map((member) => [member.id, member.online])
    )) });
    const loaded = queryClient.getQueryCache().findAll({ queryKey: ['messages'] });
    for (const query of loaded) {
      if (!query.state.data) continue;
      const id = query.queryKey[1];
      let anchor = anchors.get(id) || null;
      if (anchor) {
        let page;
        do {
          page = await api.messages(id, { after: anchor });
          if (!active()) return;
          mergeIntoHistory(id, page.items);
          anchor = page.items.at(-1)?.id || anchor;
        } while (page.has_more);
      } else {
        let before;
        let newest = null;
        let page;
        do {
          page = await api.messages(id, { before });
          if (!active()) return;
          newest ||= page.items.at(-1)?.id || null;
          mergeIntoHistory(id, page.items);
          before = page.next_cursor;
        } while (page.has_more);
        anchor = newest;
        queryClient.setQueryData(historyKey(id), (current) => current && ({ ...current, has_more: false, next_cursor: null }));
      }
      anchors.set(id, anchor);
    }
    if (!active()) return;
    buffering = false;
    const queued = events;
    events = [];
    queued.forEach(applyEvent);
    void queryClient.invalidateQueries({ queryKey: ['profile'] });
    useStore.setState({ syncing: false, syncError: null });
    refreshChannels();
  } catch (error) {
    if (active()) useStore.setState({ syncing: false, syncError: error.message });
  }
}

export function retrySync() {
  if (useStore.getState().connection === 'connected') void synchronize(++syncVersion);
}

export function sendTyping(id, value) {
  client?.sendTyping(id, value);
}

export function startRealtime() {
  const current = createRealtimeClient({
    api, newId: randomUUID, WebSocketImpl: NativeWebSocket,
    onStatus: (connection) => {
      if (connection !== 'connected') {
        syncVersion += 1;
        buffering = true;
        events = [];
      }
      useStore.setState({ connection });
    },
    onEvent: (event) => {
      if (event.event === 'ready') void synchronize(++syncVersion);
      else if (!['pong', 'error'].includes(event.event)) {
        if (buffering) events.push(event);
        else applyEvent(event);
      }
    },
  });
  client = current;
  const update = (appState) => {
    useStore.setState({ appState });
    if (appState === 'active') current.start();
    else current.stop();
  };
  const subscription = AppState.addEventListener('change', update);
  const blur = AppState.addEventListener('blur', () => update('inactive'));
  const focus = AppState.addEventListener('focus', () => update(AppState.currentState || 'active'));
  const sweep = setInterval(() => useStore.getState().sweepTyping(), 1000);
  update(AppState.currentState || 'active');
  return () => {
    current.stop();
    if (client === current) client = null;
    clearInterval(sweep);
    clearTimeout(refreshTimer);
    subscription.remove();
    blur.remove();
    focus.remove();
    anchors.clear();
    initialMessages.clear();
    events = [];
  };
}
