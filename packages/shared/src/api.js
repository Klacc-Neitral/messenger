/** Ошибка API без включения паролей и токенов в текст. */
export class ApiError extends Error {
  constructor(status, code, message, fields = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

/**
 * @param {{baseUrl: string, storage: import('./contracts.js').TokenStorage, onUser?: (user: import('./contracts.js').UserPublic) => void, onUnauthorized?: () => void, fetchImpl?: typeof fetch}} options
 */
export function createApiClient({ baseUrl, storage, onUser = () => {}, onUnauthorized = () => {}, fetchImpl = globalThis.fetch.bind(globalThis) }) {
  const url = baseUrl.replace(/\/$/, '');
  let accessToken = null;
  let refreshToken = null;
  let refreshJob = null;
  let restoreJob = null;
  let epoch = 0;

  function checkEpoch(expected) {
    if (expected !== epoch) throw new ApiError(0, 'SESSION_CHANGED', 'Сессия изменилась');
  }

  async function clearSession(expected = epoch) {
    if (expected !== epoch) return;
    epoch += 1;
    accessToken = null;
    refreshToken = null;
    onUnauthorized();
    await storage.clear();
  }

  async function raw(path, { method = 'GET', body, signal, token, file, binary = false, transport = fetchImpl } = {}) {
    let response;
    try {
      response = await transport(url + path, {
        method, signal,
        headers: {
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          ...(file ? { 'Content-Type': 'application/octet-stream', 'X-File-Name': encodeURIComponent(file.name) } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        ...(file ? { body: file.body } : body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new ApiError(0, 'NETWORK_ERROR', 'Нет соединения с сервером. Попробуйте ещё раз.');
    }
    let data;
    try {
      if (binary && response.ok) {
        const mediaType = response.headers.get('content-type')?.split(';', 1)[0].trim().toLowerCase();
        if (mediaType !== 'application/octet-stream') throw new Error();
        return new Uint8Array(await response.arrayBuffer());
      }
      data = await response.json();
    }
    catch (error) {
      if (error.name === 'AbortError') throw error;
      throw new ApiError(response.status || 502, 'INVALID_RESPONSE', 'Сервер вернул некорректный ответ');
    }
    if (!response.ok) {
      throw new ApiError(response.status, data?.error?.code || 'HTTP_ERROR',
        data?.error?.message || 'Сервер не смог выполнить запрос', data?.error?.fields || {});
    }
    return data;
  }

  /** @returns {Promise<string>} */
  function refreshAccess() {
    if (refreshJob) return refreshJob;
    const expected = epoch;
    const job = (async () => {
      try {
        const token = refreshToken || await storage.getRefreshToken();
        checkEpoch(expected);
        if (!token) throw new ApiError(401, 'NO_SESSION', 'Войдите в аккаунт');
        refreshToken = token;
        const result = await raw('/auth/refresh', { method: 'POST', body: { refresh_token: token } });
        checkEpoch(expected);
        accessToken = result.access_token;
        return accessToken;
      } catch (error) {
        if (error.status === 401) await clearSession(expected);
        throw error;
      }
    })();
    refreshJob = job;
    job.finally(() => { if (refreshJob === job) refreshJob = null; }).catch(() => {});
    return job;
  }

  /** @returns {Promise<string>} */
  async function getAccessToken() {
    return accessToken || refreshAccess();
  }

  async function request(path, options = {}) {
    const expected = epoch;
    const token = await getAccessToken();
    checkEpoch(expected);
    try {
      const data = await raw(path, { ...options, token });
      checkEpoch(expected);
      return data;
    } catch (error) {
      checkEpoch(expected);
      if (error.status !== 401) throw error;
      const updated = accessToken && accessToken !== token ? accessToken : await refreshAccess();
      checkEpoch(expected);
      try {
        const data = await raw(path, { ...options, token: updated });
        checkEpoch(expected);
        return data;
      } catch (retryError) {
        if (retryError.status === 401) await clearSession(expected);
        throw retryError;
      }
    }
  }

  async function authenticate(path, credentials) {
    const expected = ++epoch;
    const result = await raw(path, { method: 'POST', body: credentials });
    checkEpoch(expected);
    accessToken = result.access_token;
    refreshToken = result.refresh_token;
    await storage.setRefreshToken(refreshToken);
    checkEpoch(expected);
    onUser(result.user);
    return result;
  }

  /** @returns {Promise<import('./contracts.js').UserProfile|null>} */
  function restore() {
    if (restoreJob) return restoreJob;
    const expected = epoch;
    const job = (async () => {
      const saved = await storage.getRefreshToken();
      checkEpoch(expected);
      if (!saved) return null;
      refreshToken = saved;
      await refreshAccess();
      const user = await request('/users/me');
      checkEpoch(expected);
      onUser(user);
      return user;
    })();
    restoreJob = job;
    job.finally(() => { if (restoreJob === job) restoreJob = null; }).catch(() => {});
    return job;
  }

  return {
    baseUrl: url, getAccessToken, refreshAccess, restore,
    logout: () => clearSession(),
    /** @param {import('./contracts.js').Credentials} body @returns {Promise<import('./contracts.js').AuthResponse>} */
    login: (body) => authenticate('/auth/login', body),
    /** @param {import('./contracts.js').Credentials} body @returns {Promise<import('./contracts.js').AuthResponse>} */
    register: (body) => authenticate('/auth/register', body),
    /** @returns {Promise<import('./contracts.js').UserProfile>} */
    me: () => request('/users/me'),
    /** @param {string} id @param {AbortSignal} [signal] @returns {Promise<import('./contracts.js').UserProfile>} */
    profile: (id, signal) => request(`/users/${encodeURIComponent(id)}`, { signal }),
    /** @param {import('./contracts.js').UpdateProfile} body @returns {Promise<import('./contracts.js').UserProfile>} */
    updateProfile: (body) => request('/users/me', { method: 'PUT', body }),
    /** @returns {Promise<import('./contracts.js').UserPublic>} */
    userByUsername: (username) => request(`/users/by-username/${encodeURIComponent(username)}`),
    /** @returns {Promise<import('./contracts.js').ChannelList>} */
    channels: (signal) => request('/channels', { signal }),
    /** @returns {Promise<import('./contracts.js').Channel>} */
    channel: (id, signal) => request(`/channels/${id}`, { signal }),
    /** @param {import('./contracts.js').CreateChannel} body @returns {Promise<import('./contracts.js').Channel>} */
    createChannel: (body) => request('/channels', { method: 'POST', body }),
    /** @returns {Promise<import('./contracts.js').MessagePage>} */
    messages: (id, { before, after, signal } = {}) => {
      const params = new URLSearchParams();
      if (before) params.set('before', before);
      if (after) params.set('after', after);
      return request(`/channels/${id}/messages${params.size ? `?${params}` : ''}`, { signal });
    },
    /** @param {string} id @param {import('./contracts.js').SendMessage} body @returns {Promise<import('./contracts.js').Message>} */
    sendMessage: (id, body) => request(`/channels/${id}/messages`, { method: 'POST', body }),
    /**
     * @param {string} id
     * @param {import('./contracts.js').SendFile} file
     * @param {typeof fetch} [transport]
     * @returns {Promise<import('./contracts.js').Message>}
     */
    sendFile: (id, file, transport) => request(`/channels/${id}/messages/file?client_message_id=${encodeURIComponent(file.client_message_id)}`, {
      method: 'POST', file, transport,
    }),
    /** @param {string} id @param {string} messageId @param {typeof fetch} [transport] @returns {Promise<Uint8Array>} */
    downloadFile: (id, messageId, transport) => request(`/channels/${id}/messages/${messageId}/file`, { binary: true, transport }),
    /** @returns {Promise<import('./contracts.js').ReadReceipt>} */
    markRead: (id, messageId) => request(`/channels/${id}/read`, { method: 'PUT', body: { message_id: messageId } }),
  };
}
