import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api.js';
import { Button } from '../components/Ui.jsx';
import { colors, styles } from '../theme.js';

export default function AuthScreen() {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [validation, setValidation] = useState(null);
  const mutation = useMutation({ mutationFn: () => api[mode]({ username: username.trim(), password }) });
  function submit() {
    if (!/^[A-Za-z0-9_]{3,32}$/.test(username.trim())) { setValidation('Username: 3–32 символа, латиница, цифры и _.'); return; }
    if (password.length < 8 || password.length > 128) { setValidation('Пароль должен содержать от 8 до 128 символов.'); return; }
    setValidation(null);
    mutation.mutate();
  }
  return <SafeAreaView style={styles.screen}><KeyboardAvoidingView style={styles.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView contentContainerStyle={styles.authContent} keyboardShouldPersistTaps="handled">
      <View style={styles.authHero}><Text style={styles.eyebrow}>ВАШИ ЛЮДИ. ВАШИ РАЗГОВОРЫ.</Text><Text style={styles.authTitle}>Всегда на связи.</Text><Text style={styles.muted}>Один аккаунт на всех устройствах.</Text></View>
      <View style={styles.authCard}><Text style={styles.title}>{mode === 'login' ? 'С возвращением' : 'Давайте знакомиться'}</Text>
        <View style={styles.tabs}>{[['login', 'Вход'], ['register', 'Регистрация']].map(([value, label]) => <Pressable
          key={value} style={[styles.tab, mode === value && styles.tabActive]} accessibilityRole="tab" accessibilityState={{ selected: mode === value }}
          disabled={mutation.isPending} onPress={() => { setMode(value); setValidation(null); mutation.reset(); }}><Text style={styles.text}>{label}</Text></Pressable>)}</View>
        <View><Text style={styles.label}>Username</Text><TextInput accessibilityLabel="Username" style={styles.input} placeholderTextColor={colors.muted} placeholder="Ваш username" autoCapitalize="none" autoCorrect={false} autoComplete="username" value={username} onChangeText={setUsername} maxLength={32} editable={!mutation.isPending} /></View>
        <View><Text style={styles.label}>Пароль</Text><TextInput accessibilityLabel="Пароль" style={styles.input} placeholderTextColor={colors.muted} placeholder="Не менее 8 символов" autoCapitalize="none" autoCorrect={false} secureTextEntry autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={password} onChangeText={setPassword} maxLength={128} editable={!mutation.isPending} onSubmitEditing={submit} /></View>
        {(validation || mutation.error) && <Text accessibilityRole="alert" style={styles.error}>{validation || mutation.error.message}</Text>}
        <Button title={mutation.isPending ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'} onPress={submit} disabled={mutation.isPending} />
      </View>
    </ScrollView>
  </KeyboardAvoidingView></SafeAreaView>;
}
