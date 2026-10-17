import { isMessageRead } from '@messenger/shared';
import { formatTime } from '../format.js';
import Icon from './Icon.jsx';

export default function MessageBubble({ message, channel, userId, pending = false, onRetry }) {
  const own = pending || message.sender_id === userId;
  const read = !pending && own && isMessageRead(message, channel);
  const sender = channel.members.find((member) => member.id === message.sender_id)?.username;
  return <article className={`message-bubble ${own ? 'own' : 'incoming'} ${pending ? 'pending' : ''}`} data-message-id={message.id || message.client_message_id}>
    {!own && channel.kind === 'group' && <span className="message-sender">{sender}</span>}
    <p className="message-text">{message.text}</p>
    <div className="message-meta"><time dateTime={message.created_at}>{formatTime(message.created_at)}</time>
      {pending ? message.error ? <button className="retry-message" title={message.error} onClick={() => onRetry(message)}>Ошибка · Повторить</button> : <span>Отправляется…</span> : own && <span className={read ? 'receipt read' : 'receipt'} title={read ? 'Прочитано' : 'Отправлено'} aria-label={read ? 'Прочитано' : 'Отправлено'}><Icon name={read ? 'double' : 'check'} size={18} /></span>}
    </div>
  </article>;
}
