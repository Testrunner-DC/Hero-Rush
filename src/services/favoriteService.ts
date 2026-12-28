import { loadClient } from '../transport/supabase/access';
import type { FavoriteRow } from '../types/database';
import { createPlatformCommandId, executePlatformCommandV1 } from '../transport/supabase/platformCommand';
import { coordinateReadV1 } from '../transport/readCoordinator';

/** Fetch all favorites for a user */
export async function fetchFavorites(userId: string) {
  return coordinateReadV1(`favorites:${userId}`, async () => {
    const supabase = await loadClient();
    const { data, error } = await supabase
    .from('favorites')
    .select('*')
    .eq('user_id', userId);
    return { data: data as FavoriteRow[] | null, error };
  });
}

/** Add a deck to user's favorites */
export async function addFavorite(userId: string, deckId: string, commandId = createPlatformCommandId()) {
  return executePlatformCommandV1<FavoriteRow, Record<string, unknown>>({
    commandId, scope: `favorite:${deckId}`, kind: 'favorite.set', expectedVersion: null,
    payload: { deckId, favorite: true, requestedBy: userId },
  });
}

/** Remove a deck from user's favorites */
export async function removeFavorite(userId: string, deckId: string, commandId = createPlatformCommandId()) {
  const result = await executePlatformCommandV1<{ favorite: boolean }, Record<string, unknown>>({
    commandId, scope: `favorite:${deckId}`, kind: 'favorite.set', expectedVersion: null,
    payload: { deckId, favorite: false, requestedBy: userId },
  });
  return { error: result.error };
}

/** Check if a deck is favorited by the user */
export async function isFavorited(userId: string, deckId: string): Promise<boolean> {
  return coordinateReadV1(`favorite:${userId}:${deckId}`, async () => {
    const supabase = await loadClient();
    const { data, error } = await supabase
    .from('favorites')
    .select('id')
    .eq('user_id', userId)
    .eq('deck_id', deckId)
    .maybeSingle();
    return !error && !!data;
  });
}
