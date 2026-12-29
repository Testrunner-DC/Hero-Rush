export const DEFAULT_AVATAR_COUNT = 30;

export function defaultAvatarId(accountId: string): string {
  let index = 2166136261;
  for (let i = 0; i < accountId.length; i++) {
    index = Math.imul(index ^ accountId.charCodeAt(i), 16777619);
  }
  return `default-avatar-${String((index >>> 0) % DEFAULT_AVATAR_COUNT + 1).padStart(2, "0")}`;
}

export function equippedAvatarId(accountId: string, equipped?: string): string {
  return equipped && equipped !== "default" ? equipped : defaultAvatarId(accountId);
}
