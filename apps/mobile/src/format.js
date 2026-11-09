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

export function avatarColor(value) {
  const hue = [...value].reduce((sum, letter) => (sum * 31 + letter.codePointAt(0)) % 360, 0);
  return `hsl(${hue}, 40%, 44%)`;
}

export function channelStatus(channel, userId, presence, typing) {
  const peers = channel.members.filter((member) => member.id !== userId);
  const writers = peers.filter((member) => typing[channel.id]?.[member.id] > Date.now());
  const online = peers.filter((member) => presence[member.id] ?? member.online);
  if (writers.length) return `${writers.map(profileName).join(', ')} ${writers.length === 1 ? 'печатает' : 'печатают'}…`;
  return channel.kind === 'group' ? `${channel.members.length} участников · ${online.length + 1} онлайн`
    : online.length ? 'в сети' : 'не в сети';
}
