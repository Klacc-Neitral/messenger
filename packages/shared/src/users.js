export const PROFILE_NAME_MAX_LENGTH = 64;
export const PROFILE_BIO_MAX_LENGTH = 280;

/** @param {import('./contracts.js').UserPublic|null|undefined} user */
export function profileName(user) {
  return user?.display_name || user?.username || '';
}
