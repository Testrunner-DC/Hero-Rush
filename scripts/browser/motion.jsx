import React from "react";
import ReactDOM from "react-dom/client";
import "../../src/index.css";
import { useBattleMotion } from "../../src/hooks/useBattleFeedback";
import { allowBoardMotion } from "../../src/features/battle/presentation/battleMotion";
import Feedback from "../../src/components/battle-v2/ArenaFeedback.tsx";
import { LocaleProvider } from "../../src/i18n/locale";
const h = React.createElement;
const tile = (zone, id, x, y) => h("div", {"data-zone":zone, style:{position:"absolute",left:x,top:y,width:80,height:100}},
  id ? h("button", {"data-card-instance":id, style:{width:"100%",height:"100%"}}, id) : null);
function Fixture() {
  const motion = allowBoardMotion(useBattleMotion().motion);
  const [{revision, events}, set] = React.useState({revision:0, events:[]});
  window.fire = (...extra) => set(p => ({revision:p.revision+1,events:p.events.concat(extra)}));
  const side = field => ({field, hand:[], baseCards:[], baseCovered:[], retreat:[], void:[]});
  const view = { matchId:"test", revision, status:"playing", viewer:0,
    players:[side({rear:[{instanceId:"a"}]}),side({vanguard:[{instanceId:"b"}]})],
    combat:{attacker:{cardId:"a",seat:0,zone:"rear"},target:{kind:"character",cardId:"b",seat:1,zone:"vanguard"}} };
  return h("main", {"data-arena-motion":motion ? "on" : "off",style:{position:"relative",width:800,height:700,transformOrigin:"top left"}},
    h("article", {"data-seat":0},
      tile("rear","a",280,420), tile("flankLeft",null,60,340),
      h("div", {"data-timeline-count":4, style:{position:"absolute",left:650,top:500,width:120,height:48}})),
    h("article", {"data-seat":1}, tile("vanguard","b",340,180)),
    h(Feedback,{view,events,bottomSeat:0,neutral:false,motion}));
}
ReactDOM.createRoot(document.getElementById("root")).render(h(LocaleProvider, null, h(Fixture)));
