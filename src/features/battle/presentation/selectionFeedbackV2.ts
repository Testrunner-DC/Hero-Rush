import type { BattleViewV2 } from "@hero-rush/game-core";
import type { Translate } from "../../../i18n/locale";

// A paired highlight is a hint, never a filter on selectable cards. Picking
// a different first card can still start a new pair.
export function companionChoices(view: Pick<BattleViewV2, "pendingDecision" | "decisionCards">, selected: ReadonlySet<string>) {
  const decision = view.pendingDecision;
  if (decision?.kind !== "EFFECT_TARGETS" || selected.size !== 1) return;
  const [first] = selected;
  const source = view.decisionCards.find(card => card.instanceId === first);
  if (!source || !decision.choices.includes(first)) return;
  if (source.partnerChoices) return new Set(source.partnerChoices.filter(id => decision.choices.includes(id)));
  if (!source.placementOptions) return;
  const partners = new Set<string>();
  for (const card of view.decisionCards) for (const option of card.placementOptions ?? []) {
    if (!option.includes(first)) continue;
    for (const id of option.slice(0, -1)) if (id !== first && decision.choices.includes(id)) partners.add(id);
  }
  return partners.size ? partners : undefined;
}

export function paymentHint(remaining: number, t: Translate) {
  if (remaining === 0) return t("Exact cost. Confirm retreat.", "费用正好，可以确认撤退。", "จ่ายครบแล้ว ยืนยันถอยทัพได้");
  if (remaining < 0) return t(`Over by ${-remaining}. Deselect a card.`, `超出 ${-remaining} 级，请取消部分选择。`, `เกิน ${-remaining} เลเวล ยกเลิกการเลือกบางใบ`);
  return t(remaining === 1 ? "Need 1 more level." : `Need ${remaining} more levels.`, `还需支付 ${remaining} 级。`, `ขาดอีก ${remaining} เลเวล`);
}

export function unavailableHint(view: BattleViewV2, id: string, selectable: ReadonlySet<string>, t: Translate) {
  if (selectable.has(id) || view.status !== "playing") return;
  if (view.pendingDecision) {
    switch (view.pendingDecision.kind) {
      case "SUMMON_PAYMENT": return t("This card cannot pay for this call.", "此卡不能用于本次号召支付。", "ใช้การ์ดนี้จ่ายค่าเรียกครั้งนี้ไม่ได้");
      case "SUMMON_DESTINATION": return t("Choose a highlighted position.", "请选择高亮位置。", "เลือกตำแหน่งที่ไฮไลต์");
      case "EFFECT_TARGETS": return t("This card is not a target for this effect.", "此卡不在本次效果的可选目标中。", "การ์ดนี้ไม่ใช่เป้าหมายของเอฟเฟกต์นี้");
      default: return;
    }
  }
  if (view.flow.kind === "BATTLE_RESPONSE" || view.flow.kind === "TURN_RESPONSE") {
    return view.flow.priority === view.viewer
      ? t("This card has no available counter.", "此卡当前没有可用的应对。", "การ์ดนี้โต้กลับไม่ได้ในขณะนี้")
      : t("Waiting for your opponent to respond.", "等待对方应对。", "รอฝ่ายตรงข้ามโต้กลับ");
  }
  if (view.legalActions.some(action => action.type === "DECLARE_ATTACK"))
    return t("This card cannot be targeted by this attack.", "本次攻击无法指定此卡。", "การโจมตีนี้เลือกการ์ดนี้เป็นเป้าหมายไม่ได้");
  if (view.flow.kind === "ACTION" && view.activePlayer === view.viewer && view.players[view.viewer].hand.some(card => card.instanceId === id)) {
    const usage = view.actionUsage;
    if (usage && usage.summonsUsed >= usage.summonLimit && usage.baseDeploymentsUsed >= usage.baseDeploymentLimit)
      return t("No calls or deployments left.", "本回合号召和基地部署次数均已用完。", "ใช้สิทธิ์เรียกและวางฐานหมดแล้ว");
    if (usage && usage.summonsUsed >= usage.summonLimit)
      return t("No calls left. Deployment unavailable.", "本回合号召次数已用完，此卡也无法基地部署。", "ใช้สิทธิ์เรียกหมดแล้ว และวางฐานไม่ได้");
    return t("No action available for this card now.", "此卡当前没有可用操作。", "ยังใช้การ์ดนี้ไม่ได้ในขณะนี้");
  }
}
