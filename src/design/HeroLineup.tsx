import { useState } from "react";
import CardImage from "../components/CardImage";
import "./heroLineup.css";

// Decorative panels share the print resolver. No rules catalog or separate language assets.
const cast = [
  ["widow", "BP01-002-MR"],
  ["iron", "BP01-001-MR"],
  ["thor", "BP01-003-MR"],
] as const;

export function HeroLineup() {
  // Freeze the resolution for this mount so rotating a phone does not fetch twice.
  const [intent] = useState<"detail" | "board">(() => typeof window !== "undefined" && window.innerWidth >= 721 ? "detail" : "board");
  return <div className="hra-lineup" aria-hidden="true">
    {cast.map(([name, print]) => <div className={"hra-panel hra-" + name} key={print}>
      <CardImage cardId={print} intent={intent} alt="" loading="eager" draggable={false} />
    </div>)}
  </div>;
}
