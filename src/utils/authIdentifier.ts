const USERNAME_EMAIL_DOMAIN = 'users.hero-rush.local';
const USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{2,23}$/;

const RESERVED = /^(admin|administrator|root|system|support|moderator|official|gm|gamemaster|herorush|hra)[0-9]*$/;

export function registrationProblem(name: string) {
  if (name.length < 3 || name.length > 16) return 'usernameLength';
  if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(name) || /[_-](?:[_-]|$)/.test(name)) return 'usernameFormat';
  if (RESERVED.test(name.toLowerCase().replace(/[_-]/g, ''))) return 'usernameReserved';
  return null;
}

export function resolveRegistration(name: string) {
  const problem = registrationProblem(name);
  if (problem) throw new Error(problem);
  return resolveAuthIdentifier(name);
}

export interface ResolvedAuthIdentifier {
  email: string;
  username: string;
}

/** The auth provider uses an internal address derived from the username. */
export function resolveAuthIdentifier(rawIdentifier: string): ResolvedAuthIdentifier {
  const identifier = rawIdentifier.trim();
  if (!identifier) throw new Error('请输入用户名');

  if (!USERNAME_PATTERN.test(identifier)) {
    throw new Error('用户名需为 3–24 位字母、数字、下划线或连字符，并以字母或数字开头');
  }

  return {
    email: `${identifier.toLowerCase()}@${USERNAME_EMAIL_DOMAIN}`,
    username: identifier,
  };
}

export function isInternalUsernameEmail(email?: string | null): boolean {
  return Boolean(email?.toLowerCase().endsWith(`@${USERNAME_EMAIL_DOMAIN}`));
}

export function getPublicAccountLabel(
  email?: string | null,
  metadataUsername?: unknown,
): string {
  if (isInternalUsernameEmail(email)) {
    const account = email!.split('@')[0];
    return typeof metadataUsername === 'string' && metadataUsername.toLowerCase() === account.toLowerCase()
      ? metadataUsername : account;
  }
  if (typeof metadataUsername === 'string' && metadataUsername.trim()) {
    return metadataUsername.trim();
  }
  return '';
}
