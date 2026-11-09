import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { dayKey, formatDay } from '../format.js';
import MessageBubble from './MessageBubble.jsx';

export default function MessageList({ messages, pending, channel, userId, hasMore, loadingOlder, olderError, onOlder, onRetry, onProfile, onBottom, scrollRequest }) {
  const scroller = useRef(null);
  const pin = useRef(true);
  const initialized = useRef(false);
  const anchor = useRef(null);
  const previousRequest = useRef(scrollRequest);
  const [nearBottom, setNearBottom] = useState(true);
  const firstId = messages[0]?.id;
  const lastId = messages.at(-1)?.id;

  function checkBottom() {
    const node = scroller.current;
    const bottom = node.scrollHeight - node.scrollTop - node.clientHeight < 90;
    pin.current = bottom;
    setNearBottom(bottom);
    onBottom(bottom);
  }

  useLayoutEffect(() => {
    const node = scroller.current;
    if (anchor.current && anchor.current.firstId !== firstId) {
      const saved = anchor.current;
      const element = node.querySelector(`[data-message-id="${saved.id}"]`);
      if (element) node.scrollTop += element.getBoundingClientRect().top - saved.top;
      anchor.current = null;
    } else if (!initialized.current || pin.current || previousRequest.current !== scrollRequest) {
      node.scrollTop = node.scrollHeight;
    }
    initialized.current = true;
    previousRequest.current = scrollRequest;
    checkBottom();
  }, [firstId, lastId, pending.length, scrollRequest]);

  async function loadOlder() {
    const node = scroller.current;
    const top = node.getBoundingClientRect().top;
    const first = [...node.querySelectorAll('[data-message-id]')].find((element) => element.getBoundingClientRect().bottom > top);
    if (first) anchor.current = { id: first.dataset.messageId, top: first.getBoundingClientRect().top, firstId };
    try { await onOlder(); } catch { anchor.current = null; }
  }

  let previousDay = null;
  return <div className="message-area">
    <div className="message-scroll" ref={scroller} onScroll={checkBottom} role="log" aria-label="Сообщения">
      <div className="message-content">
        {hasMore && <button className="load-older" onClick={loadOlder} disabled={loadingOlder}>{loadingOlder ? 'Загружаем…' : 'Более ранние сообщения'}</button>}
        {olderError && <p className="inline-error" role="alert">{olderError.message}</p>}
        {!messages.length && !pending.length && <div className="empty-conversation"><span>Здесь начинается ваш разговор</span><p>Напишите первое сообщение</p></div>}
        {messages.map((message) => {
          const day = dayKey(message.created_at);
          const separator = day !== previousDay;
          previousDay = day;
          return <Fragment key={message.id}>{separator && <div className="day-separator"><span>{formatDay(message.created_at)}</span></div>}<MessageBubble message={message} channel={channel} userId={userId} onProfile={onProfile} /></Fragment>;
        })}
        {pending.map((message) => <MessageBubble key={message.client_message_id} message={message} channel={channel} userId={userId} pending onRetry={onRetry} />)}
      </div>
    </div>
    {!nearBottom && <button className="jump-bottom" aria-label="К последнему сообщению" onClick={() => { scroller.current.scrollTop = scroller.current.scrollHeight; checkBottom(); }}>↓</button>}
  </div>;
}
