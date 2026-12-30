# 综合规则 1.04 全卡池对抗复验

后续对照见 [RushDee 案例索引及实测分歧](rushdee-review.md)。外部案例独立记录，不计入本轮通过数。

2026-12-30 本地结果。依据[综合规则书](rulebook.md)、[项目补充裁定](official-rulings.md)及现有印次文本。先核对基础动作，再验证卡效、玩家选牌和连续对局。保留[首批 122 项及其用例](adversarial-baseline.md)。

## 结果与边界

| 检查 | 复验结果 | 口径 |
| --- | --- | --- |
| 印次 | 611 张角色、144 张冲击卡 | 每张角色盖放后验证身份与权限。每张冲击卡核对得分归属。 |
| 角色卡号 | 531 个 | 逐号核对常驻、关键词及失效，全部在模拟对局中进入过手牌。 |
| 注册卡效 | 482 项 | 全部运行注册效果对抗用例。对局直接观察到 393 项，剩余 89 项逐个匹配已通过的具名场景。异号再版归并，复制出的其他组合不增加分母。 |
| 需要选择的卡效 | 368 项 | 从当前席位取得候选，三档陪练分别回答。逐个调用前端点选函数，核对选中顺序、可确认状态、权威命令和结果状态。每项至少一次有效决策。 |
| 双方先锋对位 | 531 × 531 = 281,961 组 | 有方向，含镜像。251,543 组核对战斗判定和撤退，含 24,665 次相杀。922 组核对目标失效和可否重选，29,496 组因射程或战力不满足而只检查属性。 |
| 全局模拟 | 512 局，136,126 条命令，0 失败 | 种子偏移 0、7，各 256 局。每步另查候选动作、席位、容量、移动、攻击与号召支付。 |
| 批量回归 | 4,145 项通过 | 内核 2,971 项，应用、服务端与脚本 1,174 项。上述专项用例与总数有重叠。 |

先锋对位采用固定场面，从战斗应对推进到判定或失效。判定后有 3,188 组出现新选择，对位脚本停在该选择处。完整对局和定向测试另验后续分支。自然触发按效果展示事件计数，单次出现不证明每条分支均正确。对位未穷举所有手牌、站位和连锁顺序。

## 复现与修正

| 发现方式 | 场景 | 修正后要求 |
| --- | --- | --- |
| 种子 7，pool-1-1-pool-6-1-7 第 12 步 | SP01-002 神秘客 | 按展示的牌判断是否需要落点。可以只展示时允许单选，需要入场时绑定对应合法战区。 |
| 种子 7，pool-3-2-pool-2-0-7 第 42 步 | EB01-007 心灵共鸣 | 可只撤退场上符合条件的 Lv3 复仇者。若再从手牌放置，必须同时选好代价、手牌和对应落点。 |
| 注册表交叉测试 | SP01-047 纳尔 | 必须且只能选一个空战区，附加选择允许为零，按完整名称去重。 |
| 注册表交叉测试 | SP01-066 奇异博士 | 计入初始舍弃和 Lv4 以上额外舍弃，按所选角色核对张数。 |
| 同一机制扩查 | SP01-070 蛛丝 | 共用按等级计算额外舍弃的机制，保留不同的基础代价。 |

另以 14 种舍弃相关卡验证号召代价、效果舍弃和回合末弃牌。王 SD05-009 对敌方战区恰好 Lv3 的角色才执行后段。敌方战区只有 Lv2 与 Lv6，基地另有 Lv3 时，允许跳过或只撤退自己，确认前仅本席位见小字“无法合法目标”。

## 条文核对索引

下表按相邻条文列出核对点。测试名默认指 [game-core 测试目录](../../packages/game-core/src/v2/__tests__)下的同名测试。[项目必验清单](v2-coverage.json)的 25 个条文引用、32 条用例关联均通过实际执行结果复核。该数字只统计清单。定义性条文随相关动作核对，未给每条印刷说明或每个子条款各建独立测试。

