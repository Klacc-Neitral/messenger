import { useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { api } from '../api.js';
import Icon from '../components/Icon.jsx';

export default function AuthScreen() {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const mutation = useMutation({ mutationFn: () => api[mode]({ username, password }) });
  return <main className="auth-page">
    <div className="auth-intro"><div className="auth-logo"><Icon name="send" size={42} /></div><span className="eyebrow">ВАШИ ЛЮДИ. ВАШИ РАЗГОВОРЫ.</span><h1>Всегда<br />{' '}на связи.</h1><p>Личные чаты и общие планы.<br />Один аккаунт на всех устройствах.</p><div className="intro-orbit"><span /><span /><span /></div></div>
    <section className="auth-card"><span className="card-kicker">МЕССЕНДЖЕР</span><h2>{mode === 'login' ? 'С возвращением' : 'Давайте знакомиться'}</h2><p className="auth-description">{mode === 'login' ? 'Войдите, чтобы продолжить разговор.' : 'Создайте аккаунт и начните общение.'}</p>
      <div className="segmented-control"><button className={mode === 'login' ? 'active' : ''} disabled={mutation.isPending} onClick={() => { setMode('login'); mutation.reset(); }}>Вход</button><button className={mode === 'register' ? 'active' : ''} disabled={mutation.isPending} onClick={() => { setMode('register'); mutation.reset(); }}>Регистрация</button></div>
      <form onSubmit={(event) => { event.preventDefault(); mutation.mutate(); }}>
        <label>Username<input name="username" value={username} onChange={(event) => setUsername(event.target.value)} required minLength={3} maxLength={32} pattern="[A-Za-z0-9_]{3,32}" autoComplete="username" spellCheck="false" autoCapitalize="none" disabled={mutation.isPending} placeholder="Ваш username" /></label>
        <label>Пароль<input name="password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} required minLength={8} maxLength={128} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} disabled={mutation.isPending} placeholder="Не менее 8 символов" /></label>
        {mode === 'register' && <p className="field-help">Username: 3–32 символа, латинские буквы, цифры и _.</p>}
        {mutation.error && <p className="form-error" role="alert">{mutation.error.message}</p>}
        <button className="primary-button full-width" disabled={mutation.isPending}>{mutation.isPending ? 'Подождите…' : mode === 'login' ? 'Войти' : 'Создать аккаунт'}<span aria-hidden="true">→</span></button>
      </form>
      <p className="auth-footnote">Без лишнего. Только общение.</p>
    </section>
  </main>;
}
