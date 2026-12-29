import { useLocale } from "../../i18n/locale";
import { battleLabel } from "../../i18n/battle";
import { type BattleViewV2, type FieldZoneV2 } from "@hero-rush/game-core";

interface BattlePanelV2Props {
  view: BattleViewV2;
}

const zones: FieldZoneV2[] = ["vanguard", "flankLeft", "flankRight", "rear"];

export default function BattlePanelV2({ view }: BattlePanelV2Props) {
  const { t } = useLocale();
  const self = view.viewer;

  if (view.flow.kind === "BATTLE_FLANK_CHOICE" && view.activePlayer === self) {
    return (
      <aside className="px-4 py-3 text-[13px] leading-5 text-slate-800" data-ui-contract="hero-rush-v2-battle-notice-lane">
        <strong className="text-red-700">{t("Choose the first flank to attack", "选择先攻击的侧翼", "เลือกปีกที่โจมตีก่อน")}</strong>
        <p className="mt-1 text-xs text-slate-600">{t("Select a flank or drag it to a target", "点击侧翼角色，或拖到攻击目标", "เลือกปีกหรือลากไปยังเป้าหมาย")}</p>
      </aside>
    );
  }

  if ((view.flow.kind === "BATTLE_ATTACK" || view.flow.kind === "BATTLE_TARGET") && view.activePlayer === self) {
    const attackFlow = view.flow;
    const attackerZone = attackFlow.kind === "BATTLE_ATTACK"
      ? attackFlow.zone
      : zones.find((zone) => view.players[self].field[zone].some((card) => card.instanceId === attackFlow.attackerId));
    if (!attackerZone) return null;
    const attacker = view.players[self].field[attackerZone].find((card) => card.instanceId === attackFlow.attackerId);
    if (!attacker) return null;
    const legalAttack = view.legalActions.find((action) => action.type === "DECLARE_ATTACK" && action.attackerId === attacker.instanceId) as Extract<BattleViewV2["legalActions"][number], { type: "DECLARE_ATTACK" }> | undefined;
    return (
      <aside className="px-4 py-3 text-[13px] leading-5 text-slate-800" data-ui-contract="hero-rush-v2-attack-hint">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <strong className="block text-red-700">{battleLabel(attackerZone, t)} · {attackFlow.kind === "BATTLE_TARGET" ? t("Retarget", "重选目标", "เลือกเป้าหมายใหม่") : t("Attack", "攻击机会", "โจมตี")}<br />R{attacker.effectiveRange}</strong>
            <p className="mt-1 text-xs text-slate-600">{t("Select the attacker, then a target, or drag the attacker to it", "点选攻击角色后点击目标，也可直接拖到目标", "เลือกตัวโจมตีแล้วเลือกเป้าหมาย หรือลากตัวโจมตีไปยังเป้าหมาย")}<br />{legalAttack?.targets.length ?? 0} {t("valid targets", "个合法目标", "เป้าหมาย")}</p>
          </div>
        </div>
      </aside>
    );
  }

  return null;
}
