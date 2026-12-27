import type { BattleViewV2 } from "@hero-rush/game-core";
import type { Translate } from "../../../i18n/locale";

// Read only the current projection. A rewind, seat change or payment can
// invalidate a previous recommendation without changing the turn number.
export function practiceGuide(view: Pick<BattleViewV2,
  "status" | "pendingDecision" | "availableActions" | "legalActions" | "flow">, selected: ReadonlySet<string>) {
  if (view.status === "finished") return null;
  const { availableActions: commands, legalActions: actions, pendingDecision: decision } = view;
  const hint = (step: keyof typeof steps, cards: string[] = []) => ({ step, cards });
  if (decision) {
    if (decision.kind === "MULLIGAN" && commands.includes("SUBMIT_MULLIGAN")) {
      return hint(selected.size ? "replace" : "keep");
    }
    // Other decisions already have dedicated prompts. Never suggest an
    // action from the underlying phase while a decision owns the controls.
    return null;
  }
  const id = selected.size === 1 ? [...selected][0] : null;
  if (view.flow.kind === "ACTION") {
    const deploy = actions.flatMap(a => a.type === "DEPLOY_BASE" ? [a.cardId] : []);
    const calls = actions.filter(a => a.type === "SUMMON_CHARACTER");
    if (id) {
      const call = calls.find(a => a.cardId === id);
      if (deploy.includes(id)) return hint(call ? "either" : "deploy");
      if (call) return hint(call.requiresPayment ? "pay" : "place");
      if (actions.some(a => a.type === "MOVE_BATTLE_BASE" && a.cardId === id)) return hint("move");
      if (actions.some(a => a.type === "ACTIVATE_EFFECT" && a.sourceCardId === id)) return hint("activate");
    }
    if (deploy.length) return hint("chooseBase", deploy);
    if (calls.length) return hint("chooseCall", calls.map(a => a.cardId));
    return commands.includes("END_ACTION_PHASE") ? hint("end") : null;
  }
  if (commands.includes("SUBMIT_BATTLE_LAYOUT")) return hint(id ? "swap" : "layout");
  if (commands.includes("CHOOSE_FLANK_ATTACKER")) return hint("flank");
  if (commands.includes("PASS_PRIORITY")) {
    const sources = actions.flatMap(a => a.type === "SUMMON_CHARACTER" ? [a.cardId]
      : a.type === "ACTIVATE_EFFECT" || a.type === "ACTIVATE_KEYWORD" ? [a.sourceCardId] : []);
    return sources.length ? hint("respond", sources) : hint("pass");
  }
  const attack = actions.find(a => a.type === "DECLARE_ATTACK");
  if (attack?.targets.length) return hint("target", attack.targets.flatMap(target => target.kind === "character" ? [target.cardId] : []));
  return commands.includes("PASS_ATTACK_OPPORTUNITY") ? hint("skip") : null;
}

const steps = {
  keep: ["Try Keep hand. You control both players.", "试试“不调度”。这局由你依次操作双方。", "ลองเก็บมือเดิม คุณเล่นสลับกันทั้งสองฝ่าย"],
  replace: ["Replace the selected cards or tap them again to keep them.", "确认调度可换掉选中的牌，再点一次可取消选择。", "เปลี่ยนการ์ดที่เลือก หรือแตะอีกครั้งเพื่อเก็บไว้"],
  chooseBase: ["Pick a marked hand card to deploy face down.", "选一张标记的手牌，试着把它盖放到基地。", "เลือกการ์ดในมือที่มีเครื่องหมายเพื่อวางคว่ำที่ฐาน"],
  either: ["Deploy face down or use Call to play this card face up.", "点“基地部署”盖放，或选“号召”明置这张牌。", "วางฐานเพื่อคว่ำการ์ด หรือเรียกเพื่อลงการ์ดหงาย"],
  deploy: ["Tap Deploy to put this card face down in the base.", "点“基地部署”，将这张牌盖放到基地。", "แตะวางฐานเพื่อวางการ์ดนี้คว่ำที่ฐาน"],
  chooseCall: ["Pick a marked hand card to try a call.", "选一张标记的手牌，试试号召。", "เลือกการ์ดในมือที่มีเครื่องหมายเพื่อลองเรียก"],
  pay: ["Tap Call to review the payment choices.", "点“号召”查看可选的支付方式。", "แตะเรียกเพื่อดูตัวเลือกการจ่าย"],
  place: ["Tap a highlighted position to place the card.", "点亮起的位置放置这张牌。", "แตะตำแหน่งที่ไฮไลต์เพื่อวางการ์ด"],
  move: ["Choose a highlighted destination or deselect the card.", "点亮起的位置移动，或取消选择。", "เลือกตำแหน่งที่ไฮไลต์หรือยกเลิกการเลือก"],
  activate: ["Review the card before activating its effect.", "先查看卡牌详情，再决定是否起动效果。", "ดูรายละเอียดการ์ดก่อนเลือกใช้เอฟเฟกต์"],
  end: ["Ready? End the action phase to continue.", "操作完毕后，点“结束行动阶段”继续。", "เมื่อพร้อมให้กดจบช่วงแอ็กชัน"],
  layout: ["Select a character to reposition it, or confirm the layout.", "点选角色可调整站位，准备好后确认布局。", "เลือกตัวละครเพื่อจัดตำแหน่ง หรือยืนยันการจัดวาง"],
  swap: ["Tap another slot to move or swap.", "点另一个战区移动或交换位置。", "แตะอีกช่องเพื่อย้ายหรือสลับตำแหน่ง"],
  flank: ["Choose which flank goes first.", "选择先攻击的侧翼。", "เลือกปีกที่โจมตีก่อน"],
  target: ["Tap an available target to attack.", "点击可选目标发起攻击。", "แตะเป้าหมายที่เลือกได้เพื่อโจมตี"],
  skip: ["No target available. Skip this attack.", "没有可选目标，点“放弃攻击机会”。", "ไม่มีเป้าหมาย ให้ข้ามการโจมตี"],
  respond: ["Review your response options or pass.", "查看可用的应对，也可以跳过。", "ดูตัวเลือกโต้กลับหรือกดผ่าน"],
  pass: ["No response available. Tap Pass.", "没有可用应对，点“否，跳过应对”。", "ไม่มีตัวเลือกโต้กลับ ให้กดผ่าน"],
} as const;

export function practiceText(step: keyof typeof steps, t: Translate) {
  const [en, zh, th] = steps[step];
  return t(en, zh, th);
}
