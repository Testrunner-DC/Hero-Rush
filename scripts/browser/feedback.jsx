import React from "react";
import ReactDOM from "react-dom/client";
import "../../src/index.css";
import { useBattleFeedback } from "../../src/hooks/useBattleFeedback";
import { allowBoardMotion } from "../../src/features/battle/presentation/battleMotion";
import Feedback from "../../src/components/battle-v2/ArenaFeedback.tsx";
const h = React.createElement;
function Fixture() {
  const motion = allowBoardMotion(useBattleFeedback().motion);
  const [resolved, set] = React.useState(false);
  const view = {matchId: "test", revision: Number(resolved), status: "playing", viewer: 0,
    combat: resolved ? null : {target: {seat: 1, zone: "flankLeft"}}};
  return h("main", {style:{position:"relative", width:480, height:600, transform:"scale(.7)", transformOrigin:"top left"}},
    h("article", {"data-seat":1}, h("button", {"data-zone":"flankLeft", style:{position:"absolute",left:130,top:100,width:80,height:100},
      onClick:()=>set(true)}, resolved ? "Empty" : "Target")),
    h(Feedback, {view, bottomSeat:0, neutral:false,motion, events:resolved?[{type:"CHARACTER_BATTLE_RESOLVED",targetId:"gone"}]:[]}));
}
ReactDOM.createRoot(document.getElementById("root")).render(h(Fixture));
