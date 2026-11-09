import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { formatFileSize } from '@messenger/shared';
import { discardPickedFile, pickAttachment } from '../attachmentFiles.js';
import { sendTyping } from '../realtime.js';
import { colors, styles } from '../theme.js';

export default function MessageComposer({ channelId, disabled, onSend, onSendFile }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const [picking, setPicking] = useState(false);
  const draft = useRef(null);
  const active = useRef(false);
  const lastTyping = useRef(0);
  const timer = useRef(null);
  function stopTyping() {
    clearTimeout(timer.current);
    lastTyping.current = 0;
    sendTyping(channelId, false);
  }
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
      if (draft.current) discardPickedFile(draft.current);
      draft.current = null;
      clearTimeout(timer.current);
      sendTyping(channelId, false);
    };
  }, [channelId]);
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

  async function choose() {
    setError(null);
    setPicking(true);
    try {
      const selected = await pickAttachment();
      if (!selected) return;
      if (!active.current) { discardPickedFile(selected); return; }
      if (draft.current) discardPickedFile(draft.current);
      draft.current = selected;
      setFile(selected);
    } catch (failure) { if (active.current) setError(failure.message); }
    finally { if (active.current) setPicking(false); }
  }

  function remove() {
    discardPickedFile(file);
    draft.current = null;
    setFile(null);
    setError(null);
  }

  return <View style={styles.composerArea}>
    {file && <View style={styles.selectedFile}>
      <View style={styles.fileInfo}><Text style={styles.text} numberOfLines={2}>{file.name}</Text><Text style={styles.time}>{formatFileSize(file.size)}</Text></View>
      <Pressable accessibilityRole="button" disabled={disabled || picking} style={(disabled || picking) && styles.disabled}
        onPress={() => { onSendFile(file); draft.current = null; setFile(null); setError(null); }}><Text style={styles.link}>Отправить файл</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Убрать файл" disabled={picking} style={styles.fileAction} onPress={remove}><Text style={styles.text}>×</Text></Pressable>
    </View>}
    {error && <Text accessibilityRole="alert" style={styles.fileError}>{error}</Text>}
    <View style={styles.composer}>
    <Pressable accessibilityRole="button" accessibilityLabel="Прикрепить файл" disabled={disabled || picking}
      style={[styles.fileAction, (disabled || picking) && styles.disabled]} onPress={choose}><Text style={styles.text}>📎</Text></Pressable>
    <TextInput accessibilityLabel="Сообщение" style={[styles.composerInput, disabled && styles.disabled]} multiline
      placeholder="Сообщение…" placeholderTextColor={colors.muted} value={text} onChangeText={change} editable={!disabled}
      onBlur={stopTyping} />
    <Pressable accessibilityRole="button" accessibilityLabel="Отправить сообщение" style={[styles.sendButton, (disabled || !text.trim()) && styles.disabled]} disabled={disabled || !text.trim()} onPress={submit}><Text style={styles.sendText}>↑</Text></Pressable>
    </View>
  </View>;
}
