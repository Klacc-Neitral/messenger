import { Pressable, Text, View } from 'react-native';
import { retrySync } from '../realtime.js';
import { useStore } from '../store.js';
import { styles } from '../theme.js';

export default function ConnectionNotice() {
  const connection = useStore((state) => state.connection);
  const syncing = useStore((state) => state.syncing);
  const error = useStore((state) => state.syncError);
  if (connection === 'connected' && !syncing && !error) return null;
  return <View style={styles.notice}>
    <Text style={styles.muted}>{connection !== 'connected' ? 'Подключаемся к серверу…' : syncing ? 'Восстанавливаем сообщения…' : error}</Text>
    {connection === 'connected' && error && <Pressable onPress={retrySync} accessibilityRole="button"><Text style={styles.link}>Повторить</Text></Pressable>}
  </View>;
}
