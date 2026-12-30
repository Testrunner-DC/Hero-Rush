import { describe, expect, it } from 'vitest';
import {
  getPublicAccountLabel,
  isInternalUsernameEmail,
  resolveAuthIdentifier, resolveRegistration,
} from '../utils/authIdentifier';

describe('username authentication identifier', () => {
  it('maps a username to a stable internal email identity', () => {
    expect(resolveAuthIdentifier('  Hero_Player-1 ')).toEqual({
      email: 'hero_player-1@users.hero-rush.local',
      username: 'Hero_Player-1',
    });
  });

  it('rejects email input and never shows a private email as a username', () => {
    expect(() => resolveAuthIdentifier("Someone@example.com")).toThrow("3–24");
    expect(() => resolveAuthIdentifier("hero@users.hero-rush.local")).toThrow("3–24");
    expect(getPublicAccountLabel("Someone@example.com")).toBe("");
  });

  it('rejects invalid usernames before calling the auth provider', () => {
    expect(() => resolveAuthIdentifier('ab')).toThrow('3–24');
    expect(() => resolveAuthIdentifier('玩家一号')).toThrow('3–24');
  });

  it('never exposes the internal identity address as the public label', () => {
    expect(isInternalUsernameEmail('hero@users.hero-rush.local')).toBe(true);
    expect(getPublicAccountLabel('hero@users.hero-rush.local', 'Hero')).toBe('Hero');
    expect(getPublicAccountLabel('hero@users.hero-rush.local')).toBe('hero');
  });
});

describe('registration policy', () => {
  it.each(['A01','Hero_Player-1','Abcdefghijklmnop'])('accepts %s', name => {
    expect(resolveRegistration(name).email).toBe(name.toLowerCase()+'@users.hero-rush.local');
  });
  it.each(['aa','1hero','玩家一','A_-b','Hero-','A__B','abc ',' a12','a@b.cc','Hero_123456789012','Ad_Min01','hero-rush','GM-2','Official'])('rejects %s', name => {
    expect(() => resolveRegistration(name)).toThrow();
  });
  it('keeps existing accounts usable and rejects a mismatched label', () => {
    for (const name of ['Admin','123456789012345678901234','9_a']) expect(resolveAuthIdentifier(name).username).toBe(name);
    expect(getPublicAccountLabel('hero@users.hero-rush.local','Admin')).toBe('hero');
  });
});
