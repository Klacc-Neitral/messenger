import { createId } from './messages.js';

/** Пауза с разбросом и верхней границей 30 секунд. */
export function reconnectDelay(attempt, random = Math.random) {
  return Math.min(30_000, 1000 * 2 ** Math.min(attempt, 5) * (0.8 + random() * 0.4));
}

/**
 * @param {{api: ReturnType<import('./api.js').createApiClient>, onEvent: (event: import('./contracts.js').WsServerEvent) => void, onStatus: (status: import('./contracts.js').ConnectionStatus) => void, WebSocketImpl?: typeof WebSocket, newId?: () => string, random?: () => number}} options
 */
export function createRealtimeClient({ api, onEvent, onStatus, WebSocketImpl = globalThis.WebSocket, newId = createId, random = Math.random }) {
  let running = false;
  let socket = null;
  let generation = 0;
  let attempt = 0;
  let ready = false;
  let needsRefresh = false;
  let expiresAt = 0;
  let retryTimer;
  let heartbeatTimer;
  let pongTimer;
  let stableTimer;
  let authTimer;
  let nonce = null;

  function clearConnectionTimers() {
    clearInterval(heartbeatTimer);
    clearTimeout(pongTimer);
    clearTimeout(stableTimer);
    clearTimeout(authTimer);
    nonce = null;
    ready = false;
  }

  function schedule() {
    if (!running) return;
    onStatus('reconnecting');
    clearTimeout(retryTimer);
    retryTimer = setTimeout(connect, reconnectDelay(attempt++, random));
  }

  async function connect() {
    const current = ++generation;
    onStatus(attempt ? 'reconnecting' : 'connecting');
    try {
      if (needsRefresh || (expiresAt && Date.now() >= expiresAt)) {
        await api.refreshAccess();
        needsRefresh = false;
      }
      const token = await api.getAccessToken();
      if (!running || current !== generation) return;
      const endpoint = new URL(`${api.baseUrl}/ws`);
      endpoint.protocol = endpoint.protocol === 'https:' ? 'wss:' : 'ws:';
      const connection = new WebSocketImpl(endpoint.toString());
      socket = connection;
      const active = () => running && generation === current && socket === connection;
      authTimer = setTimeout(() => { if (active()) connection.close(4000, 'Таймаут подключения'); }, 10_000);
      connection.onopen = () => {
        if (active()) connection.send(JSON.stringify({ event: 'auth', payload: { access_token: token } }));
      };
      connection.onmessage = (incoming) => {
        if (!active()) return;
        let event;
        try {
          event = JSON.parse(incoming.data);
          if (!event || typeof event.event !== 'string' || !event.payload) throw new Error();
        } catch {
          connection.close(4000, 'Некорректное событие');
          return;
        }
        if (event.event === 'ready') {
          clearTimeout(authTimer);
          ready = true;
          expiresAt = Date.parse(event.payload.access_expires_at);
          onStatus('connected');
          stableTimer = setTimeout(() => { attempt = 0; }, 30_000);
          heartbeatTimer = setInterval(() => {
            if (!active() || !ready) return;
            nonce = newId();
            connection.send(JSON.stringify({ event: 'ping', payload: { nonce } }));
            pongTimer = setTimeout(() => { if (active()) connection.close(4000, 'Нет ответа сервера'); }, 10_000);
          }, event.payload.heartbeat_interval_seconds * 1000);
        } else if (event.event === 'pong' && event.payload.nonce === nonce) {
          clearTimeout(pongTimer);
        }
        onEvent(event);
      };
      connection.onerror = () => { if (active()) connection.close(); };
      connection.onclose = (event) => {
        if (!active()) return;
        clearConnectionTimers();
        socket = null;
        if (event.code === 4401) needsRefresh = true;
        schedule();
      };
    } catch (error) {
      if (!running || current !== generation) return;
      if (error.status === 401) {
        running = false;
        onStatus('disconnected');
      } else schedule();
    }
  }

  function detach() {
    clearTimeout(retryTimer);
    clearConnectionTimers();
    generation += 1;
    if (socket) {
      socket.onclose = null;
      socket.onmessage = null;
      socket.onopen = null;
      socket.onerror = null;
      socket.close();
      socket = null;
    }
  }

  return {
    start() {
      if (running) return;
      running = true;
      void connect();
    },
    stop() {
      running = false;
      detach();
      onStatus('disconnected');
    },
    reconnect() {
      if (!running) return;
      detach();
      void connect();
    },
    sendTyping(channelId, isTyping) {
      if (ready && socket?.readyState === 1) socket.send(JSON.stringify({
        event: 'typing.set', payload: { channel_id: channelId, is_typing: isTyping },
      }));
    },
  };
}
