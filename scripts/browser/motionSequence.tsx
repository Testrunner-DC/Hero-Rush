import ReactDOM from "react-dom/client";
import { LocaleProvider } from "../../src/i18n/locale";
import "../../src/index.css";
import "../../src/design/workspace.css";
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useLocale } from "../../src/i18n/locale";
import { useBattleMotion } from "../../src/hooks/useBattleFeedback";
import { playTravel } from "../../src/features/battle/presentation/cardTravel";
import { playCue, type StageMark } from "../../src/features/battle/presentation/battleMotion";
import type { BattleCue } from "../../src/features/battle/presentation/battleCues";
import { loadCardCatalogResource } from "../../src/features/cards/cardCatalogResource";
import CardImage from "../../src/components/CardImage";
import { MAIN_CARD_BACK_URL } from "../../src/components/battle-v2/BattleCardV2";
import { ImpactMark } from "../../src/components/battle-v2/ImpactMark";
import { OutcomeMarks } from "../../src/components/battle-v2/OutcomeMarks";
import { locateOutcomes, type LocatedOutcome } from "../../src/features/battle/presentation/outcomeMarks";
import { useOpeningDeal } from "../../src/components/battle-v2/useOpeningDeal";
import "../../src/components/battle-v2/arenaFeedback.css";
import "../../src/components/battle-v2/openingHand.css";
import "./motionSequence.css";

const samples = ["SD01-015-R","SD01-008-R","SD01-011-R","BP01-001-UR"];
const prints = ["SD02-007-R","SD04-014-R","SD03-010-R","SD03-001-UR","SD01-012-R"];
const times = [570, 1300, 640, 690, 600, 520, 430, 370, 630, 430, 1100];
const cues: Partial<Record<number, BattleCue>> = {
  4: { kind:"effect", seat:0, card:"lead", target:"guard", activation:"action", tint:"down" },
  5: { kind:"attack", seat:0, card:"lead", target:"guard" },
  6: { kind:"intercept", seat:1, card:"wing", target:"lead" },
  7: { kind:"hit", seat:1, card:"wing" },
  9: { kind:"attack", seat:0, card:"lead", breachZone:"rear", strike:"ranged" },
  10: { kind:"breach", seat:1, zone:"rear" },
};

function Tile({ id, print }: { id:string; print:string }) {
  return <span data-card-instance={id} data-card-id={id}>
    <span data-card-face=""><CardImage cardId={print} alt="" intent="board" /></span>
  </span>;
}

// A local sequence of projected positions. No match, commands or private events.
function Stage({ step, start, print, power }: {step:number; start:number; print:string; power?:number}) {
  const layer = useRef<HTMLDivElement>(null);
  const hand = useRef<HTMLDivElement>(null);
  const [mark, setMark] = useState<StageMark>();
  const [outcomes, setOutcomes] = useState<LocatedOutcome[]>([]);
  const opening = start === 0 || start === 1;
  useOpeningDeal(hand, 0, opening, false, start === 1);
  useLayoutEffect(() => {
    const surface = layer.current;
    const board = surface?.parentElement;
    if (!surface || !board || step < 0) return;
    if (step === 4) setOutcomes(locateOutcomes(board, [
      { seat:1, card:"guard", changes:[{kind:"power",delta:-1000}] },
    ]));
    const route = step === 2 ? ["hand","base"] : step === 3 ? ["base","vanguard"] : step === 8 ? ["flank","retreat"] : undefined;
    if (route) {
      const seat = step === 8 ? 1 : 0;
      const travel = playTravel(surface, { flights:[{
        from:{seat,area:route[0]}, to:{seat,area:route[1],id: seat ? "wing" : "lead"}, back:false, delay:0, power:step === 2 ? power : undefined,
      }], shuffles:[] }, MAIN_CARD_BACK_URL);
      const cue: BattleCue = step === 2 ? {kind:"summon",seat:0,zone:"base",card:"lead",power}
        : step === 3 ? {kind:"move",seat:0,card:"lead",fromZone:"base"} : {kind:"retreat",seat:1,zone:"flank"};
      const played = playCue(board, cue, 0, travel?.contactAt(seat, cue.card, cue.zone));
      setMark(played?.mark);
      return () => { travel?.cancel(); played?.tile?.cancel(); };
    }
    const cue = cues[step];
    if (!cue) return;
    const played = playCue(board, cue.kind === "attack" ? { ...cue, power } : cue, 0);
    setMark(played?.mark);
    return () => played?.tile?.cancel();
  }, [step,power]);
  const lead = <Tile id="lead" print={print} />;
  const wing = <Tile id="wing" print="SD02-001-UR" />;
  return <div data-arena-motion={start < 0 ? "off" : "on"} className="hra-match motion-stage" aria-hidden="true" data-step={step}>
    <article data-seat="1">
      <div data-zone="rear" />
      <div data-zone="front"><Tile id="guard" print="SD04-001-UR" /></div>
      <div data-zone="flank">{step < 8 && wing}</div>
      <div data-pile="retreat">{step >= 8 && wing}</div>
    </article>
    <article data-seat="0">
      <div data-timeline-count="" />
      <div data-zone="base">{step === 2 && lead}</div>
      <div data-zone="vanguard">{step >= 3 && lead}</div>
      <div data-pile="deck"><img src={MAIN_CARD_BACK_URL} alt="" /></div>
      <div data-hand-edge="" ref={hand}>
        {[print,...prints].map((id,i) => <span key={id}>{(i || step < 2) ?
          <span className="hra-opening-face"><Tile id={"hand"+i} print={id} /></span> : null}</span>)}
      </div>
    </article>
    <div ref={layer} className="pointer-events-none absolute inset-0">
      {mark && <ImpactMark key={mark.kind} mark={mark} onFinish={() => setMark(undefined)} />}
      {step === 4 && outcomes.length > 0 && <OutcomeMarks marks={outcomes} />}
    </div>
  </div>;
}

