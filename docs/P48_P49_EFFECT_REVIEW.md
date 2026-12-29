# 第二批：卡效查询、审核与裁定（P48–P49）

2026-12-29 · 本地自动化验收；未同步、未部署。未替代项目经理验收或外部答复。

## 后台与发布边界

管理员进入 /admin，在“单卡效果与审核”用卡名、卡号、特性、关键词、时机和操作组合检索。按卡号取低罕贵印次，每页 30 张。重印同实现与同操作回归候选分列；次数记录不用于扩散候选。卡文为第一依据；未显式声明的维度按结算处理，不把次数限制当作增益期限。冲击卡和纯通用流程不凭空补单卡实现。

[实测原子](../contracts/observed-atoms.v1.json)由合法决策样本的 buildOperations 采集，482 个身份、40 种操作，不含全部条件分支和独立常驻修正。新增或变更时，在单独的 PowerShell 进程设置 HRA_WRITE_ATOMS=1 并运行下列单个测试；关闭生成开关后复跑整批。不要在验收环境常开该变量。

    node node_modules/vitest/vitest.mjs run packages/game-core/src/v2/__tests__/effect-registry-adversarial.test.ts

1. 修改前导出草稿至项目外或 .tmp。保留原始文件。修改卡文、规则实现和回归；复核同实现卡号及同类候选。若多个卡号独立变更，拆为独立版本。后台不是在线改规则入口。
2. 在项目根运行下列预演命令。必须有实际变更且目标印次和卡文匹配。报告保存在草稿旁，原预演页面可导入查看。报告只读，不授予发布权限。
3. 审核人复核整个 Git 差异、依据、受影响范围、原文和目标文本；确认后才运行第二条命令。程序再次跑全核心并复查版本，成功后追加[审核记录](../contracts/effect-reviews.v1.json)。审核人名称由操作人填写，身份追溯依赖 Git 审核流程，不是数字签名。不得提交账号凭据、个人资料、未公开工单到草稿或记录。
4. 卡文及关键字段、cards/、effects/、能力契约、裁定和实测索引参与版本摘要；规则流程其他目录仍走现有契约及整批检查。初始快照是现状登记，未伪造历史审批。未审核或记录断链会阻止 rules:v2:effects:check，正式发布沿用 verify:release 和项目经理部署命令。

    node scripts/review_card_effects.mjs --verify .tmp/SD01-001.json
    node scripts/review_card_effects.mjs --approve .tmp/SD01-001.json.report.json 审核人
    npm run verify:batch

## 六组裁定进度

[共用目录](../contracts/card-rulings.v1.json)供卡查、对战、后台使用。依据：[转述及印刷核对](rules/official-rulings.md)、[双语复核](rules/bilingual-review.md)、[原始提问](rules/designer-questions.md)。2026-12-30 项目经理已确认 A、C、D、E。B、F 仍按暂行处理。测试位于 [核心用例](../packages/game-core/src/v2/__tests__/)。

| 项 | 对照与复用范围 | 回归文件 |
| --- | --- | --- |
| A | BP01-066 与 EB01-012，另看 BP02-063、073 和 PB02-003 的救援归因。敌方效果直接撤退或使战力归零撤退，满足其他条件均可触发。 | printed-rulings、combat-rulings |
| B | SP01-052、SP01-013、BP02-025 共用减值计算。另有 Lv6 时减 1500；仅 Lv5 时减 2000。 | printed-rulings |
| C | BP01-101 只计主动选择且撤退的卡；单选结附不带走宿主。两宿主带两结附 X=2，不是 4。 | controller-field-operations |
| D | BP01-094 盖卡不足时随机尽量处理，零张不提供分支；BP01-091 弃牌后计次，核对 0/1/2 张。不能把选择分支等同于后续强制操作。 | promo-effects-bp01、printed-rulings |
| E | PB02-001 用结附前数量，第二张不触发、第三张触发，支付后可跳过或解除。 | pb02 |
| F | SP01-015 判断 SP01-070 发动时为角色还是结附，不能套用 SP01-032 的卡牌条件。 | printed-rulings |

## 验证与未决

- npm run verify:batch：核心 51 文件 2166 项，应用 84 文件 678 项。含[双视图渲染和检索](../src/__tests__/effectReview.test.tsx)及[过期、失败、断链拦截](../src/__tests__/effectReviewGate.test.mjs)。未进行真实管理员写入、浏览器逐键验收或生产发布。
- node scripts/audit_print_metadata.mjs --offline：清单 652d4310，中文 754，英文 736，双语 735。归档图按英文来源及变体对象路径核对，消除 241 条误报，755/755 来源指纹一致。不代表所有语言齐全。中文缺 LP01-078-MR；[19 张英文缺口](rules/SD05_SD06_SOURCES.md)中仅 BP01-031-UR 和 BP01-093-MR 有唯一目录引用，不能代替原图。没有改图、更新缓存基线或替换资产。
- [官方产品](https://www.marvelherorush.com/en/products)及[卡表](https://www.marvelherorush.com/en/cards)未提供本次可核实的逐号数量。SD05、SD06 继续显示练习构筑，保持 50+9，不改存档。待取得官方逐号清单或完整可复核拆封记录。
