import { useState } from 'react';
import { formatFileSize, isMessageRead, profileName } from '@messenger/shared';
import { api } from '../api.js';
import { formatTime } from '../format.js';
import Icon from './Icon.jsx';

export default function MessageBubble({ message, channel, userId, pending = false, onRetry, onProfile }) {
  const own = pending || message.sender_id === userId;
  const read = !pending && own && isMessageRead(message, channel);
  const sender = channel.members.find((member) => member.id === message.sender_id);
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState(null);
  const file = message.attachment;

  async function download() {
    setDownloading(true);
    setError(null);
    try {
      const bytes = await api.downloadFile(channel.id, message.id);
      if (bytes.length !== file.size) throw new Error('Размер скачанного файла не совпадает');
      const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.name;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (failure) { setError(failure.message); }
    finally { setDownloading(false); }
  }

  return <article className={`message-bubble ${own ? 'own' : 'incoming'} ${pending ? 'pending' : ''}`} data-message-id={message.id || message.client_message_id}>
    {!own && channel.kind === 'group' && sender && <button type="button" className="message-sender profile-link" aria-label={`Профиль: ${profileName(sender)}`} onClick={() => onProfile(sender.id)}>{profileName(sender)}</button>}
    {file ? <>
      <div className="attachment-card"><Icon name="attach" size={20} />
        <span className="attachment-label"><strong>{file.name}</strong><small>{formatFileSize(file.size)}</small></span>
        {!pending && <button className="icon-button" type="button" aria-label={`Скачать ${file.name}`} title="Скачать файл" disabled={downloading} onClick={download}><Icon name="download" size={20} /></button>}
      </div>
      {(error || (pending && message.error)) && <p className="composer-error" role="alert">{error || message.error}</p>}
    </> : <p className="message-text">{message.text}</p>}
    <div className="message-meta"><time dateTime={message.created_at}>{formatTime(message.created_at)}</time>
      {pending ? message.error ? <button className="retry-message" title={message.error} onClick={() => onRetry(message)}>Ошибка · Повторить</button> : <span>Отправляется…</span> : own && <span className={read ? 'receipt read' : 'receipt'} title={read ? 'Прочитано' : 'Отправлено'} aria-label={read ? 'Прочитано' : 'Отправлено'}><Icon name={read ? 'double' : 'check'} size={18} /></span>}
    </div>
  </article>;
}
