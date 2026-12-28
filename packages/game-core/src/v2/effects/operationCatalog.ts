import type { AtomicOperationKindV2 } from "../model";

export interface AtomicOperationDescriptorV2 {
  kind: AtomicOperationKindV2;
  label: string;
  category: "卡牌移动" | "数值" | "区域" | "附着" | "能力";
  description: string;
  stateCheckAfter: true;
}

export const ATOMIC_OPERATION_CATALOG_V2: readonly AtomicOperationDescriptorV2[] = [
  { kind: "DRAW", label: "抽牌", category: "卡牌移动", description: "从主卡组顶移动指定数量卡牌到手牌。", stateCheckAfter: true },
  { kind: "DISCARD", label: "舍弃卡牌", category: "卡牌移动", description: "把指定手牌或牌库卡牌移动到拥有者撤退区。", stateCheckAfter: true },
  { kind: "DISCARD_DECK_TOP", label: "舍弃牌库顶", category: "卡牌移动", description: "按顺序把主卡组顶指定数量卡牌移动到撤退区。", stateCheckAfter: true },
  { kind: "BANISH_DECK_TOP", label: "裁剪卡组顶", category: "卡牌移动", description: "按顺序把主卡组顶指定数量卡牌移动到虚空区。", stateCheckAfter: true },
  { kind: "REVEAL_RANDOM_HAND", label: "随机展示手牌", category: "卡牌移动", description: "使用对局确定性随机状态，从指定玩家手牌中随机展示指定数量卡牌。", stateCheckAfter: true },
  { kind: "RETREAT_RANDOM_BASE_COVERED", label: "随机撤退基地盖卡", category: "卡牌移动", description: "使用对局确定性随机状态，从指定玩家基地盖卡中随机撤退 1 张。", stateCheckAfter: true },
  { kind: "COVER_RANDOM_HAND", label: "随机盖放手牌", category: "卡牌移动", description: "使用对局确定性随机状态，从指定玩家手牌中随机选择 1 张盖放进其基地。", stateCheckAfter: true },
  { kind: "RETREAT", label: "撤退", category: "卡牌移动", description: "将角色及其结附链移动到拥有者撤退区。", stateCheckAfter: true },
  { kind: "BANISH", label: "裁剪", category: "卡牌移动", description: "把指定卡牌移动到拥有者虚空区；宿主的结附卡按规则进入撤退区。", stateCheckAfter: true },
  { kind: "MOVE_TO_BASE", label: "放置进基地", category: "区域", description: "把卡牌正面放置或背面盖放进拥有者基地。", stateCheckAfter: true },
  { kind: "PLACE_FIELD", label: "放置进战区", category: "区域", description: "把卡牌正面放置进指定空战区；这不是号召。", stateCheckAfter: true },
  { kind: "COVER", label: "盖伏", category: "区域", description: "刷新场上卡牌状态并把它作为盖卡放进基地。", stateCheckAfter: true },
  { kind: "REVEAL", label: "展示", category: "卡牌移动", description: "向双方公开指定卡牌正面信息，但不改变所在区域。", stateCheckAfter: true },
  { kind: "FLIP_BASE_FACE_UP", label: "翻开基地盖卡", category: "区域", description: "把基地盖卡翻为正面角色并恢复卡牌信息。", stateCheckAfter: true },
  { kind: "MOVE_TO_DECK_BOTTOM", label: "移至卡组底", category: "卡牌移动", description: "把指定卡牌移动到拥有者主卡组底。", stateCheckAfter: true },
  { kind: "MOVE_TO_DECK_TOP", label: "移至卡组顶", category: "卡牌移动", description: "把指定卡牌移动到拥有者主卡组顶。", stateCheckAfter: true },
  { kind: "MOVE_FIELD", label: "场上移动", category: "区域", description: "在四个战区之间移动一名角色。", stateCheckAfter: true },
  { kind: "MOVE_BATTLE_BASE", label: "效果战基移动", category: "区域", description: "由效果使角色在战区与基地之间进行一次合法战基移动。", stateCheckAfter: true },
  { kind: "RETURN_TO_HAND", label: "移回手牌", category: "卡牌移动", description: "把指定卡牌及应跟随宿主的结附链移回各自拥有者手牌。", stateCheckAfter: true },
  { kind: "MOVE_TO_HAND", label: "加入手牌", category: "卡牌移动", description: "把效果指定的卡牌从当前区域移动到拥有者手牌。", stateCheckAfter: true },
  { kind: "SWAP_POSITIONS", label: "互相替换", category: "区域", description: "依来源区域同时交换两张卡的位置，并分别判定移动或放置。", stateCheckAfter: true },
  { kind: "ADD_MODIFIER", label: "添加数值修正", category: "数值", description: "添加战力、距离或等级的替换/增减修正。", stateCheckAfter: true },
  { kind: "REMOVE_MODIFIER", label: "移除数值修正", category: "数值", description: "按稳定标识移除一个数值修正。", stateCheckAfter: true },
  { kind: "GRANT_KEYWORD", label: "获得关键词", category: "能力", description: "向角色授予有明确期限的 1.04 官方关键词能力。", stateCheckAfter: true },
  { kind: "REMOVE_KEYWORD", label: "移除关键词", category: "能力", description: "按稳定标识移除动态关键词；印刷【唯一】永远不会因此失去。", stateCheckAfter: true },
  { kind: "ATTACH", label: "结附", category: "附着", description: "将一张卡从原区域移出并结附到宿主。", stateCheckAfter: true },
  { kind: "DETACH", label: "解除结附", category: "附着", description: "解除结附并移动到手牌、撤退区、基地或指定空战区。", stateCheckAfter: true },
  { kind: "MARK_EFFECT_USED", label: "记录回合一次", category: "能力", description: "记录稳定效果键，直到当前玩家下个回合重置。", stateCheckAfter: true },
  { kind: "FORBID_SUMMON_PAYMENT", label: "禁止作为号召素材", category: "能力", description: "本回合禁止指定角色因支付号召费用而撤退。", stateCheckAfter: true },
  { kind: "FORBID_HIGH_LEVEL_SUMMON_PAYMENT", label: "禁止高等级号召素材", category: "能力", description: "本回合禁止指定玩家撤退达到等级阈值的角色进行号召。", stateCheckAfter: true },
  { kind: "FORBID_MOVE", label: "禁止战基移动", category: "能力", description: "本回合禁止指定角色在战区与基地之间移动。", stateCheckAfter: true },
  { kind: "REORDER_DECK_CARDS", label: "重排卡组顶底", category: "卡牌移动", description: "把已查看的卡牌按玩家指定顺序分别放回主卡组顶和卡组底。", stateCheckAfter: true },
  { kind: "GRANT_COPIED_EFFECTS", label: "获得卡牌效果", category: "能力", description: "使目标卡在指定期间获得另一张卡的已登记效果与印刷关键词。", stateCheckAfter: true },
  { kind: "GRANT_ADDITIONAL_CHARACTER_ATTACK", label: "获得限定额外攻击", category: "能力", description: "使角色本回合获得第 2 次攻击机会，且该次机会只能攻击敌方角色。", stateCheckAfter: true },
  { kind: "REDIRECT_ATTACK_TARGET", label: "变更攻击目标", category: "能力", description: "在战斗应对中把当前攻击变更到另一个仍符合攻击规则的目标。", stateCheckAfter: true },
  { kind: "SKIP_BATTLE_PHASE", label: "跳过战斗阶段", category: "能力", description: "记录指定回合玩家在本回合结束行动后直接进入回合应对。", stateCheckAfter: true },
  { kind: "BANISH_RANDOM_COVERED", label: "随机裁剪盖卡", category: "卡牌移动", description: "通过对局随机序列裁剪基地盖卡，进入虚空后比较等级。", stateCheckAfter: true },
  { kind: "GRANT_ACTIVATION", label: "追加起动", category: "能力", description: "增加本回合起动次数。", stateCheckAfter: true },
  { kind: "GRANT_EXTRA_ATTACK", label: "追加攻击", category: "能力", description: "额外增加一次攻击机会。", stateCheckAfter: true },
  { kind: "AMPLIFY_POWER_LOSS", label: "扩大减幅", category: "数值", description: "每次战力减少增加指定数额。", stateCheckAfter: true },
  { kind: "LOSE_KEYWORD", label: "失去拦截", category: "能力", description: "本回合失去拦截且不能重新获得。", stateCheckAfter: true },
  { kind: "FORBID_ATTACK", label: "禁止本回合攻击", category: "能力", description: "使指定战区角色在本回合不再获得攻击机会。", stateCheckAfter: true },
] as const;
