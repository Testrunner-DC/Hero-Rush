import { useEffect, useRef, useState } from "react";
import { deckPublisher } from "../services/deckService";
import type { DeckEntry } from "@hero-rush/game-core/card";

// The caller keys the form by account. A delayed response for a previous
// account must not close a new form or refresh another player's list.
export function useDeckPublisher(userId: string, cards: DeckEntry[], rush: DeckEntry[], onSuccess: () => void) {
  const [publish] = useState(() => deckPublisher(userId, cards, rush));
  const [status, setStatus] = useState<"idle" | "pending" | "failed">("idle");
  const busy = useRef(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function submit(title: string, description: string) {
    if (!title.trim() || busy.current || !active.current) return;
    busy.current = true;
    setStatus("pending");
    let ok = false;
    try { ok = await publish(title.trim(), description.trim()); }
    catch { /* Keep the same command id available for explicit retry. */ }
    if (!active.current) return;
    if (ok) return onSuccess();
    busy.current = false;
    setStatus("failed");
  }
  return { submit, submitting: status === "pending", failed: status === "failed", canClose: () => !busy.current };
}
