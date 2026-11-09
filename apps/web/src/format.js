import { profileName } from '@messenger/shared';

export function channelTitle(channel, userId) {
  return channel.kind === 'group' ? channel.title : profileName(channel.members.find((member) => member.id !== userId)) || 'Личный чат';
}

export function formatTime(value) {
  return new Intl.DateTimeFormat('ru', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

export function dayKey(value) {
  const date = new Date(value);
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function formatDay(value) {
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (dayKey(value) === dayKey(today)) return 'Сегодня';
  if (dayKey(value) === dayKey(yesterday)) return 'Вчера';
  return new Intl.DateTimeFormat('ru', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value));
}

export function avatarStyle(value) {
  const hue = [...value].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 360, 0);
  return { background: `hsl(${hue} 40% 44%)` };
}
