import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, View } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { compareIds, mergeMessages } from '@messenger/shared';
import { api } from '../api.js';
import { sendAttachment } from '../attachmentFiles.js';
import { queryClient } from '../queryClient.js';
import { historyKey, loadHistory, receiveMessage } from '../realtime.js';
import { useStore } from '../store.js';
import { channelStatus, channelTitle, dayKey, formatDay } from '../format.js';
import { ErrorView, Loading } from '../components/Ui.jsx';
import ConnectionNotice from '../components/ConnectionNotice.jsx';
import MessageBubble from '../components/MessageBubble.jsx';
import MessageComposer from '../components/MessageComposer.jsx';
import { styles } from '../theme.js';

export default function ChatScreen({ route, navigation }) {
  const id = route.params.channelId;
  const user = useStore((state) => state.user);
  const connection = useStore((state) => state.connection);
  const syncing = useStore((state) => state.syncing);
  const syncError = useStore((state) => state.syncError);
  const appState = useStore((state) => state.appState);
  const presence = useStore((state) => state.presence);
  const typing = useStore((state) => state.typing);
  const pendingByChannel = useStore((state) => state.pending);
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const [atBottom, setAtBottom] = useState(true);
  const list = useRef(null);
  const pinned = useRef(true);
  const lastRead = useRef(null);
  const sameUser = () => useStore.getState().user?.id === user.id;
  const channels = useQuery({ queryKey: ['channels'], queryFn: ({ signal }) => api.channels(signal) });
  const channel = channels.data?.items.find((item) => item.id === id);
  const history = useQuery({ queryKey: historyKey(id), queryFn: ({ signal }) => loadHistory(id, signal) });
  const blocked = connection !== 'connected' || syncing || !!syncError || !history.data || appState !== 'active';
  const older = useMutation({
    mutationFn: () => api.messages(id, { before: history.data.next_cursor }),
    onSuccess: (page) => { if (sameUser()) queryClient.setQueryData(historyKey(id), (current) => ({ ...page, items: mergeMessages(page.items, current?.items || []) })); },
  });
  const send = useMutation({
    mutationFn: (message) => message.file ? sendAttachment(id, message.client_message_id, message.file)
      : api.sendMessage(id, { text: message.text, client_message_id: message.client_message_id }),
    onMutate: (message) => useStore.getState().addPending(id, { ...message, sending: true, error: null }),
    onSuccess: (message) => { if (sameUser()) receiveMessage(message); },
    onError: (error, message) => { if (sameUser()) useStore.getState().failPending(id, message.client_message_id, error.message); },
  });
  const read = useMutation({
    mutationFn: (messageId) => api.markRead(id, messageId),
    onSuccess: () => { if (sameUser()) void queryClient.invalidateQueries({ queryKey: ['channels'] }); },
  });
  const latest = history.data?.items.at(-1)?.id;
  const receipt = channel?.read_receipts.find((item) => item.user_id === user.id)?.last_read_message_id;
  useEffect(() => {
    if (blocked || !focused || !atBottom || !channel || !latest || read.isPending || read.isError || lastRead.current === latest) return;
    if (receipt && compareIds(receipt, latest) >= 0) return;
    lastRead.current = latest;
    read.mutate(latest);
  }, [blocked, focused, atBottom, latest, receipt, channel?.id, read.isPending, read.isError]);
  const title = channel ? channelTitle(channel, user.id) : 'Переписка';
  const status = channel && connection === 'connected' ? channelStatus(channel, user.id, presence, typing) : 'Подключаемся…';
  const peerId = channel?.kind === 'direct' ? channel.members.find((member) => member.id !== user.id)?.id : null;
  useLayoutEffect(() => {
    navigation.setOptions({ headerTitle: () => {
      const heading = <><Text numberOfLines={1} style={styles.channelName}>{title}</Text><Text numberOfLines={1} style={styles.time}>{status}</Text></>;
      return peerId ? <Pressable accessibilityRole="button" accessibilityLabel={`Профиль: ${title}`} onPress={() => navigation.push('Profile', { userId: peerId })}>{heading}</Pressable> : <View>{heading}</View>;
    } });
  }, [navigation, title, status, peerId]);

  const rows = useMemo(() => {
    const messages = history.data?.items || [];
    const confirmed = new Set(messages.map((message) => message.client_message_id));
    const pending = Object.values(pendingByChannel[id] || {}).filter((message) => !confirmed.has(message.client_message_id));
    return [...pending.map((message) => ({ ...message, pending: true })).reverse(), ...[...messages].reverse()];
  }, [history.data, pendingByChannel, id]);
  useEffect(() => {
    if (pinned.current) list.current?.scrollToOffset({ offset: 0, animated: false });
  }, [latest, rows.length]);
  function scrollBottom() {
    pinned.current = true;
    setAtBottom(true);
    list.current?.scrollToOffset({ offset: 0, animated: true });
  }
  function sendText(text) {
    scrollBottom();
    send.mutate({ text, client_message_id: randomUUID(), created_at: new Date().toISOString() });
  }
  function sendFile(file) {
    scrollBottom();
    send.mutate({
      text: file.name, attachment: { name: file.name, size: file.size }, file,
      client_message_id: randomUUID(), created_at: new Date().toISOString(),
    });
  }
  if (!channel) return channels.error ? <ErrorView error={channels.error} onRetry={channels.refetch} /> : channels.isPending ? <Loading /> : <ErrorView error="Канал недоступен" onRetry={() => navigation.goBack()} />;
  return <SafeAreaView style={styles.screen} edges={['bottom', 'left', 'right']}><KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 44 : 0}>
    <ConnectionNotice />
    {read.error && <Pressable style={styles.notice} accessibilityRole="button" onPress={() => { lastRead.current = null; read.reset(); }}><Text style={styles.error}>Не удалось обновить прочтение. Повторить</Text></Pressable>}
    {history.isPending ? <Loading /> : history.error ? <ErrorView error={history.error} onRetry={history.refetch} /> : <View style={{ flex: 1 }}><FlatList
      ref={list} data={rows} inverted keyExtractor={(message) => message.id || message.client_message_id}
      keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingVertical: 10 }}
      maintainVisibleContentPosition={{ minIndexForVisible: 0 }}
      scrollEventThrottle={100} onScroll={({ nativeEvent }) => { const bottom = nativeEvent.contentOffset.y < 70; pinned.current = bottom; setAtBottom(bottom); }}
      ListEmptyComponent={<View style={styles.center}><Text style={styles.muted}>Напишите первое сообщение</Text></View>}
      ListFooterComponent={<View style={styles.historyFooter}>{history.data.has_more && <Pressable accessibilityRole="button" disabled={older.isPending} onPress={() => older.mutate()}><Text style={styles.link}>{older.isPending ? 'Загружаем…' : 'Более ранние сообщения'}</Text></Pressable>}{older.error && <Text style={styles.error}>{older.error.message}</Text>}</View>}
      renderItem={({ item: message, index }) => {
        const previous = rows[index + 1];
        const newDay = !previous || dayKey(previous.created_at) !== dayKey(message.created_at);
        return <View>{newDay && <View style={styles.day}><Text style={styles.dayText}>{formatDay(message.created_at)}</Text></View>}<MessageBubble message={message} pending={message.pending} channel={channel} userId={user.id} onProfile={(memberId) => navigation.push('Profile', { userId: memberId })} onRetry={(pending) => { if (!blocked && !pending.sending) send.mutate(pending); }} /></View>;
      }}
    />{!atBottom && <Pressable style={styles.jump} accessibilityRole="button" accessibilityLabel="К последнему сообщению" onPress={scrollBottom}><Text style={styles.link}>↓</Text></Pressable>}</View>}
    <MessageComposer channelId={id} disabled={blocked || !focused} onSend={sendText} onSendFile={sendFile} />
  </KeyboardAvoidingView></SafeAreaView>;
}
