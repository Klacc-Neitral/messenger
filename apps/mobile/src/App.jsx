import { useEffect } from 'react';
import { StatusBar, View } from 'react-native';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { api, restoreSession } from './api.js';
import { queryClient } from './queryClient.js';
import { startRealtime } from './realtime.js';
import { useStore } from './store.js';
import { colors, styles } from './theme.js';
import { Button, ErrorView, Loading } from './components/Ui.jsx';
import AuthScreen from './screens/AuthScreen.jsx';
import ChannelsScreen from './screens/ChannelsScreen.jsx';
import ChatScreen from './screens/ChatScreen.jsx';
import ProfileScreen from './screens/ProfileScreen.jsx';

const Stack = createNativeStackNavigator();
const theme = { ...DarkTheme, colors: { ...DarkTheme.colors, primary: colors.accent, background: colors.background, card: colors.panel, text: colors.text, border: colors.border } };

function Session() {
  const user = useStore((state) => state.user);
  const authState = useStore((state) => state.authState);
  const authError = useStore((state) => state.authError);
  useEffect(() => { void restoreSession(); }, []);
  useEffect(() => user ? startRealtime() : undefined, [user?.id]);
  if (authState === 'loading') return <Loading text="Восстанавливаем сессию…" />;
  if (authState === 'error') return <View style={styles.screen}>
    <ErrorView error={authError} onRetry={restoreSession} />
    <View style={{ padding: 24 }}><Button secondary title="Выйти из аккаунта" onPress={() => { void api.logout().catch(() => {}); }} /></View>
  </View>;
  if (!user) return <AuthScreen />;
  return <NavigationContainer theme={theme} key={user.id}>
    <Stack.Navigator screenOptions={{ headerStyle: { backgroundColor: colors.panel }, headerTintColor: colors.text, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Screen name="Channels" component={ChannelsScreen} options={{ headerShown: false }} />
      <Stack.Screen name="Chat" component={ChatScreen} options={{ title: 'Переписка', headerBackTitle: 'Чаты' }} />
      <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: 'Профиль' }} />
    </Stack.Navigator>
  </NavigationContainer>;
}

export default function App() {
  return <SafeAreaProvider><QueryClientProvider client={queryClient}><View style={styles.screen}>
    <StatusBar barStyle="light-content" /><Session />
  </View></QueryClientProvider></SafeAreaProvider>;
}
