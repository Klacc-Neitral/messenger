import { profileName } from '@messenger/shared';
import { useStore } from '../store.js';
import { avatarStyle, channelTitle, formatTime } from '../format.js';
import Icon from './Icon.jsx';

export default function ChannelList({ channels, loading, error, onRetry, onCreate, onProfile, onLogout }) {
  const user = useStore((state) => state.user);
  const selected = useStore((state) => state.selectedChannelId);
  const presence = useStore((state) => state.presence);
  const typing = useStore((state) => state.typing);
  const select = useStore((state) => state.selectChannel);
  return <aside className="sidebar">
    <header className="sidebar-header">
      <div className="brand"><span className="brand-mark"><Icon name="send" size={22} /></span><div><h1>Мессенджер</h1><button className="profile-trigger" aria-label="Мой профиль" onClick={onProfile}>@{user.username} · Профиль</button></div></div>
      <button className="icon-button" onClick={onLogout} aria-label="Выйти из аккаунта" title="Выйти"><Icon name="logout" /></button>
    </header>
    <div className="sidebar-section"><span>Чаты</span><button className="new-chat" onClick={onCreate}><Icon name="plus" size={17} />Новый чат</button></div>
    <nav className="channel-list" aria-label="Список каналов">
      {loading && <p className="list-notice">Загружаем чаты…</p>}
      {error && <div className="list-notice" role="alert"><p>{error.message}</p><button className="text-button" onClick={onRetry}>Повторить</button></div>}
      {!loading && !error && !channels.length && <div className="empty-channels"><Icon name="chat" size={42} /><h2>Начните разговор</h2><p>Создайте личный чат или группу.</p><button className="primary-button" onClick={onCreate}>Новый чат</button></div>}
      {channels.map((channel) => {
        const title = channelTitle(channel, user.id);
        const peer = channel.members.find((member) => member.id !== user.id);
        const online = channel.kind === 'direct' && (presence[peer?.id] ?? peer?.online);
        const writers = Object.keys(typing[channel.id] || {}).filter((id) => id !== user.id);
        const last = channel.last_message;
        const sender = last && profileName(channel.members.find((member) => member.id === last.sender_id));
        return <button className={`channel-row ${selected === channel.id ? 'selected' : ''}`} key={channel.id} onClick={() => select(channel.id)} aria-pressed={selected === channel.id}>
          <span className="avatar" style={avatarStyle(channel.kind === 'group' ? title : peer?.username || title)}>{channel.kind === 'group' ? <Icon name="group" /> : [...title][0]?.toUpperCase()}{online && <i className="online-dot" />}</span>
          <span className="channel-copy"><span className="channel-title">{title}</span><span className={`channel-preview ${writers.length ? 'typing-text' : ''}`}>
            {writers.length ? 'Печатает…' : last ? `${last.sender_id === user.id ? 'Вы: ' : channel.kind === 'group' ? `${sender}: ` : ''}${last.attachment ? `📎 ${last.attachment.name}` : last.text}` : 'Пока нет сообщений'}
          </span></span>
          <span className="channel-meta">{last && <time dateTime={last.created_at}>{formatTime(last.created_at)}</time>}{channel.unread_count > 0 && <span className="unread-badge" aria-label={`${channel.unread_count} непрочитанных`}>{channel.unread_count}</span>}</span>
        </button>;
      })}
    </nav>
    <footer className="sidebar-footer"><span className="footer-dot" />Только ваши разговоры</footer>
  </aside>;
}
