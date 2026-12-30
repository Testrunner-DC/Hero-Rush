# 全卡效对抗测试基线

最新一轮见[综合规则 1.04 全卡池复验、修正及复跑方法](adversarial-104.md)。下文保留原 122 项清单和早期单种子结果，供历史回归比较。

2026-12-30 本地复验。依据项目提供的[综合规则书 1.04](rulebook.md)和[补充裁定](official-rulings.md)。[嚎叫与安妮的两个待确认问题](designer-questions.md)继续单列，不按程序现状反推裁定。

## 先验规则，再测卡效

每个场景先按条文写出预期，再分别验证动作候选、直接发命令、执行事件和双方看到的状态。错误命令不得改变原状态。复现用例不得借用被测的非法动作搭建场面。

| 场景 | 必须成立的结果 | 对应验证 |
| --- | --- | --- |
| 首回合部署与号召，303.2.a.3.1.1–2 | 盖放一张补抽一张，先攻行动号召上限一次。指定开局钢铁侠盖放、银影侠号召到侧翼后，先锋仍空，钢铁侠保留在基地，手牌 7、主卡组 41。 | m2-action、practice-opponent-v2 |
| 盖卡身份，301.21、301.22 | 盖卡无角色移动权限，无效果来源，不能参照正面等级。仅在高等级号召支付时按 1 计算。对方只看到数量。 | covered-identity-adversarial，611 个角色印次逐一测 |
| 翻开与战基移动，301.22、301.24、303.2.a.3.1.3 | 明确翻开成功才恢复角色。唯一冲突时展示并保持盖放。效果移动不消耗普通机会，不能绕过禁移或容量限制。 | m2-action、m4-effects、smoke_move_restrictions |
| 决策与恢复 | 先正面号召，等到合法回合再移动。恢复与接管不能把盖卡加入可移动项，不能泄露对手隐藏身份。 | covered-source-events-v2、mind-resonance-recovery-v2、smoke_practice_opponent |
| 异名支付，201.7、BP01-040 | 同名异画只算一个名称。三种名称各一张加一个落点。非法回答被拒绝，重新选择仍可结算。 | promo-effects-bp01、authoritativeEffectPresentation、practice-opponent-v2 |

## 复验与覆盖范围

1. 先运行 `node node_modules/vitest/vitest.mjs run covered-identity-adversarial m2-action m4-effects practice-opponent-v2`。再运行 `npm run verify:batch`，含 482 项注册效果的合法和非法场景，以及常驻和关键词测试。
2. 运行 `node --experimental-strip-types scripts/practice_soak.mjs 1 0 --catalog --challenge`。分片时分别追加 `--shard=0/4` 至 `--shard=3/4`。每步从执行前盘面检查候选动作，检查与陪练选牌互相独立。
3. 首轮在 `pool-2-1-pool-5-0-0` 第 183 步发现奥创重复选同名机械。修正后同批 256 局全部结束，69,939 条命令，531 个角色卡号全部进入过手牌。6,729 次展示来自 340 个卡号，共 411 个卡号与效果的组合。
4. 将各分片的 Coverage.effects 按 cards/reprints.json 归并后，对照 contracts/observed-atoms.v1.json，直接命中 360/482。BP02-002 和 PB02-013 的四组复制效果单列，不据此增加直接命中数。展示不证明所有分支正确。常驻效果和关键词按数值、权限与状态变化另验。

## 2026-12-30 基础规则及定向复验

四组按 1.04 条文、原卡文本和已确认裁定核对。下表记录本批重点，既有对抗、常驻数值和关键词套件同时保留。未确认的[嚎叫修正顺序及安妮触发身份](designer-questions.md)继续按暂行解释测试。

