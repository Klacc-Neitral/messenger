import { useEffect, useRef, useState } from 'react';
import { sendTyping } from '../realtime.js';
import Icon from './Icon.jsx';

export default function MessageComposer({ channelId, disabled, onSend }) {
  const [text, setText] = useState('');
  const [error, setError] = useState(null);
  const input = useRef(null);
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

  return <div className="composer-wrap"><form className="composer" onSubmit={submit}>
    <textarea ref={input} rows={1} value={text} disabled={disabled} maxLength={8192} aria-label="Текст сообщения" placeholder={disabled ? 'Восстанавливаем соединение…' : 'Написать сообщение…'} onChange={(event) => change(event.target.value)} onBlur={stopTyping} onKeyDown={(event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event);
    }} />
    <button className="send-button" disabled={disabled || !text.trim()} aria-label="Отправить сообщение"><Icon name="send" size={23} /></button>
  </form>{error && <p className="composer-error" role="alert">{error}</p>}<span className="composer-hint">Enter — отправить · Shift + Enter — новая строка</span></div>;
}
