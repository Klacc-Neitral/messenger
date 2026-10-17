import { Pressable, Text, View } from 'react-native';
import { isMessageRead } from '@messenger/shared';
import { formatTime } from '../format.js';
import { styles } from '../theme.js';

/** @param {{message: import('@messenger/shared/contracts').Message, channel: import('@messenger/shared/contracts').Channel, userId: string, pending?: boolean, onRetry?: Function}} props */
export default function MessageBubble({ message, channel, userId, pending = false, onRetry }) {
  const own = pending || message.sender_id === userId;
  const read = !pending && own && isMessageRead(message, channel);
  const author = channel.members.find((member) => member.id === message.sender_id);
  return <View style={[styles.messageRow, own && styles.ownRow]}>
    <View style={[styles.bubble, own && styles.ownBubble]}>
      {!own && channel.kind === 'group' && <Text style={styles.sender}>{author?.username}</Text>}
      <Text selectable style={styles.messageText}>{message.text}</Text>
      <View style={styles.messageMeta}><Text style={styles.time}>{formatTime(message.created_at)}</Text>
        {own && <Text style={styles.read} accessibilityLabel={pending ? 'Отправляется' : read ? 'Прочитано' : 'Отправлено'}>{pending ? '◷' : read ? '✓✓' : '✓'}</Text>}
      </View>
      {pending && message.error && <Pressable accessibilityRole="button" accessibilityLabel="Повторить отправку" disabled={message.sending} onPress={() => onRetry(message)}><Text style={styles.error}>{message.error}{'\n'}Нажмите, чтобы повторить</Text></Pressable>}
    </View>
  </View>;
}