function MotionSequence() {
  const { t } = useLocale();
  const { motion, blocked } = useBattleMotion();
  const [print, setPrint] = useState(samples[2]);
  const [powers, setPowers] = useState(new Map<string, number>());
  useEffect(() => {
    let disposed = false;
    void loadCardCatalogResource().then(({cards}) => {
      if (disposed) return;
      const values = new Map<string, number>();
      for (const card of cards) {
        if (samples.includes(card.id) && Number(card.power) > 0) values.set(card.id, Number(card.power));
      }
      setPowers(values);
    }).catch(() => { /* A missing catalog still permits the basic motion preview. */ });
    return () => { disposed = true; };
  }, []);
  const [once, setOnce] = useState(false);
  const reduced = blocked && !once;
  const [run, setRun] = useState({ start: reduced || document.hidden ? -1 : 0, id:0 });
  const [step, setStep] = useState(run.start);
  const play = (start:number) => {
    setStep(start);
    setRun(prev => ({ start, id:prev.id + 1 }));
  };
  useEffect(() => {
    if (!blocked) setOnce(false);
    if (reduced) play(-1);
    const visibility = () => {
      if (document.hidden) {
        setOnce(false);
        play(-1);
      } else if (!reduced) play(0);
    };
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, [blocked, reduced]);
  useEffect(() => {
    if (step === times.length && once) setOnce(false);
    if (step < 0 || step >= times.length || reduced) return;
    const timer = window.setTimeout(() => setStep(step+1), times[step]);
    return () => clearTimeout(timer);
  }, [step,run.id,reduced,once]);
  const labels = [
    t("Cut & shuffle","切牌洗牌","สับไพ่"), t("Deal","逐张发牌","แจกไพ่"),
    t("Summon","号召登场","เรียกลงสนาม"), t("Base to field","战基移动","จากฐานสู่สนาม"),
    t("Activate","起动技能","ใช้สกิล"), t("Attack","进攻","โจมตี"),
    t("Intercept","拦截","สกัดกั้น"), t("Hit","命中","โจมตีโดน"),
    t("Retreat","撤退","ล่าถอย"), t("Attack","进攻","โจมตี"), t("Breach","击中破绽","โจมตีจุดอ่อน"),
  ];
  const chapters = [0,1,2,4];
  const tabs = [t("Shuffle","洗牌","สับไพ่"), t("Deal","发牌","แจกไพ่"), t("Summon & move","登场与移动","เรียกและย้าย"), t("Combat","交战","ต่อสู้")];
  return <section className="motion-demo">
    <div>
      <div className="motion-heading">
        <h1>{t("Battle animations","对战动效","แอนิเมชันการต่อสู้")}</h1>
        {powers.size > 0 && <div className="motion-samples" role="group" aria-label={t("Compare power","对比战力","เปรียบเทียบพลัง")}>
          <span>{t("Power","战力","พลัง")}</span>
          {samples.map(id => powers.has(id) && <button key={id} disabled={reduced}
            aria-pressed={print === id} onClick={() => { setPrint(id); play(2); }}>{powers.get(id)}</button>)}
        </div>}
      </div>
      <section>
        <Stage print={print} power={powers.get(print)} key={run.id} step={step} start={run.start}/>
        <b>{reduced ? t("Reduced motion is on","系统已开启减少动态效果","เปิดโหมดลดการเคลื่อนไหวอยู่")
          : labels[step] ?? (step < 0 ? t("Ready","待播放","พร้อม") : t("Complete","演示结束","จบการแสดง"))}</b>
      </section>
      <nav>{chapters.map((n,i) => <button key={n} disabled={reduced}
        aria-current={step >= n && step < (chapters[i+1] ?? times.length) ? "step" : undefined}
        onClick={() => play(n)}>{tabs[i]}</button>)}
        <button onClick={() => { setOnce(blocked); play(0); }}>
          {reduced ? t("Play once","仅播放本次","เล่นครั้งเดียว") : t("↻ Replay all","↻ 全部重播","↻ เล่นซ้ำทั้งหมด")}
        </button>
      </nav>
      {!motion && !blocked && <p>{t("Match animations are off. Previewing does not change this.", "实战动效已关闭。本次预览不会更改设置。", "ปิดแอนิเมชันในเกมอยู่ การดูตัวอย่างไม่เปลี่ยนการตั้งค่า")}</p>}
    </div>
  </section>;
}

ReactDOM.createRoot(document.getElementById("root")!).render(<LocaleProvider><MotionSequence /></LocaleProvider>);
