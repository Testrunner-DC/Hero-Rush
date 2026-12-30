import { useEffect, useState } from "react";
import { social } from "../services/social";

export function useSocialUnread(actor?: string) {
  const [count, setCount] = useState(0);
  useEffect(() => {
    if (!actor) return;
    let seq = 0;
    const poll = async () => {
      const request = ++seq;
      try {
        const result = await social(actor, { action: "ping" });
        if (request === seq) setCount(result.count ?? 0);
      } catch { /* Keep the last known count until reconnect. */ }
    };
    void poll();
    const timer = window.setInterval(poll, 20000);
    window.addEventListener("hra:social-changed", poll);
    return () => {
      seq++;
      window.clearInterval(timer);
      window.removeEventListener("hra:social-changed", poll);
    };
  }, [actor]);
  return count;
}
