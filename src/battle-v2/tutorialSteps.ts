import type { BattleViewV2 } from "@hero-rush/game-core";
import type { Translate } from "../i18n/locale";
import type { Puzzle } from "./puzzles";

type Topic = Puzzle["id"];

type Focus = "hand"|"base"|"front"|"flank"|"enemy"|"control";
const cue = (focus:Focus,label:string,text:string)=>({focus,label,text});

export function tutorialSteps(id: Topic, t: Translate) {
  const pickHand = cue("hand", t("Hand","手牌","มือ"), t("Select the card in your hand.", "点选下方手牌。", "เลือกการ์ดในมือฝ่ายล่าง"));
  const front = cue("front", t("Vanguard","先锋","แนวหน้า"), t("Choose your vanguard slot.", "点我方先锋区。", "แตะช่องแนวหน้าของคุณ"));
  const target = cue("control", t("Confirm target","确认目标","ยืนยันเป้าหมาย"), t("Confirm your vanguard as the host.", "确认高亮的先锋为结附目标。", "ยืนยันตัวแนวหน้าที่ไฮไลต์เป็นเป้าหมาย"));
  switch (id) {
    case "opening": return [
      cue("hand", t("Pick a card","选牌","เลือกการ์ด"), t("Select one or more cards to replace.", "选一张或多张想换掉的起手牌。", "เลือกการ์ดเริ่มต้นอย่างน้อยหนึ่งใบ")),
      cue("control", t("Redraw","调度","เปลี่ยน"), t("Check the count, then confirm the redraw.", "核对数量，点「调度」补回等量的牌。", "ตรวจจำนวนแล้วกดเปลี่ยนเพื่อจั่วคืนเท่ากัน")),
    ];
    case "deploy": return [pickHand, cue("control", t("Deploy","基地部署","วางฐาน"), t("Choose Deploy. The card goes face down and you draw one.", "点「基地部署」，盖放后自动抽 1 张。", "กดวางฐาน การ์ดจะคว่ำแล้วจั่ว 1 ใบ"))];
    case "call": return [pickHand, cue("front", t("Vanguard","先锋","แนวหน้า"), t("Call directly by tapping your empty vanguard.", "点我方空置的先锋区，直接号召。", "แตะช่องแนวหน้าว่างเพื่อเรียกตัวละคร"))];
    case "move": return [
      cue("base", t("Base","基地","ฐาน"), t("Select the face-up character in your base.", "点选我方基地的正面角色。", "เลือกตัวละครหงายในฐานของคุณ")),
      cue("front", t("Vanguard","先锋","แนวหน้า"), t("Tap any highlighted battle slot to move.", "点任一高亮战区，完成移动。", "แตะช่องสนามที่ไฮไลต์เพื่อย้าย")),
    ];
    case "attach": return [
      cue("hand", t("⚡ Hand","⚡ 手牌","⚡ มือ"), t("Tap the lightning icon on the hand card.", "点手牌上的闪电图标。", "แตะสายฟ้าบนการ์ดในมือ")),
      cue("control", t("Activate","发动效果","ใช้งาน"), t("Check the active effect and activate it.", "核对手牌效果，点「发动效果」。", "ตรวจเอฟเฟกต์แล้วกดใช้งาน")), target,
    ];
    case "layout": return [
      cue("flank", t("Left flank","左侧翼","ปีกซ้าย"), t("Select your flank character.", "选中侧翼角色。", "เลือกตัวละครปีก")), front,
      cue("control", t("Confirm","确认阵型","ยืนยันตำแหน่ง"), t("Confirm formation. This uses no move.", "点「确认阵型」，不消耗移动次数。", "ยืนยันตำแหน่งโดยไม่เสียสิทธิ์ย้าย")),
    ];
    case "response":
    case "breach": return [
      cue("control", t("Keep formation","保持阵型","คงตำแหน่ง"), t("Keep your attacker in the vanguard.", "让角色留在先锋，点「保持阵型」。", "คงตำแหน่งผู้โจมตีไว้ที่แนวหน้า")),
      cue("front", t("Vanguard","先锋","แนวหน้า"), t("Select your vanguard to attack.", "点选我方先锋，准备攻击。", "เลือกแนวหน้าของคุณเพื่อโจมตี")),
      cue("enemy", t("Breach","破绽","ช่องโหว่"), t("Attack the empty enemy vanguard.", "点敌方先锋的空位，攻击破绽。", "โจมตีช่องว่างแนวหน้าฝ่ายตรงข้าม")),
      cue("control", t("Pass · top","上方跳过","ฝ่ายบนผ่าน"), t("Defender first. Pass for the top seat.", "防守方先应对。替上方跳过。", "ฝ่ายรับเริ่มก่อน กดผ่านให้ฝ่ายบน")),
      ...(id === "breach" ? [
        cue("control", t("Pass · bottom","下方跳过","ฝ่ายล่างผ่าน"), t("Pass as the attacker to score the ninth point.", "下方也跳过，攻破拿到第 9 分。", "ฝ่ายล่างผ่านด้วยเพื่อรับแต้มที่ 9")),
      ] : [
        cue("base", t("⚡ Base","⚡ 基地","⚡ ฐาน"), t("Tap the lightning icon in your base.", "轮到下方，点基地角色的闪电。", "ถึงฝ่ายล่าง แตะสายฟ้าในฐาน")),
        cue("control", t("Activate","发动效果","ใช้งาน"), t("Activate the counter effect.", "点「发动效果」进行应对。", "ใช้เอฟเฟกต์ตอบโต้")), target,
      ]),
    ];
  }
}

