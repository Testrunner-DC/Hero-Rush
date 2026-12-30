import CoverArt from "../components/CoverArt";
import "./duelArt.css";

export function DuelArt({tournament=false}:{tournament?:boolean}) {
  return <div className="hra-duel" data-tournament={tournament||undefined} aria-hidden="true">
    <div><CoverArt cardId={tournament?"BP01-003-MR":"BP01-031-MR"} alt="" /></div>
    <div><CoverArt cardId={tournament?"BP01-004-GR":"SD03-001-UR"} alt="" /></div>
    <b>VS</b>
  </div>;
}
