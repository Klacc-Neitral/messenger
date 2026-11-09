import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { colors, styles } from '../theme.js';
import { avatarColor } from '../format.js';

export function Button({ title, onPress, disabled, secondary = false, accessibilityLabel }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={accessibilityLabel || title}
    accessibilityState={{ disabled: !!disabled }} onPress={onPress} disabled={disabled}
    style={[styles.button, secondary && styles.secondary, disabled && styles.disabled]}>
    <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{title}</Text>
  </Pressable>;
}

export function Loading({ text = 'Загружаем…' }) {
  return <View style={styles.center}><ActivityIndicator color={colors.accent} /><Text style={styles.muted}>{text}</Text></View>;
}

export function ErrorView({ error, onRetry }) {
  return <View style={styles.center}><Text accessibilityRole="alert" style={styles.error}>{error.message || error}</Text><Button title="Повторить" onPress={onRetry} /></View>;
}

export function Avatar({ title, colorKey = title, group = false, online = false }) {
  return <View style={[styles.avatar, { backgroundColor: avatarColor(colorKey) }]}>
    <Text style={styles.avatarText}>{group ? '#' : [...title][0]?.toUpperCase()}</Text>
    {online && <View style={styles.onlineDot} />}
  </View>;
}
