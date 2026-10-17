import { useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api.js';
import { queryClient } from '../queryClient.js';
import { useStore } from '../store.js';
import { Button } from './Ui.jsx';
import { colors, styles } from '../theme.js';

export default function CreateChannelModal({ onClose, onCreated }) {
  const user = useStore((state) => state.user);
  const [kind, setKind] = useState('direct');
  const [title, setTitle] = useState('');
  const [username, setUsername] = useState('');
  const [members, setMembers] = useState([]);
  const [error, setError] = useState(null);
  const lookup = useMutation({
    mutationFn: () => api.userByUsername(username.trim()),
    onSuccess: (member) => {
      if (member.id === user.id) { setError('Вы уже участник канала.'); return; }
      if (members.some((current) => current.id === member.id)) { setError('Участник уже добавлен.'); return; }
      setMembers((current) => kind === 'direct' ? [member] : [...current, member]);
      setUsername('');
      setError(null);
    },
  });
  const create = useMutation({
    mutationFn: () => api.createChannel({ kind, member_ids: members.map((member) => member.id), ...(kind === 'group' ? { title: title.trim() } : {}) }),
    onSuccess: (channel) => {
      if (useStore.getState().user?.id !== user.id) return;
      queryClient.setQueryData(['channels'], (current) => ({ items: [channel, ...(current?.items || []).filter((item) => item.id !== channel.id)] }));
      void queryClient.invalidateQueries({ queryKey: ['channels'] });
      onCreated(channel.id);
    },
  });
  const busy = lookup.isPending || create.isPending;
  return <Modal transparent animationType="fade" visible onRequestClose={() => { if (!busy) onClose(); }}>
    <SafeAreaView style={styles.modalBackdrop}><KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.modalCard}><View style={[styles.row, { justifyContent: 'space-between' }]}><Text style={styles.title}>Новый чат</Text><Pressable accessibilityRole="button" accessibilityLabel="Закрыть" disabled={busy} onPress={onClose}><Text style={styles.link}>Закрыть</Text></Pressable></View>
        <View style={styles.tabs}>{[['direct', 'Личный'], ['group', 'Группа']].map(([value, label]) => <Pressable key={value} style={[styles.tab, kind === value && styles.tabActive]} disabled={busy} onPress={() => { setKind(value); setMembers([]); setError(null); lookup.reset(); create.reset(); }}><Text style={styles.text}>{label}</Text></Pressable>)}</View>
        {kind === 'group' && <TextInput style={styles.input} accessibilityLabel="Название группы" placeholder="Название группы" placeholderTextColor={colors.muted} value={title} onChangeText={setTitle} maxLength={100} editable={!busy} />}
        <View style={styles.row}><TextInput style={[styles.input, { flex: 1 }]} accessibilityLabel="Username участника" placeholder="Username участника" placeholderTextColor={colors.muted} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} maxLength={32} editable={!busy} onSubmitEditing={() => { if (username.trim() && !busy) lookup.mutate(); }} /><Pressable style={styles.toolButton} accessibilityRole="button" disabled={!username.trim() || busy} onPress={() => lookup.mutate()}><Text style={styles.link}>{lookup.isPending ? '…' : 'Найти'}</Text></Pressable></View>
        <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 180 }}>
          {members.map((member) => <Pressable key={member.id} style={styles.chip} accessibilityRole="button" accessibilityLabel={`Удалить ${member.username}`} disabled={busy} onPress={() => setMembers((current) => current.filter((item) => item.id !== member.id))}><Text style={styles.text}>@{member.username}   ×</Text></Pressable>)}
          {!members.length && <Text style={styles.muted}>Найдите участника по точному username.</Text>}
        </ScrollView>
        {(error || lookup.error || create.error) && <Text accessibilityRole="alert" style={styles.error}>{error || lookup.error?.message || create.error?.message}</Text>}
        <Button title={create.isPending ? 'Создаём…' : 'Создать чат'} onPress={() => create.mutate()} disabled={busy || !members.length || (kind === 'group' && !title.trim())} />
      </View>
    </KeyboardAvoidingView></SafeAreaView>
  </Modal>;
}
