# P1 权威内核冻结基线

状态：2026-09-27，P1 已完成。本文保留权威基线细节；最终退出证据见 [`P1_COMPLETION_REPORT.md`](P1_COMPLETION_REPORT.md)。

## 1. 本批目标

在改变规则、协议或存档格式之前，为现有 V2 内核建立三类可重复证据：

1. 权威状态、事件、投影、哈希和 Journal 重放的黄金夹具；
2. 全卡池稳定能力身份与唯一运行时出口报告；
3. 核心纯度、协议独立、Web/server 分离和浏览器无权威写入口的静态门禁。

## 2. 黄金夹具

测试入口：

- `authority-golden.test.ts`：固定官方预组基础流程；
- `interaction-recovery-golden.test.ts`：目标选择与取消、可选效果、同时触发排序和回合响应；
- `long-flow-golden.test.ts`：从创建、调度、号召、战区调整、攻击和响应推进到九次破绽胜利。

固定输入：

- 规则版本：`1.02`；
- 对局：SD01 对 SD02 官方预组；
- 种子：`hero-rush-p1-authority-golden-v1`；
- 命令序列：双方调度，随后先手部署基地；
- 输出：命令 Journal、事件序列、完整最终状态、双方投影、逐命令哈希和重放哈希。

冻结结果位于 Vitest 快照目录。普通测试只能核对快照，不自动更新。若确需更新，变更说明必须列出：变化字段、规则原因、受影响接收者、存档兼容和回滚方式，然后显式执行快照更新。

三组夹具共同冻结：命令结果、事件、完整状态、双方投影、逐命令哈希、序列化决策恢复和 Journal 重放。目标选择检查点同时验证取消与完成分支；可选效果验证执行与跳过分支；同时触发验证提交顺序；响应检查点验证跨两次恢复后切换回合。

## 3. 能力身份与出口

唯一来源：

- 卡牌实现清单：`packages/game-core/src/v2/cards/implementations.v2.json`；
- 可执行效果注册表：`effectRegistrySnapshotV2()`；
- 官方关键词目录：`OFFICIAL_KEYWORD_CATALOG_V2`；
- 持续效果层：`starterContinuous.ts` 与 `promoContinuous.ts`；
- 通用原子：`AtomicOperationV2`。

稳定身份采用 `cardNo:effectId`。`npm run rules:v2:effects` 会生成 `.tmp/v2-effect-contracts.json`，并检查每项能力只能归属于一个明确出口。

版本化基线位于 `packages/game-core/src/v2/contracts/capability-contracts.v2.json`。普通检查会比较每项能力的结构哈希；新增、删除或改变能力契约都会失败。更新基线必须显式提供变更 ID，不能由常规测试自动接受变化。

当前基线：

| 项目 | 数量 |
| --- | ---: |
| 卡牌实现记录 | 290 |
| 稳定能力身份 | 427 |
| 可执行效果注册表 | 285 |
| 持续效果层 | 81 |
| 关键词目录映射 | 45 |
| 通用原子机制标记 | 7 |
| 无效果声明 | 9 |
| 未归属能力 | 0 |

报告为每项能力生成结构哈希，并按 `condition → cost → target → resolution → duration → visibility` 输出当前契约。当前迁移计数：285 项 cost、205 项 duration、82 项 target 仍为内嵌语义；80 项 `turn_once` duration 已能由稳定注册信息推导，其余维度已有声明或可由稳定运行时结构推导。本批冻结事实和迁移状态，不借机重写卡效语义。

基线同时保存各维度的内嵌数量。普通检查禁止数量超过基线；显式更新基线也默认禁止内嵌维度增长，因此新能力必须声明足够的语义信息，不能继续扩大旧债务。

状态哈希和快照升级规则见 [`STATE_HASH_AND_SNAPSHOT_PROTOCOL.md`](STATE_HASH_AND_SNAPSHOT_PROTOCOL.md)。当前哈希算法和输出保持不变，哈希版本与快照版本均为 `1`。

## 4. 架构边界门禁

`npm run architecture:check` 当前检查：

- `game-core` 生产源码不得依赖 Node 文件系统、React、WebSocket、Supabase或其他外部包；
- `protocol` 仅允许依赖 Zod，不得依赖核心、Web、server 或存储；
- Web 与 server 不得互相导入实现；
- workspace 消费者只能使用公开包出口；
- 浏览器正式源码不得引用权威状态推进 API。

该门禁已经并入根级 `npm test`。新增越界依赖会直接使常规验证失败。

## 5. 后续治理项

1. 按高风险交互优先，把仍内嵌的 cost、duration 和 target 逐项提升为声明式能力元数据；
2. 持续执行“新增能力不得包含 embedded 维度、历史计数不得增长”的准入规则。

这些项目已作为 P6 内容工具链债务登记，不改变 P1 已冻结的身份、唯一出口和确定性边界。任何 `kernel.ts` 或持续效果层拆分仍必须先通过 P1 黄金夹具。
