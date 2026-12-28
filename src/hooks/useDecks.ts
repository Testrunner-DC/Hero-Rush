import { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "./useAuth";
import * as deckService from "../services/deckService";
import type { DeckRow } from "../types/database";

type Library = { owner: string | null; decks: DeckRow[]; loading: boolean; error?: string };

export function usePublishedDeck(id: string | null) {
  const [state, setState] = useState<{ id: string; row?: Awaited<ReturnType<typeof deckService.fetchPublishedDeck>>; failed?: true }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!id) return;
    let active = true;
    deckService.fetchPublishedDeck(id).then(row => { if (active) setState({ id, row }); }, () => {
      if (active) setState({ id, failed: true });
    });
    return () => { active = false; };
  }, [id, attempt]);
  return { state: state?.id === id ? state : undefined, retry: () => { setState(undefined); setAttempt(current => current + 1); } };
}

// Public lists and private profile lists have different owners and lifetimes.
// Neither is required to edit a local deck or submit a publication.
export function useDecks(scope: "published" | "mine") {
  const { user } = useAuth();
  const owner = scope === "published" ? "public" : user?.id ?? null;
  const [library, setLibrary] = useState<Library>({ owner: null, decks: [], loading: false });
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion(v => v + 1), []);
  const sequence = useRef(0);

  useEffect(() => {
    const current = ++sequence.current;
    if (!owner) {
      setLibrary({ owner, decks: [], loading: false });
      return;
    }
    setLibrary(previous => ({ owner, decks: previous.owner === owner ? previous.decks : [], loading: true }));
    async function load() {
      try {
        const result = scope === "published" ? await deckService.fetchPublishedDecks() : await deckService.fetchMyDecks(owner!);
        if (result.error) throw result.error;
        if (current === sequence.current) setLibrary({ owner, decks: result.data ?? [], loading: false });
      } catch (error) {
        if (current === sequence.current) setLibrary(previous => ({ ...previous, loading: false, error: String(error) }));
      }
    }
    void load();
    return () => { sequence.current++; };
  }, [owner, scope, version]);

  const decks = owner && library.owner === owner ? library.decks : [];
  const deleteDeck = async (id: string) => {
    const row = decks.find(deck => deck.id === id);
    if (scope !== "mine" || !row || row.user_id !== owner || row.version === undefined) return false;
    const current = sequence.current;
    const { error } = await deckService.deleteDeck(id, row.version);
    if (current === sequence.current) {
      if (error) setLibrary(previous => ({ ...previous, error: error.message }));
      else refresh();
    }
    return !error;
  };
  return { decks, deleteDeck, refresh, isLoading: !!owner && (library.owner !== owner || library.loading),
    error: library.owner === owner ? library.error : undefined };
}
