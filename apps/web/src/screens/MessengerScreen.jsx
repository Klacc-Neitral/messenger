import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api.js';
import { retrySync, startRealtime } from '../realtime.js';
import { useStore } from '../store.js';
import ChannelList from '../components/ChannelList.jsx';
import ChatView from '../components/ChatView.jsx';
import CreateChannelDialog from '../components/CreateChannelDialog.jsx';
import ProfileDialog from '../components/ProfileDialog.jsx';
import Icon from '../components/Icon.jsx';

export default function MessengerScreen() {
  const userId = useStore((state) => state.user.id);
  const selected = useStore((state) => state.selectedChannelId);
  const connection = useStore((state) => state.connection);
  const syncing = useStore((state) => state.syncing);
  const syncError = useStore((state) => state.syncError);
  const [creating, setCreating] = useState(false);
  const [profileId, setProfileId] = useState(null);
  const channels = useQuery({ queryKey: ['channels'], queryFn: ({ signal }) => api.channels(signal) });
  useEffect(() => startRealtime(), [userId]);
  const channel = channels.data?.items.find((item) => item.id === selected);
  return <main className={`messenger ${selected ? 'has-selection' : ''}`}>
    <ChannelList channels={channels.data?.items || []} loading={channels.isPending} error={channels.error} onRetry={() => channels.refetch()} onCreate={() => setCreating(true)} onProfile={() => setProfileId(userId)} onLogout={() => api.logout()} />
    <div className="conversation-column">
      {(connection !== 'connected' || syncing || syncError) && <div className={`connection-banner ${syncError ? 'connection-error' : ''}`} role="status">
        {syncError ? <>{syncError}<button onClick={retrySync}>Повторить</button></> : <><span className="spinner" />{connection !== 'connected' ? 'Подключаемся к серверу…' : 'Восстанавливаем сообщения…'}</>}
      </div>}
      {channel ? <ChatView key={channel.id} channel={channel} onProfile={setProfileId} /> : <div className="welcome-panel"><div className="welcome-icon"><Icon name="chat" size={46} /></div><h2>Хорошие разговоры<br />начинаются здесь</h2><p>Выберите чат слева или создайте новый.</p><button className="primary-button" onClick={() => setCreating(true)}><Icon name="plus" size={19} />Начать разговор</button></div>}
    </div>
    {creating && <CreateChannelDialog onClose={() => setCreating(false)} />}
    {profileId && <ProfileDialog key={profileId} userId={profileId} onClose={() => setProfileId(null)} />}
  </main>;
}
