import { loadClient } from '../transport/supabase/access';
import type { DeckRow } from '../types/database';
import type { DeckEntry } from "@hero-rush/game-core/card";
import { createPlatformCommandId, executePlatformCommandV1 } from '../transport/supabase/platformCommand';
import { coordinateReadV1 } from '../transport/readCoordinator';

const withAuthor = '*, users!decks_user_id_fkey(nickname, avatar_url)';

/** Fetch all published decks with author info */
export async function fetchPublishedDecks() {
  return coordinateReadV1('decks:published', async () => {
    const supabase = await loadClient();
    const { data, error } = await supabase
    .from('decks')
    .select(withAuthor)
    .eq('is_published', true)
    .order('created_at', { ascending: false });
    return { data, error };
  });
}

export function fetchPublishedDeck(id: string) {
  return coordinateReadV1(`decks:published:${id}`, async () => {
    const supabase = await loadClient();
    const { data, error } = await supabase.from('decks').select(withAuthor)
      .eq('id', id).eq('is_published', true).maybeSingle();
    if (error) throw error;
    return data;
  });
}

/** Fetch decks owned by a specific user */
export async function fetchMyDecks(userId: string) {
  return coordinateReadV1(`decks:mine:${userId}`, async () => {
    const supabase = await loadClient();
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

// One instance per dialog. Retry an unchanged submission with its original
// command id. A title, description or card change starts a new request.
export function deckPublisher(userId: string, main: DeckEntry[], rush: DeckEntry[] = []) {
  // One ordered list, split by catalog card type when reading the row.
  const cards = [...main, ...rush];
  const count = rush.reduce((n,e) => n + e.count, 0);
  let last: { payload: string; id: string } | undefined;
  let pending: Promise<boolean> | undefined;
  return (title: string, description: string): Promise<boolean> => {
    if (pending) return pending;
    if (rush.length && (count !== 9 || rush.some(e => !Number.isInteger(e.count) || e.count < 1))) return Promise.resolve(false);
    const payload = JSON.stringify([title, description, cards]);
    if (last?.payload !== payload) last = { payload, id: createPlatformCommandId() };
    pending = createDeck(userId, title, description, cards, true, last.id)
      .then(result => !result.error && !!result.data)
      .finally(() => { pending = undefined; });
    return pending;
  };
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