| 条文 | 本批验证与修正 | 回归入口 |
| --- | --- | --- |
| 101–103、201–202 | 主卡组 50 张、至多两色、同名上限、冲击卡组 9 张。内核也拒绝三色开局。核对空牌库和时间线终局。跨色交互试验仅在合法开局后安排盘面。 | m1、m2-action、audit122-late |
| 301.2、301.38、304.1–2 | 复数逐张执行，前段完整成功才进入后段。雷神 BP01-012 和蚁人 SD03-007 按容量盖放，蚁人等待时离场或盖伏不能继续支付。SD03-006、SP01-030、031、042 核对少牌和终局。 | starter-effects-sd03-sd04、audit122 各组 |
| 301.3、301.14–28、302 | 611 个印次逐一验证盖卡身份。展示不翻开，普通放置、移动和结附不能绕开翻开。SP01-060 无后续目标仍展示计次。结附随宿主移动与离场按区域区分，BP02-076 换入结附位置不额外新增角色入场标记。 | covered-identity-adversarial、foundation-zones、audit122-sp01 |
| 301.32–42、305 | 失去效果期间禁止获得新能力、复制效果，失去拦截单独检查。区分获得增减值、既有增减幅度变化、数值替换和恢复。SP01-070 可以使用自己裁剪腾出的格，不能占用宿主的格。 | foundation-effects、covered-source-events-v2、audit122-late、audit122-bp02 |
| 303–305 | 起手调度、先攻限制与应对号召分开验证。目标失效先结清待处理效果，再重选或结束战斗。后卫攻击不重开侧翼。手牌选发、跳过、实际展示分别核对。 | m2-action、m3-battle、foundation-combat、foundation-effects、printed-abilities |

### 实测结果

- `npm run verify:batch` 通过。核心 2,954 项，应用 765 项。以下定向用例已包含在核心总数中。三语浏览器用例 `smoke_practice_opponent.mjs`、`smoke_move_restrictions.mjs` 通过。
- 5 个测试文件共 147 个场景。原 122 项逐键匹配，另有 5 个相关效果。一个场景可验证一条含多项效果的结算链，同一效果也可有多个反例。
- 全卡池 4 个分片共 256 局、69,661 条命令、0 失败。531 个角色卡号全部进入过手牌，6,730 次展示。印次归并后 360 个注册效果自然命中，其余 122 项有定向回归。复制产生的 5 个附加组合未计入直接命中。
- 本轮新增自然命中 BP01-012，BP02-001 改由定向补验，验证战力替换、减战触发、同值不裁剪及回合一次。两轮未命中数相同，具体名单不同。482 项合并覆盖不代表所有对局组合或所有分支已穷举。

| 测试文件 | 原清单效果数 | 场景数（含扩查） |
| --- | ---: | ---: |
| [BP01](../../packages/game-core/src/v2/__tests__/audit122-bp01.test.ts) | 10 | 14 |
| [BP02](../../packages/game-core/src/v2/__tests__/audit122-bp02.test.ts) | 34 | 39 |
| [SD、PB、EB、LP](../../packages/game-core/src/v2/__tests__/audit122-sets.test.ts) | 32 | 27 |
| [SP01 前段及蜥蜴](../../packages/game-core/src/v2/__tests__/audit122-sp01.test.ts) | 31 | 44 |
| [SP01 后段与牵引箭](../../packages/game-core/src/v2/__tests__/audit122-late.test.ts) | 15 | 23 |

### 如何复验

先完成构建及跨包验收。以下命令在项目根目录执行，使用 Vitest 实际通过的测试标题与清单比对。第二条追加 `--list` 可输出逐项的文件及场景。最后一条核对自然展示与定向回归的并集。

```powershell
node node_modules/vitest/vitest.mjs run audit122- --reporter=json --outputFile=.tmp/audit122.json
node scripts/check_adversarial_122.mjs
foreach ($i in 0..3) {
  node --experimental-strip-types scripts/practice_soak.mjs 1 0 --catalog --challenge "--shard=$i/4" > ".tmp/final122-soak-$i.log"
  if ($LASTEXITCODE) { throw "分片 $i 未通过" }
}
node scripts/check_adversarial_122.mjs .tmp/audit122.json .tmp/final122-soak-0.log .tmp/final122-soak-1.log .tmp/final122-soak-2.log .tmp/final122-soak-3.log
```

## 首轮未直接命中的 122 项（已定向复验）

保留首轮清单作为固定回归范围。区分独立发动、后续步骤和无需单独展示的效果。不得为提高命中率强制生成不存在的展示事件。

