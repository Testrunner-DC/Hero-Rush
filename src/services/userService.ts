import { loadClient } from '../transport/supabase/access';
import type { UserRow } from '../types/database';
import { createPlatformCommandId, executePlatformCommandV1 } from '../transport/supabase/platformCommand';
import { coordinateReadV1 } from '../transport/readCoordinator';

/** Fetch profile for a given user ID */
export async function getProfile(userId: string): Promise<UserRow | null> {
  return coordinateReadV1(`profile:${userId}`, async () => {
    const supabase = await loadClient();
    const { data, error } = await supabase
    .from('users')
    .select('*')
    .eq('id', userId)
    .single();
    if (error) return null;
    return data as UserRow;
  });
}

/** Update nickname and/or bio for a user */
export async function updateProfile(
  userId: string,
  updates: Partial<Pick<UserRow, 'nickname' | 'bio'>>,
  expectedVersion: number,
  commandId = createPlatformCommandId(),
): Promise<{ data: UserRow | null; error: Error | null }> {
  return executePlatformCommandV1<UserRow, Record<string, unknown>>({
    commandId, scope: `profile:${userId}`, kind: 'profile.update', expectedVersion,
    payload: updates,
  });
}

/** Upload an avatar image to Supabase Storage and update the profile */
export async function uploadAvatar(userId: string, file: File, expectedVersion: number): Promise<string> {
  const ext = file.name.split('.').pop() || 'png';
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const contentHash = [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, '0')).join('');
  const path = `${userId}/${contentHash}.${ext.toLowerCase()}`;

  const supabase = await loadClient();
  const { error: uploadError } = await supabase.storage
    .from('avatars')
    .upload(path, file, { upsert: false });
  if (uploadError && !/already exists|duplicate/i.test(uploadError.message)) throw uploadError;

  const publicUrl = supabase.storage
    .from('avatars')
    .getPublicUrl(path).data.publicUrl;

  const { error } = await executePlatformCommandV1<UserRow, Record<string, unknown>>({
    commandId: createPlatformCommandId(),
    scope: `profile:${userId}`,
    kind: 'avatar.publish',
    expectedVersion,
    payload: { avatarUrl: publicUrl, assetContentHash: contentHash },
  });
  if (error) throw error;

  return publicUrl;
}