// Coaching follows the current projection and the local selection draft. It never submits a command.
export function exerciseHint(id: Topic, view: Pick<BattleViewV2,"flow"|"pendingDecision"|"legalActions"|"viewer">,
  selected: ReadonlySet<string>, front: string | null, activating: boolean) {
  const hint = (index: number, cards: string[] = []) => ({index,cards});
  const {flow, legalActions, pendingDecision} = view;
  if (id === "opening") return pendingDecision?.kind === "MULLIGAN" && view.viewer === 0 ? hint(selected.size ? 1 : 0) : null;
  if (id === "attach" || id === "response") {
    const start = id === "attach" ? 0 : 4;
    if (pendingDecision?.kind === "EFFECT_TARGETS") return hint(start + 2);
    if (activating) return hint(start + 1);
    if (id === "attach" || flow.kind === "BATTLE_RESPONSE" && flow.priority === 0) {
      const effect = legalActions.find(a=>a.type==="ACTIVATE_EFFECT");
      return effect ? hint(start,[effect.sourceCardId]) : null;
    }
  }
  if (pendingDecision || view.viewer !== 0 && flow.kind !== "BATTLE_RESPONSE") return null;
  if (id === "layout") return flow.kind === "BATTLE_ADJUST" ? hint(front ? 2 : selected.size ? 1 : 0) : null;
  if (id === "response" || id === "breach") {
    if (flow.kind === "BATTLE_ADJUST") return hint(0);
    if (flow.kind === "BATTLE_RESPONSE") return hint(flow.priority === 1 ? 3 : 4);
    const attack = legalActions.find(a=>a.type==="DECLARE_ATTACK");
    return attack ? hint(selected.has(attack.attackerId) ? 2 : 1,[attack.attackerId]) : null;
  }
  const available = legalActions.flatMap(a => (id==="deploy" && a.type==="DEPLOY_BASE"
    || id==="call" && a.type==="SUMMON_CHARACTER" || id==="move" && a.type==="MOVE_BATTLE_BASE") ? [a.cardId] : []);
  return available.length ? hint(available.some(card=>selected.has(card)) ? 1 : 0,available) : null;
}
