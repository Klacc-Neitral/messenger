import { useEffect, useRef, useState } from 'react';
import { fileSizeError, formatFileSize } from '@messenger/shared';
import { sendTyping } from '../realtime.js';
import Icon from './Icon.jsx';

export default function MessageComposer({ channelId, disabled, onSend, onSendFile }) {
  const [text, setText] = useState('');
  const [file, setFile] = useState(null);
  const [error, setError] = useState(null);
  const input = useRef(null);
  const picker = useRef(null);
  const idle = useRef(null);
  const lastTyping = useRef(0);

  function stopTyping() {
    clearTimeout(idle.current);
    sendTyping(channelId, false);
    lastTyping.current = 0;
  }

  useEffect(() => () => { clearTimeout(idle.current); sendTyping(channelId, false); }, [channelId]);
  useEffect(() => { if (disabled) stopTyping(); }, [disabled]);
  useEffect(() => {
    const node = input.current;
    node.style.height = 'auto';
    node.style.height = `${Math.min(node.scrollHeight, 156)}px`;
  }, [text]);

  function change(value) {
    setText(value);
    setError(null);
    if (!value.trim()) { stopTyping(); return; }
    if (Date.now() - lastTyping.current >= 2000) {
      sendTyping(channelId, true);
      lastTyping.current = Date.now();
    }
    clearTimeout(idle.current);
    idle.current = setTimeout(stopTyping, 3000);
  }

  function submit(event) {
    event.preventDefault();
    if (disabled || !text.trim()) return;
    if ([...text].length > 4096) { setError('Максимум 4096 символов'); return; }
    onSend(text);
    setText('');
    stopTyping();
    input.current.focus();
  }

  function pick(event) {
    const selected = event.target.files[0];
    event.target.value = '';
    if (!selected) return;
    const failure = fileSizeError(selected.size);
    setError(failure);
    if (!failure) setFile(selected);
  }

  return <div className="composer-wrap">
  {file && <div className="selected-file">
    <Icon name="attach" size={20} /><span className="attachment-label"><strong>{file.name}</strong><small>{formatFileSize(file.size)}</small></span>
    <button type="button" className="text-button" disabled={disabled} onClick={() => { onSendFile(file); setFile(null); setError(null); }}>Отправить файл</button>
    <button type="button" className="icon-button" aria-label="Убрать файл" onClick={() => { setFile(null); setError(null); }}><Icon name="close" size={18} /></button>
  </div>}
  <form className="composer" onSubmit={submit}>
    <input ref={picker} type="file" hidden aria-label="Выбор файла" onChange={pick} />
    <button type="button" className="icon-button attach-button" aria-label="Прикрепить файл" title="Прикрепить файл" disabled={disabled} onClick={() => picker.current.click()}><Icon name="attach" /></button>
    <textarea ref={input} rows={1} value={text} disabled={disabled} maxLength={8192} aria-label="Текст сообщения" placeholder={disabled ? 'Восстанавливаем соединение…' : 'Написать сообщение…'} onChange={(event) => change(event.target.value)} onBlur={stopTyping} onKeyDown={(event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
    }} />
    <button className="send-button" disabled={disabled || !text.trim()} aria-label="Отправить сообщение"><Icon name="send" size={23} /></button>
  </form>{error && <p className="composer-error" role="alert">{error}</p>}<span className="composer-hint">Enter — отправить · Shift + Enter — новая строка</span></div>;
}