- BP01-012　thunder-flash-charge
- BP01-013　wakanda-forever-cover
- BP01-044　leave-cover-swap
- BP01-053　underdog-hulkbuster
- BP01-092　quantum-superposition-place
- BP01-102　quantum-collapse-enemy-base
- BP01-113　sudden-falcon
- BP01-118　run-search-discard、run-search-draw
- BP01-120　quantum-tunneling-return
- BP02-003　thunderbolts-command
- BP02-004　mutant-rescue、wing-prune
- BP02-016　mutant-recall
- BP02-020　timeline-reinforcement、timeline-reinforcement-place
- BP02-026　revealed-strike
- BP02-027　four-base-place、four-base-reveal
- BP02-029　fantastic-redeploy、fantastic-return
- BP02-030　fantastic-attach
- BP02-031　asgard-assault
- BP02-032　sovereign-attach
- BP02-054　veil-of-mind
- BP02-057　hegemony-counter
- BP02-061　sword-of-bone-retreat
- BP02-063　undying-blessing
- BP02-064　causality-control
- BP02-065　barrier-annihilation
- BP02-069　pack-hunt
- BP02-070　time-lover
- BP02-071　genius-discard
- BP02-072　hidden-strategist、strategist-place
- BP02-074　legion-recall
- BP02-077　wreckage-barrier、wreckage-next、wreckage-recycle
- BP02-078　psychic-riposte
- BP02-085　tempest-surge
- BP02-086　limit-break
- BP02-089　photonic-relay
- BP02-094　mutant-recruit
- EB01-008　chaos-origin
- EB01-014　web-reinforce、web-reinforce-place、web-reinforce-retreat、web-resonance
- LP01-056　lasting-arrow
- PB01-002　warm-bunny-finish
- PB01-003　galactic-dancer-bottom-deck
- PB01-005　dangerous-sisters-gamora-deploy
- PB01-007　preemptive-strike
- PB01-009　divine-descent-hulk
- PB01-011　astral-visitor
- PB02-003　ace-rescue
- PB02-006　galaxy-scout
- PB02-011　stone-power、stone-prune
- PB02-018　soul-resonance
- PB02-021　fleeting-illusion
- SD01-001　attachment-self-destruct
- SD02-014　underdog
- SD03-001　supreme-watch-copy-power
- SD03-003　emergency-call
- SD03-005　battlefield-recovery
- SD03-007　quantum-siphon
- SD04-002　cluster-arrow
- SD04-006　covert-operation
- SD04-017　hit-and-run
- SD04-018　run-and-search-discard、run-and-search-draw
- SD05-001　nine-realms、nine-realms-bonus
- SD06-016　interstellar-commander
- SP01-004　top-assassin-elektra-legacy
- SP01-014　shadow-rescue-follow-retreat
- SP01-015　destiny-pull-attack-mill、destiny-pull-web-placement-mill
- SP01-020　spider-nemesis-tarantula-cover
- SP01-021　web-of-destiny-attach
- SP01-022　phantom-strike-attach-combo
- SP01-023　spider-nemesis-venom-knull
- SP01-024　mecha-pilot-penny-attach、mecha-pilot-penny-return
- SP01-025　gunfire-negotiation-attack-banish
- SP01-026　watch-beloved-attachment-swap
- SP01-027　symbiote-suit-detach
- SP01-028　web-warrior-ultimate-return
- SP01-030　multiverse-invitation-action-draw、multiverse-invitation-attach-draw
- SP01-032　alliance-leader-void-draw
- SP01-034　ultimate-mode-clear-attachments、ultimate-mode-response-boost
- SP01-037　spider-mentor-woman-return
- SP01-038　spider-nemesis-boomerang-draw
- SP01-039　consciousness-spore-ultron
- SP01-044　spider-nemesis-electro-arrival
- SP01-046　chaos-entropy-arrival
- SP01-047　symbiote-god-knull-arrival、symbiote-god-knull-copy
- SP01-048　spider-ally-daredevil-draw
- SP01-054　spider-nemesis-lash-banish
- SP01-055　spider-nemesis-vulture-attach、spider-nemesis-vulture-move
- SP01-060　spider-nemesis-lizard-move
- SP01-062　hell-lord-mephisto-place
- SP01-063　spider-companion-black-cat-arrival
- SP01-064　dual-destiny-action-swap、dual-destiny-turn-swap
- SP01-066　multiverse-repair-strange
- SP01-068　responsibility-inheritance-attach
- SP01-069　spider-companion-mary-jane
- SP01-070　multiverse-sense-attach-mill、multiverse-sense-void-return
- SP01-072　top-hater-jameson-move
- SP01-074　endgame-blip-attach
- SP01-075　spider-nemesis-jackal-banish、spider-nemesis-jackal-place
- SP01-078　mind-harbor-may
- SP01-080　spider-nemesis-shocker-base
