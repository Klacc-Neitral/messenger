import { useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api.js';
import { useStore } from '../store.js';
import { channelStatus, channelTitle, formatTime } from '../format.js';
import { Avatar, ErrorView, Loading } from '../components/Ui.jsx';
import CreateChannelModal from '../components/CreateChannelModal.jsx';
import ConnectionNotice from '../components/ConnectionNotice.jsx';
import { colors, styles } from '../theme.js';

export default function ChannelsScreen({ navigation }) {
  const user = useStore((state) => state.user);
  const presence = useStore((state) => state.presence);
  const typing = useStore((state) => state.typing);
  const connection = useStore((state) => state.connection);
  const [creating, setCreating] = useState(false);
  const [logoutError, setLogoutError] = useState(null);
  const channels = useQuery({ queryKey: ['channels'], queryFn: ({ signal }) => api.channels(signal) });
  return <SafeAreaView style={styles.screen} edges={['top', 'left', 'right']}>
    <View style={styles.toolbar}><Pressable style={{ flex: 1, minWidth: 0, gap: 3 }} accessibilityRole="button" accessibilityLabel="Мой профиль" onPress={() => navigation.push('Profile', { userId: user.id })}>
      <Text style={styles.title}>Чаты</Text><Text numberOfLines={1} style={styles.link}>@{user.username} · Профиль</Text>
    </Pressable><View style={styles.row}>
      <Pressable style={styles.toolButton} accessibilityRole="button" accessibilityLabel="Создать чат" onPress={() => setCreating(true)}><Text style={styles.link}>＋</Text></Pressable>
      <Pressable style={styles.toolButton} accessibilityRole="button" onPress={() => { void api.logout().catch((error) => setLogoutError(error.message)); }}><Text style={styles.muted}>Выйти</Text></Pressable>
    </View></View>
    <ConnectionNotice />
    {logoutError && <Text style={styles.error}>{logoutError}</Text>}
    {channels.isPending ? <Loading /> : channels.error && !channels.data ? <ErrorView error={channels.error} onRetry={channels.refetch} /> : <FlatList
      data={channels.data?.items || []} keyExtractor={(channel) => channel.id} refreshing={channels.isRefetching}
      onRefresh={() => { void channels.refetch(); }} contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}
      ListHeaderComponent={channels.error ? <Text style={[styles.error, { padding: 16 }]}>{channels.error.message}</Text> : null}
      ListEmptyComponent={<View style={styles.center}><Text style={styles.title}>Начнём разговор?</Text><Text style={styles.muted}>Нажмите ＋ и найдите собеседника по username.</Text></View>}
      renderItem={({ item: channel }) => {
        const title = channelTitle(channel, user.id);
        const peer = channel.members.find((member) => member.id !== user.id);
        const online = connection === 'connected' && channel.kind === 'direct' && (presence[peer?.id] ?? peer?.online);
        const writers = Object.entries(typing[channel.id] || {}).some(([id, until]) => id !== user.id && until > Date.now());
        return <Pressable style={styles.channel} accessibilityRole="button" accessibilityLabel={`Чат ${title}, непрочитанных ${channel.unread_count}`} onPress={() => navigation.navigate('Chat', { channelId: channel.id })}>
          <Avatar title={title} colorKey={channel.kind === 'group' ? title : peer?.username || title} group={channel.kind === 'group'} online={online} />
          <View style={styles.channelBody}><Text numberOfLines={1} style={styles.channelName}>{title}</Text><Text numberOfLines={1} style={[styles.muted, writers && { color: colors.accent }]}>
            {writers ? channelStatus(channel, user.id, presence, typing) : channel.last_message ? `${channel.last_message.sender_id === user.id ? 'Вы: ' : ''}${channel.last_message.attachment ? `📎 ${channel.last_message.attachment.name}` : channel.last_message.text}` : 'Пока нет сообщений'}
          </Text></View>
          <View style={styles.channelSide}>{channel.last_message && <Text style={styles.time}>{formatTime(channel.last_message.created_at)}</Text>}{channel.unread_count > 0 && <View style={styles.badge}><Text style={styles.badgeText}>{channel.unread_count > 99 ? '99+' : channel.unread_count}</Text></View>}</View>
        </Pressable>;
      }}
    />}
    {creating && <CreateChannelModal onClose={() => setCreating(false)} onCreated={(channelId) => { setCreating(false); navigation.navigate('Chat', { channelId }); }} />}
  </SafeAreaView>;
}