| 条文 | 核对点 | 验证入口 |
| --- | --- | --- |
| 101.1–2 | 主卡 50、至多两色、同名上限 3、冲击卡 9 | m1、server/test/deck-validation-v2 |
| 102、302.1–7 | 场上与场外，四个战区各 1，基地合计 6 | foundation-zones、m2-action、practice_challenge |
| 103.1.a–b | 时间线第 9 张、主卡组归零、终局阻断后续 | m2-action、m3-battle、long-flow-golden |
| 103.1.c | 效果直接宣告胜利 | 现有中文卡文未找到对应实例，新增相关文本时脚本提示复核 |
| 201、202 | 角色与冲击卡、同名异号、印次、原始属性与能力 | m1、printed-abilities、effect-registry-adversarial |
| 301.1–4 | 禁止优先、复数逐张结算、拥有者与控制者 | effect-prohibitions、controller-field-operations、audit122 各组 |
| 301.5 | 卡牌指示物准备与归还 | 中文卡文未出现“指示物”，新增时脚本要求补独立场景 |
| 301.6–11 | 原本与当前值、此卡与指定目标、受伤、数值下限 | power、foundation-effects、value-order、range-order |
| 301.12–14 | 放置、盖放、盖伏后的身份和状态清除 | foundation-zones、field-state-transitions |
| 301.15–17 | 舍弃、撤退、裁剪、零战力锁定 | discard-reasons、m4-effects、bp02-second-prune |
| 301.18 | 替换时交换状态和结附，检查禁移 | field-state-transitions、attachment-expert |
| 301.19–20 | 等级精确支付、空位破绽 | m2-action、m3-battle |
| 301.21–22 | 盖卡不能移动或参照正面，支付按 1，翻开与唯一冲突 | covered-identity-adversarial、m6-keywords |
| 301.23–24 | 战区与战基移动、通常机会和卡效移动独立、禁移仍有效 | m2-action、m4-effects、effect-prohibitions |
| 301.25–26 | 结附身份、容量、顺序、随宿主离场及解除 | attachment-expert、foundation-zones |
| 301.27–30 | 查看与展示范围、隐藏选择、可复现随机与洗牌 | recipient-projection、hidden-base-decision、m1 |
| 301.31–33 | 获得与失去冲突、效果失效、唯一保留 | foundation-effects、continuous-registry-adversarial |
| 301.34–39 | 选零、名称与特征、前段成功条件、免疫和来源 | effect-registry-adversarial、protection-cross、foundation-effects |
| 301.40–41 | 增减触发时点、变更覆盖、恢复与多常驻顺序 | foundation-effects、value-order、range-order、stacked-auras |
| 301.42–45 | 先腾空再放置、替换最终容量、离场刷新 | foundation-zones、field-state-transitions、audit122-late |
| 301.46–48 | 所有为零、我方敌方及控制权 | promo-effects-sp01、controller-field-operations |
| 301.49–54 | 攻击与战斗历史、机会次数、战斗状态与替换 | combat-expert、combat-rulings、field-state-transitions |
| 302.8–13 | 公开区域、时间线、牌库顺序与手牌隐藏 | m1、recipient-projection、authority-golden、m3-battle |
| 303.1 | 先后手、各抽 6、调度顺序与补牌后洗牌 | m1、long-flow-golden |
| 303.2.a.1–2 | 回合开始、用量刷新、抽 2、抽空即终局 | m2-action、m3-battle |
| 303.2.a.3 | 部署一次、先攻首回合号召一次、通常移动与起动 | m2-action、practice_challenge |
| 303.2.a.4.1–2 | 首回合跳过战斗，调整区别于移动，分区攻击顺序 | m2-action、m3-battle、combat-expert |
| 303.2.a.4.3.1 | 距离、合法目标、失效重选、攻击者离场 | foundation-combat、m3-battle |
| 303.2.a.4.3.2 | 非回合方先应对、连续放弃、目标改变 | m3-battle、combat-expert |
| 303.2.a.4.3.3 | 战胜、战败、相杀、破绽计分 | combat-rulings、audit_effect_pairs |
| 303.2.a.4.4–10 | 攻击机会、不可攻击、侧翼顺序与换区 | combat-expert、foundation-combat |
| 303.2.a.5–6 | 独立应对号召上限、回合末触发与失效、弃至九张 | m3-battle、timing-crosscheck、discard-reasons |
| 304.1 | 选发跳过、必发、同一时点排序、派生触发、手牌变动及展示 | m4-effects、foundation-effects、promo-effects-sp01、soul |
| 304.2 | 起动前检查可结算内容、手牌展示和最终入场限制 | starter-effects-sd03-sd04、promo-effects-sp01、scripts/registry_decisions |
| 305.1–4 | 应对、拦截、连击、强袭，按项目确认裁定逐次计算连击机会 | m6-keywords、combat-expert、printed-abilities |
| 305.5–8 | 空袭、唯一、速攻、猛袭，核对破绽和相杀例外 | m6-keywords、combat-rulings、audit_effect_pairs |

[仍待设计师确认](designer-questions.md)的嚎叫减值修正顺序、安妮·帕克进场时蛛丝身份与中英文本差异，沿用暂行预期，未据测试结果认定为正式裁定。

## 复跑方法

在项目根目录用 PowerShell 7 执行。每项失败时停止，修正并重跑，不混用不同版本的日志。

```powershell
New-Item -ItemType Directory -Force .tmp | Out-Null
npm.cmd run verify:batch
if ($LASTEXITCODE) { throw "batch" }
node node_modules/vitest/vitest.mjs run packages/game-core --maxWorkers=4 --reporter=json --outputFile=.tmp/audit104.json
if ($LASTEXITCODE) { throw "core" }
node node_modules/vitest/vitest.mjs run scripts/registry_decisions.test.ts server/test/deck-validation-v2.test.ts --reporter=json --outputFile=.tmp/answer.json
if ($LASTEXITCODE) { throw "decisions" }
node scripts/audit_effect_pairs.mjs --all-battles > .tmp/all-battles.log
if ($LASTEXITCODE) { throw "pairs" }
foreach ($seed in 0,7) {
  foreach ($i in 0..3) {
    node --experimental-strip-types scripts/practice_soak.mjs 1 $seed --catalog --challenge "--shard=$i/4" > ".tmp/adversary-$seed-$i.log"
    if ($LASTEXITCODE) { throw "seed $seed shard $i" }
  }
}
node scripts/check_rule104_results.mjs .tmp/audit104.json .tmp/answer.json .tmp/all-battles.log .tmp/adversary-0-0.log .tmp/adversary-0-1.log .tmp/adversary-0-2.log .tmp/adversary-0-3.log .tmp/adversary-7-0.log .tmp/adversary-7-1.log .tmp/adversary-7-2.log .tmp/adversary-7-3.log
if ($LASTEXITCODE) { throw "coverage" }
```

[核验脚本](../../scripts/check_rule104_results.mjs)生成本地 `.tmp/rule104-results.json`。按印次查 `byPrint`，再看归并卡号 `base`、效果 `id`、条文 `rules`、模拟命中 `direct` 和定向用例 `scenarios`。若已注册效果既没有模拟命中也没有通过的定向场景，核验失败。报告是本地测试产物，不进入游戏资源。
