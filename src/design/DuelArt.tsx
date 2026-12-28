import CoverArt from "../components/CoverArt";
import "./duelArt.css";

export function DuelArt() {
  return <div className="hra-duel" aria-hidden="true">
    <div><CoverArt cardId="BP01-031-MR" alt="" /></div>
    <div><CoverArt cardId="SD03-001-UR" alt="" /></div>
    <b>VS</b>
  </div>;
}
