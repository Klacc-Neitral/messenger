import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { formatFileSize, isMessageRead, profileName } from '@messenger/shared';
import { saveAttachment } from '../attachmentFiles.js';
import { formatTime } from '../format.js';
import { styles } from '../theme.js';

/** @param {{message: import('@messenger/shared/contracts').Message, channel: import('@messenger/shared/contracts').Channel, userId: string, pending?: boolean, onRetry?: Function, onProfile: (userId: string) => void}} props */
export default function MessageBubble({ message, channel, userId, pending = false, onRetry, onProfile }) {
  const own = pending || message.sender_id === userId;
  const read = !pending && own && isMessageRead(message, channel);
  const author = channel.members.find((member) => member.id === message.sender_id);
  const file = message.attachment;
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState(null);
  async function download() {
    setDownloading(true);
    setError(null);
    try { await saveAttachment(channel.id, message.id, file); }
    catch (failure) { setError(failure.message); }
    finally { setDownloading(false); }
  }
  return <View style={[styles.messageRow, own && styles.ownRow]}>
    <View style={[styles.bubble, own && styles.ownBubble]}>
      {!own && channel.kind === 'group' && author && <Pressable accessibilityRole="button" accessibilityLabel={`Профиль: ${profileName(author)}`} onPress={() => onProfile(author.id)}><Text style={styles.sender}>{profileName(author)}</Text></Pressable>}
      {file ? <View style={styles.attachmentCard}>
        <Text style={styles.messageText}>📎</Text>
        <View style={styles.fileInfo}><Text style={styles.text} numberOfLines={3}>{file.name}</Text><Text style={styles.time}>{formatFileSize(file.size)}</Text>
          {!pending && <Pressable accessibilityRole="button" accessibilityLabel={`Скачать ${file.name}`} disabled={downloading} onPress={download}><Text style={styles.link}>{downloading ? 'Загружаем…' : 'Скачать'}</Text></Pressable>}
          {error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
        </View>
      </View> : <Text selectable style={styles.messageText}>{message.text}</Text>}
      <View style={styles.messageMeta}><Text style={styles.time}>{formatTime(message.created_at)}</Text>
        {own && <Text style={styles.read} accessibilityLabel={pending ? 'Отправляется' : read ? 'Прочитано' : 'Отправлено'}>{pending ? '◷' : read ? '✓✓' : '✓'}</Text>}
      </View>
      {pending && message.error && <Pressable accessibilityRole="button" accessibilityLabel="Повторить отправку" disabled={message.sending} onPress={() => onRetry(message)}><Text style={styles.error}>{message.error}{'\n'}Нажмите, чтобы повторить</Text></Pressable>}
    </View>
  </View>;
}
