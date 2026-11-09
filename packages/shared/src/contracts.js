/**
 * Контракты REST и WebSocket. BIGINT передаётся строкой, время — в UTC.
 * @typedef {string} UUID
 * @typedef {string} MessageId
 * @typedef {string} DateTime
 * @typedef {{id: UUID, username: string, display_name?: string|null}} UserPublic
 * @typedef {UserPublic & {bio: string}} UserProfile
 * @typedef {{display_name: string|null, bio: string}} UpdateProfile
 * @typedef {UserPublic & {online: boolean}} ChannelMember
 * @typedef {{username: string, password: string}} Credentials
 * @typedef {{access_token: string, token_type: 'bearer', expires_in: number}} RefreshResponse
 * @typedef {RefreshResponse & {user: UserProfile, refresh_token: string, refresh_expires_in: number}} AuthResponse
 * @typedef {{refresh_token: string}} RefreshRequest
 * @typedef {{kind: 'direct'|'group', member_ids: UUID[], title?: string}} CreateChannel
 * @typedef {{client_message_id: UUID, text: string}} SendMessage
 * @typedef {{client_message_id: UUID, name: string, body: BodyInit}} SendFile
 * @typedef {{name: string, size: number}} Attachment
 * @typedef {{message_id: MessageId}} ReadRequest
 * @typedef {{id: MessageId, channel_id: UUID, sender_id: UUID, client_message_id: UUID, text: string, created_at: DateTime, attachment?: Attachment|null}} Message
 * @typedef {{channel_id: UUID, user_id: UUID, last_read_message_id: MessageId|null, read_at: DateTime|null}} ReadReceipt
 * @typedef {{id: UUID, kind: 'direct'|'group', title: string|null, created_by: UUID, created_at: DateTime, members: ChannelMember[], last_message: Message|null, unread_count: number, read_receipts: ReadReceipt[]}} Channel
 * @typedef {{items: Channel[]}} ChannelList
 * @typedef {{items: Message[], next_cursor: MessageId|null, has_more: boolean}} MessagePage
 * @typedef {{error: {code: string, message: string, fields: Object<string, string[]>}}} ApiErrorBody
 * @typedef {{access_token: string}} WsAuth
 * @typedef {{nonce: UUID}} WsHeartbeat
 * @typedef {{channel_id: UUID, is_typing: boolean}} WsTypingSet
 * @typedef {{user_id: UUID, access_expires_at: DateTime, heartbeat_interval_seconds: number}} WsReady
 * @typedef {{message: Message}} WsMessageCreated
 * @typedef {{channel_id: UUID}} WsChannelUpdated
 * @typedef {{channel_id: UUID, user_id: UUID, is_typing: boolean, expires_at: DateTime|null}} WsTypingUpdated
 * @typedef {{user_id: UUID, online: boolean}} WsPresenceUpdated
 * @typedef {{user_id: UUID}} WsProfileUpdated
 * @typedef {{code: 'AUTH_REQUIRED'|'AUTH_INVALID'|'INVALID_EVENT'|'INVALID_PAYLOAD'|'FORBIDDEN'|'INTERNAL_ERROR', message: string, source_event: string|null}} WsError
 * @typedef {{event: 'auth', payload: WsAuth}|{event: 'ping', payload: WsHeartbeat}|{event: 'typing.set', payload: WsTypingSet}} WsClientEvent
 * @typedef {{event: 'ready', payload: WsReady}|{event: 'pong', payload: WsHeartbeat}|{event: 'message.created', payload: WsMessageCreated}|{event: 'channel.updated', payload: WsChannelUpdated}|{event: 'read.updated', payload: ReadReceipt}|{event: 'typing.updated', payload: WsTypingUpdated}|{event: 'presence.updated', payload: WsPresenceUpdated}|{event: 'profile.updated', payload: WsProfileUpdated}|{event: 'error', payload: WsError}} WsServerEvent
 * @typedef {'disconnected'|'connecting'|'connected'|'reconnecting'} ConnectionStatus
 * @typedef {{getRefreshToken: () => (string|null|Promise<string|null>), setRefreshToken: (token: string) => (void|Promise<void>), clear: () => (void|Promise<void>)}} TokenStorage
 */

export {};
