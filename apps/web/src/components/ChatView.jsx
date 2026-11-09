import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { compareIds, createId, mergeMessages, profileName } from '@messenger/shared';
import { api } from '../api.js';
import { queryClient } from '../queryClient.js';
import { historyKey, loadHistory, receiveMessage } from '../realtime.js';
import { useStore } from '../store.js';
import { avatarStyle, channelTitle } from '../format.js';
import Icon from './Icon.jsx';
import MessageComposer from './MessageComposer.jsx';
import MessageList from './MessageList.jsx';

export default function ChatView({ channel, onProfile }) {
  const user = useStore((state) => state.user);
  const connection = useStore((state) => state.connection);
  const syncing = useStore((state) => state.syncing);
  const syncError = useStore((state) => state.syncError);
  const presence = useStore((state) => state.presence);
  const typing = useStore((state) => state.typing);
  const pendingByChannel = useStore((state) => state.pending);
  const [atBottom, setAtBottom] = useState(true);
  const [active, setActive] = useState(() => document.visibilityState === 'visible' && document.hasFocus());
  const [scrollRequest, setScrollRequest] = useState(0);
  const lastRead = useRef(null);
  const id = channel.id;
  const history = useQuery({ queryKey: historyKey(id), queryFn: ({ signal }) => loadHistory(id, signal) });
  const blocked = connection !== 'connected' || syncing || !!syncError || !history.data;
  const sameUser = () => useStore.getState().user?.id === user.id;

  const older = useMutation({
    mutationFn: () => api.messages(id, { before: history.data.next_cursor }),
    onSuccess: (page) => {
      if (sameUser()) queryClient.setQueryData(historyKey(id), (current) => ({ ...page, items: mergeMessages(page.items, current?.items || []) }));
    },
  });
  const send = useMutation({
    mutationFn: (message) => message.file ? api.sendFile(id, {
      client_message_id: message.client_message_id, name: message.attachment.name, body: message.file,
    }) : api.sendMessage(id, { text: message.text, client_message_id: message.client_message_id }),
    onMutate: (message) => useStore.getState().addPending(id, { ...message, sending: true, error: null }),
    onSuccess: (message) => { if (sameUser()) receiveMessage(message); },
    onError: (error, message) => { if (sameUser()) useStore.getState().failPending(id, message.client_message_id, error.message); },
  });
  const read = useMutation({
    mutationFn: (messageId) => api.markRead(id, messageId),
    onSuccess: () => { if (sameUser()) void queryClient.invalidateQueries({ queryKey: ['channels'] }); },
  });

  useEffect(() => {
    const update = () => setActive(document.visibilityState === 'visible' && document.hasFocus());
    window.addEventListener('focus', update);
    window.addEventListener('blur', update);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('blur', update);
      document.removeEventListener('visibilitychange', update);
    };
  }, []);

  const latest = history.data?.items.at(-1)?.id;
  const receipt = channel.read_receipts.find((item) => item.user_id === user.id)?.last_read_message_id;
  useEffect(() => {
    if (blocked || !active || !atBottom || !latest || read.isPending || read.isError || lastRead.current === latest) return;
    if (receipt && compareIds(receipt, latest) >= 0) return;
    lastRead.current = latest;
    read.mutate(latest);
  }, [blocked, active, atBottom, latest, receipt, read.isPending, read.isError]);

  function sendText(text) {
    setScrollRequest((value) => value + 1);
    send.mutate({ text, client_message_id: createId(), created_at: new Date().toISOString() });
  }

  function sendFile(file) {
    setScrollRequest((value) => value + 1);
    send.mutate({
      text: file.name, attachment: { name: file.name, size: file.size }, file,
      client_message_id: createId(), created_at: new Date().toISOString(),
    });
  }

  const title = channelTitle(channel, user.id);
  const peers = channel.members.filter((member) => member.id !== user.id);
  const peer = channel.kind === 'direct' ? peers[0] : null;
  const writers = peers.filter((member) => typing[id]?.[member.id] > Date.now());
  const online = peers.filter((member) => presence[member.id] ?? member.online);
  const status = writers.length ? `${writers.map(profileName).join(', ')} ${writers.length === 1 ? 'печатает' : 'печатают'}…`
    : channel.kind === 'group' ? `${channel.members.length} участников · ${online.length + 1} онлайн`
      : online.length ? 'в сети' : 'не в сети';
  const pending = Object.values(pendingByChannel[id] || {});

  return <section className="chat-panel" aria-label={`Переписка: ${title}`}>
    <header className="chat-header">
      <button className="icon-button mobile-back" aria-label="Назад к чатам" onClick={() => useStore.getState().selectChannel(null)}><Icon name="back" /></button>
      <span className="avatar small" style={avatarStyle(peer?.username || title)}>{channel.kind === 'group' ? <Icon name="group" size={20} /> : [...title][0]?.toUpperCase()}</span>
      <div className="chat-heading"><h2>{peer ? <button type="button" className="chat-profile-link" aria-label={`Профиль: ${title}`} onClick={() => onProfile(peer.id)}>{title}</button> : title}</h2><span className={writers.length || online.length ? 'status-online' : ''}>{connection === 'connected' ? status : 'Соединение прервано…'}</span></div>
      <span className="chat-kind">{channel.kind === 'group' ? 'Группа' : 'Личный чат'}</span>
    </header>
    {read.error && <div className="notice-bar" role="alert">Не удалось обновить прочтение.<button onClick={() => { lastRead.current = null; read.reset(); }}>Повторить</button></div>}
    {history.isPending ? <div className="chat-loading"><span className="spinner" />Загружаем сообщения…</div> : history.error ? <div className="chat-loading" role="alert"><p>{history.error.message}</p><button className="text-button" onClick={() => history.refetch()}>Повторить</button></div> : <MessageList
      messages={history.data.items} pending={pending} channel={channel} userId={user.id}
      hasMore={history.data.has_more} loadingOlder={older.isPending} olderError={older.error}
      onOlder={() => older.mutateAsync()} onRetry={(message) => { if (!blocked) send.mutate(message); }}
      onProfile={onProfile}
      onBottom={setAtBottom} scrollRequest={scrollRequest}
    />}
    <MessageComposer channelId={id} disabled={blocked} onSend={sendText} onSendFile={sendFile} />
  </section>;
}
