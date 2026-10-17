import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api.js';
import { queryClient } from '../queryClient.js';
import { useStore } from '../store.js';
import Icon from './Icon.jsx';

export default function CreateChannelDialog({ onClose }) {
  const dialog = useRef(null);
  const [kind, setKind] = useState('direct');
  const [members, setMembers] = useState('');
  const [title, setTitle] = useState('');
  const mutation = useMutation({
    mutationFn: async () => {
      const names = members.split(/[\s,;]+/).filter(Boolean).map((name) => name.replace(/^@/, '').toLowerCase());
      if (!names.length || (kind === 'direct' && names.length !== 1)) throw new Error('Укажите username собеседника');
      if (new Set(names).size !== names.length) throw new Error('Участники не должны повторяться');
      if (names.includes(useStore.getState().user.username)) throw new Error('Вы добавляетесь в чат автоматически');
      const users = await Promise.all(names.map((name) => api.userByUsername(name)));
      return api.createChannel({ kind, member_ids: users.map((user) => user.id), ...(kind === 'group' ? { title: title.trim() } : {}) });
    },
    onSuccess: (channel) => {
      queryClient.setQueryData(['channels'], (current) => ({ items: [channel, ...(current?.items || []).filter((item) => item.id !== channel.id)] }));
      void queryClient.invalidateQueries({ queryKey: ['channels'] });
      useStore.getState().selectChannel(channel.id);
      onClose();
    },
  });
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog ref={dialog} className="create-dialog" onCancel={(event) => { if (mutation.isPending) event.preventDefault(); else onClose(); }}>
    <div className="dialog-heading"><h2>Новый чат</h2><button className="icon-button" aria-label="Закрыть" disabled={mutation.isPending} onClick={onClose}><Icon name="close" /></button></div>
    <div className="segmented-control"><button className={kind === 'direct' ? 'active' : ''} disabled={mutation.isPending} onClick={() => { setKind('direct'); mutation.reset(); }}>Личный</button><button className={kind === 'group' ? 'active' : ''} disabled={mutation.isPending} onClick={() => { setKind('group'); mutation.reset(); }}>Группа</button></div>
    <form onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
      {kind === 'group' && <label>Название группы<input autoFocus value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} required disabled={mutation.isPending} placeholder="Например, команда проекта" /></label>}
      <label>{kind === 'direct' ? 'Username собеседника' : 'Участники'}<input autoFocus={kind === 'direct'} value={members} onChange={(event) => setMembers(event.target.value)} required disabled={mutation.isPending} autoComplete="off" spellCheck="false" placeholder={kind === 'direct' ? 'username' : 'alice, bob, carol'} /></label>
      <p className="field-help">{kind === 'direct' ? 'Пользователь должен быть зарегистрирован.' : 'Введите username участников через запятую. Вы добавитесь автоматически.'}</p>
      {mutation.error && <p className="form-error" role="alert">{mutation.error.message}</p>}
      <button className="primary-button full-width" disabled={mutation.isPending}>{mutation.isPending ? 'Создаём…' : 'Создать чат'}</button>
    </form>
  </dialog>;
}
