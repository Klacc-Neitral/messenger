import { useEffect } from 'react';
import { api, restoreSession } from './api.js';
import { useStore } from './store.js';
import AuthScreen from './screens/AuthScreen.jsx';
import MessengerScreen from './screens/MessengerScreen.jsx';

export default function App() {
  const status = useStore((state) => state.authState);
  const error = useStore((state) => state.authError);
  useEffect(() => { void restoreSession(); }, []);
  if (status === 'loading') return <main className="boot-screen"><span className="spinner" /><p>Открываем мессенджер…</p></main>;
  if (status === 'error') return <main className="boot-screen"><h1>Не удалось подключиться</h1><p role="alert">{error}</p><button className="primary-button" onClick={restoreSession}>Повторить</button><button className="text-button" onClick={() => api.logout()}>Перейти ко входу</button></main>;
  return status === 'authenticated' ? <MessengerScreen /> : <AuthScreen />;
}
