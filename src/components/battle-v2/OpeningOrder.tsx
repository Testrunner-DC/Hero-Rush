import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { BattleViewV2 } from "@hero-rush/game-core";
import { useBattleFeedback } from "../../hooks/useBattleFeedback";
import { playCoinSound } from "../../features/battle/presentation/battleSound";
import { ORDER_FLIP_MS, ORDER_CHOICE_MS, type GameCommandV2Message } from "@hero-rush/protocol";
import type { SessionClock } from "../../battle-v2/onlineBattleV2Session";
import { useLocale } from "../../i18n/locale";
import "./openingOrder.css";

export function useOrderReveal(view: BattleViewV2, motion: boolean) {
  const previous = useRef(view);
  const [revealing, setRevealing] = useState(false);
  const before = previous.current;
  const started = before.matchId === view.matchId && before.flow.kind === "SETUP_ORDER" &&
    view.flow.kind === "SETUP_MULLIGAN" && view.revision > before.revision;
  // Commit the reveal before board layout effects can re-render and start an early deal.
  useLayoutEffect(() => {
    previous.current = view;
    if (started) setRevealing(true);
  }, [view, started]);
  useEffect(() => {
    if (!revealing) return;
    const timer = window.setTimeout(() => setRevealing(false), motion ? 1250 : 850);
    return () => window.clearTimeout(timer);
  }, [revealing, motion]);
  return (started || revealing) && view.flow.kind === "SETUP_MULLIGAN";
}

export default function OpeningOrder({view,clock,submit,busy,manual,motion,reveal}: {
  view: BattleViewV2; clock?: SessionClock | null; busy:boolean; manual:boolean; motion:boolean;
  submit:(command:GameCommandV2Message)=>void; reveal:boolean;
}) {
  const {t} = useLocale();
  const {sound,volume} = useBattleFeedback();
  const [start] = useState(() => performance.now());
  const [now,tick] = useState(start);
  const sent = useRef(false);
  const actor = view.flow.actor;
  const own = actor === view.viewer && view.availableActions.includes("CHOOSE_ORDER");
  const paused = !!clock && clock.running === null;
  const total = ORDER_CHOICE_MS + ORDER_FLIP_MS;
  const remaining = clock
    ? (clock.actionRemainingMs ?? total) - (paused ? 0 : Math.max(0,now-clock.receivedAt))
    : total - (now-start);
  const seconds = Math.max(0, Math.min(ORDER_CHOICE_MS / 1000, Math.ceil(remaining / 1000)));
  const tossing = !paused && remaining > ORDER_CHOICE_MS && !reveal;
  const flipping = motion && tossing;
  const [offset] = useState(() => Math.max(0,total - remaining));
  useEffect(() => {
    if (!sound || !volume || !tossing) return;
    // Discard a superseded mount before creating an audible source.
    let stop: (() => void) | undefined;
    const frame = requestAnimationFrame(() => {
      stop = playCoinSound(volume, offset + performance.now() - start);
    });
    return () => { cancelAnimationFrame(frame); stop?.(); };
  }, [tossing, sound, volume, start, offset]);
  useEffect(() => {
    if (reveal || paused) return;
    const interval = window.setInterval(() => tick(performance.now()),100);
    return () => window.clearInterval(interval);
  }, [paused, reveal]);
  useEffect(() => {
    if (clock || reveal || !own || busy || seconds || sent.current) return;
    sent.current = true;
    submit({type:"CHOOSE_ORDER",order:"first"});
  }, [seconds, clock, reveal, own, busy, submit]);
  const name = view.players[actor].name;
  const title = reveal
    ? manual ? view.players[view.firstPlayer].name + t(" goes first"," 先攻"," เล่นก่อน")
      : view.firstPlayer === view.viewer ? t("You go first","你是先攻","คุณเล่นก่อน") : t("You go second","你是后攻","คุณเล่นทีหลัง")
    : tossing ? t("Coin toss","决定先后手","โยนเหรียญ")
      : own && !manual ? t("Your choice","你获得了选择权","คุณได้เลือก")
        : name + t(" chooses"," 获得选择权"," ได้เลือก");
  return <section className="hra-toss" data-reveal={reveal || undefined} data-flip={flipping || undefined} data-tossing={tossing || undefined}
    data-animate={motion || undefined} aria-label={t("Turn order","先后手","ลำดับเล่น")}>
    <div className="hra-coin-stage" aria-hidden="true" style={{
      animationDuration: ORDER_FLIP_MS+"ms", animationDelay: -offset+"ms",
    }}>
      <div className="hra-coin" data-reverse={actor === 1 || undefined}>
        <div className="hra-coin-face" data-face="logo"><img src="/hra.svg" alt="" /></div>
        <div className="hra-coin-face hra-coin-reverse" data-face="star">
          <svg viewBox="0 0 100 100"><path d="M50 2 62 36 98 37 69 59 80 94 50 73 20 94 31 59 2 37 38 36Z" /></svg>
        </div>
      </div>
    </div>
    <div className="hra-toss-band">
      <h2 role="status">{title}</h2>
      {!reveal && !tossing && <>
        {own && <div className="hra-toss-choices">
          {(["first","second"] as const).map(order => <button key={order} type="button"
            data-choose-order={order} disabled={busy || paused || !seconds}
            onClick={() => submit({type:"CHOOSE_ORDER",order})}>
            {order === "first" ? t("Go first","先攻","เล่นก่อน") : t("Go second","后攻","เล่นทีหลัง")}
          </button>)}
        </div>}
        <p>{paused ? t("Waiting for reconnect","等待重新连接","รอการเชื่อมต่อ")
          : <><b>{seconds}s</b> · {own ? t("Defaults to first","超时默认先攻","หมดเวลาเล่นก่อน")
            : t("Waiting for opponent","等待对方选择","รอคู่แข่งเลือก")}</>}</p>
      </>}
    </div>
  </section>;
}
