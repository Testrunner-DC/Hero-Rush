import CoverArt from "../components/CoverArt";
import "./heroLineup.css";

// Decorative panels share the print resolver. No rules catalog or separate language assets.
const cast = [
  ["archer", "BP01-091-MR"],
  ["iron", "BP01-001-MR"],
  ["captain", "BP01-095-GR"],
] as const;

export function HeroLineup() {
  return <div className="hra-lineup" aria-hidden="true">
    {cast.map(([name, print]) => <div className={"hra-panel hra-" + name} key={print}>
      <CoverArt cardId={print} alt="" />
    </div>)}
  </div>;
}
