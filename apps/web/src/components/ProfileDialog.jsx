import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { PROFILE_BIO_MAX_LENGTH, PROFILE_NAME_MAX_LENGTH, profileName } from '@messenger/shared';
import { api } from '../api.js';
import { queryClient } from '../queryClient.js';
import { useStore } from '../store.js';
import { avatarStyle } from '../format.js';
import Icon from './Icon.jsx';

export default function ProfileDialog({ userId, onClose }) {
  const own = useStore((state) => state.user?.id === userId);
  const dialog = useRef(null);
  const [draft, setDraft] = useState(null);
  const key = ['profile', userId];
  const profile = useQuery({ queryKey: key, queryFn: ({ signal }) => api.profile(userId, signal), staleTime: 0 });
  const save = useMutation({
    mutationFn: api.updateProfile,
    onSuccess: (saved) => {
      if (useStore.getState().user?.id !== userId) return;
      queryClient.setQueryData(key, saved);
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: ['channels'] });
      setDraft(null);
    },
  });
  useEffect(() => { dialog.current.showModal(); }, []);
  const nameLength = [...(draft?.display_name.trim() || '')].length;
  const bioLength = [...(draft?.bio.trim() || '')].length;
  const tooLong = nameLength > PROFILE_NAME_MAX_LENGTH || bioLength > PROFILE_BIO_MAX_LENGTH;
  const name = profileName(profile.data);

  function edit() {
    save.reset();
    setDraft({ display_name: profile.data.display_name || '', bio: profile.data.bio || '' });
  }

  return <dialog ref={dialog} className="create-dialog profile-dialog" aria-labelledby="profile-heading"
    onCancel={(event) => { if (save.isPending) event.preventDefault(); else onClose(); }}>
    <div className="dialog-heading"><h2 id="profile-heading">{own ? 'Мой профиль' : 'Профиль'}</h2><button type="button" className="icon-button" aria-label="Закрыть профиль" disabled={save.isPending} onClick={onClose}><Icon name="close" /></button></div>
    {profile.isPending ? <p className="field-help">Загружаем профиль…</p> : !profile.data ? <div className="profile-details" role="alert">
      <p className="form-error">{profile.error?.message || 'Профиль недоступен'}</p><button className="text-button" onClick={() => profile.refetch()}>Повторить</button>
    </div> : <>
      <div className="profile-summary"><span className="avatar" style={avatarStyle(profile.data.username)}>{[...name][0]?.toUpperCase()}</span><div><strong>{name}</strong><span>@{profile.data.username}</span></div></div>
      {draft ? <form className="profile-details" onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending && !tooLong) save.mutate({ display_name: draft.display_name.trim() || null, bio: draft.bio.trim() });
      }}>
        <label>Отображаемое имя<input name="display_name" autoFocus value={draft.display_name} maxLength={PROFILE_NAME_MAX_LENGTH * 2} disabled={save.isPending} placeholder="По умолчанию используется username" onChange={(event) => setDraft({ ...draft, display_name: event.target.value })} /></label>
        <small className="field-help">{nameLength} / {PROFILE_NAME_MAX_LENGTH}</small>
        <label>О себе<textarea name="bio" rows={4} value={draft.bio} maxLength={PROFILE_BIO_MAX_LENGTH * 2} disabled={save.isPending} placeholder="Расскажите немного о себе" onChange={(event) => setDraft({ ...draft, bio: event.target.value })} /></label>
        <small className="field-help">{bioLength} / {PROFILE_BIO_MAX_LENGTH} · Видно участникам общих чатов</small>
        {save.error && <p className="form-error" role="alert">{save.error.message}</p>}
        <button className="primary-button full-width" disabled={save.isPending || tooLong}>{save.isPending ? 'Сохраняем…' : 'Сохранить'}</button>
        <button type="button" className="text-button" disabled={save.isPending} onClick={() => setDraft(null)}>Отмена</button>
      </form> : <div className="profile-details">
        <h3>О себе</h3><p className="profile-bio">{profile.data.bio || 'Описание не добавлено'}</p>
        {own && <button className="primary-button full-width" onClick={edit}>Редактировать профиль</button>}
      </div>}
    </>}
  </dialog>;
}
