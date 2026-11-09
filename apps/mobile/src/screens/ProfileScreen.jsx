import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PROFILE_BIO_MAX_LENGTH, PROFILE_NAME_MAX_LENGTH, profileName } from '@messenger/shared';
import { api } from '../api.js';
import { queryClient } from '../queryClient.js';
import { useStore } from '../store.js';
import { Avatar, Button, ErrorView, Loading } from '../components/Ui.jsx';
import { colors, styles } from '../theme.js';

export default function ProfileScreen({ route }) {
  const { userId } = route.params;
  const own = useStore((state) => state.user?.id === userId);
  const insets = useSafeAreaInsets();
  const [draft, setDraft] = useState(null);
  const key = ['profile', userId];
  const profile = useQuery({ queryKey: key, queryFn: ({ signal }) => api.profile(userId, signal), staleTime: 0 });
  const save = useMutation({
    mutationFn: api.updateProfile,
    onSuccess: (saved) => {
      if (useStore.getState().user?.id !== userId) return;
      queryClient.setQueryData(key, saved);
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['channels'] });
      setDraft(null);
    },
  });
  if (profile.isPending) return <Loading text="Загружаем профиль…" />;
  if (!profile.data) return <ErrorView error={profile.error || 'Профиль недоступен'} onRetry={profile.refetch} />;
  const name = profileName(profile.data);
  const nameLength = [...(draft?.display_name.trim() || '')].length;
  const bioLength = [...(draft?.bio.trim() || '')].length;
  const tooLong = nameLength > PROFILE_NAME_MAX_LENGTH || bioLength > PROFILE_BIO_MAX_LENGTH;

  function edit() {
    save.reset();
    setDraft({ display_name: profile.data.display_name || '', bio: profile.data.bio || '' });
  }

  return <SafeAreaView style={styles.screen} edges={['bottom', 'left', 'right']}>
    <KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? insets.top + 44 : 0}>
      <ScrollView contentContainerStyle={styles.profileScreen} keyboardShouldPersistTaps="handled">
        <View style={styles.profileSummary}>
          <Avatar title={name} colorKey={profile.data.username} />
          <View style={{ flex: 1 }}><Text accessibilityRole="header" style={styles.title}>{name}</Text><Text style={styles.muted}>@{profile.data.username}</Text></View>
        </View>
        {draft ? <View style={styles.profileCard}>
          <Text style={styles.label}>Отображаемое имя</Text>
          <TextInput style={styles.input} accessibilityLabel="Отображаемое имя" placeholder="По умолчанию используется username"
            placeholderTextColor={colors.muted} value={draft.display_name} maxLength={PROFILE_NAME_MAX_LENGTH * 2} editable={!save.isPending}
            onChangeText={(display_name) => setDraft({ ...draft, display_name })} />
          <Text style={styles.muted}>{nameLength} / {PROFILE_NAME_MAX_LENGTH}</Text>
          <Text style={styles.label}>О себе</Text>
          <TextInput style={[styles.input, styles.profileBioInput]} accessibilityLabel="О себе" placeholder="Расскажите немного о себе"
            placeholderTextColor={colors.muted} value={draft.bio} maxLength={PROFILE_BIO_MAX_LENGTH * 2} multiline editable={!save.isPending}
            onChangeText={(bio) => setDraft({ ...draft, bio })} />
          <Text style={styles.muted}>{bioLength} / {PROFILE_BIO_MAX_LENGTH} · Видно участникам общих чатов</Text>
          {save.error && <Text accessibilityRole="alert" style={styles.error}>{save.error.message}</Text>}
          <Button title={save.isPending ? 'Сохраняем…' : 'Сохранить'} disabled={save.isPending || tooLong}
            onPress={() => save.mutate({ display_name: draft.display_name.trim() || null, bio: draft.bio.trim() })} />
          <Button title="Отмена" secondary disabled={save.isPending} onPress={() => setDraft(null)} />
        </View> : <View style={styles.profileCard}>
          <Text style={styles.label}>О себе</Text><Text style={styles.text} selectable>{profile.data.bio || 'Описание не добавлено'}</Text>
          {own && <Button title="Редактировать профиль" onPress={edit} />}
        </View>}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}
