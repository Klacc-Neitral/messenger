import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { sendTyping } from '../realtime.js';
import { colors, styles } from '../theme.js';

export default function MessageComposer({ channelId, disabled, onSend }) {
  const [text, setText] = useState('');
  const lastTyping = useRef(0);
  const timer = useRef(null);
  function stopTyping() {
    clearTimeout(timer.current);
    lastTyping.current = 0;
    sendTyping(channelId, false);
  }
  useEffect(() => () => { clearTimeout(timer.current); sendTyping(channelId, false); }, [channelId]);
  useEffect(() => { if (disabled) stopTyping(); }, [disabled]);
  function change(value) {
    if ([...value].length > 4096) return;
    setText(value);
    if (!value.trim()) { stopTyping(); return; }
    if (Date.now() - lastTyping.current >= 2000) {
      sendTyping(channelId, true);
      lastTyping.current = Date.now();
    }
    clearTimeout(timer.current);
    timer.current = setTimeout(stopTyping, 3000);
  }
  function submit() {
    if (disabled || !text.trim()) return;
    onSend(text);
    setText('');
    stopTyping();
  }
  return <View style={styles.composer}>
    <TextInput accessibilityLabel="Сообщение" style={[styles.composerInput, disabled && styles.disabled]} multiline
      placeholder="Сообщение…" placeholderTextColor={colors.muted} value={text} onChangeText={change} editable={!disabled}
      onBlur={stopTyping} />
    <Pressable accessibilityRole="button" accessibilityLabel="Отправить сообщение" style={[styles.sendButton, (disabled || !text.trim()) && styles.disabled]} disabled={disabled || !text.trim()} onPress={submit}><Text style={styles.sendText}>↑</Text></Pressable>
  </View>;
}
