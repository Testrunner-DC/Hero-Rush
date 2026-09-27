import { supabase } from '../transport/supabase/client';
import type { DeckRow } from '../types/database';
import type { DeckEntry } from '../types/card';
import { createPlatformCommandId, executePlatformCommandV1 } from '../transport/supabase/platformCommand';
import { coordinateReadV1 } from '../transport/readCoordinator';

/** Fetch all published decks with author info */
export async function fetchPublishedDecks() {
  return coordinateReadV1('decks:published', async () => {
    const { data, error } = await supabase
    .from('decks')
    .select('*, users!decks_user_id_fkey(nickname, avatar_url)')
    .eq('is_published', true)
    .order('created_at', { ascending: false });
    return { data, error };
  });
}

/** Fetch decks owned by a specific user */
export async function fetchMyDecks(userId: string) {
  return coordinateReadV1(`decks:mine:${userId}`, async () => {
    const { data, error } = await supabase
    .from('decks')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });
    return { data: data as DeckRow[] | null, error };
  });
}

/** Create a new deck in the database */
export async function createDeck(
  userId: string,
  title: string,
  description: string,
  cards: DeckEntry[],
  isPublished: boolean = false,
  commandId = createPlatformCommandId(),
) {
  return executePlatformCommandV1<DeckRow, Record<string, unknown>>({
    commandId,
    scope: `decks:${userId}`,
    kind: 'deck.create',
    expectedVersion: null,
    payload: { title, description, cardsJson: JSON.stringify(cards), isPublished },
  });
}

/** Delete a deck by ID */
export async function deleteDeck(deckId: string, expectedVersion: number, commandId = createPlatformCommandId()) {
  const result = await executePlatformCommandV1<{ deleted: boolean }, Record<string, unknown>>({
    commandId,
    scope: `deck:${deckId}`,
    kind: 'deck.delete',
    expectedVersion,
    payload: { deckId },
  });
  return { error: result.error };
}
