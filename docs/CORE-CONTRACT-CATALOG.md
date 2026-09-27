# Hero Rush V2 核心契约目录

状态：2026-09-27 P7 基线。本文件描述现有接口和已冻结边界，不授权改变规则语义、线上协议或持久化格式。

## 1. 权威写入口

| 契约 | 当前所有者 | 边界 |
| --- | --- | --- |
| `createGameV2` | `game-core/setup.ts` | 用固定卡组、种子和版本创建完整权威状态 |
| `executeAuthoritativeCommandV2` | `game-core/kernel.ts` | 普通玩家命令目标唯一写入口；返回接受/拒绝、状态和事件 |
| `applyAtomicOperationsV2` | `game-core/effects` | 卡效内部原子执行；应用端只允许沙盒 GM 隔离调用 |
| `MatchRoomV2` 命令队列 | server 房间层 | 绑定席位、串行、去重、内核调用、保存和广播 |
| `SandboxRoomV2` | server 沙盒层 | 服务端验证并记录特权测试操作 |

浏览器没有权威写入口，只发送 `GameCommandV2Message` 或明确的沙盒命令意图。

## 2. 读取与投影

| 契约 | 用途 |
| --- | --- |
| `projectBattleViewV2(state, seat)` | 生成指定玩家的可见状态和可用动作 |
| `hashStateV2(state)` | 命令回执、快照和恢复一致性核验 |
| `rebuildGameV2(input, journal)` | 从固定创建输入和已接受命令进行同版本确定性重放 |
| 卡牌覆盖与能力目录 | 构建门禁、管理概览和沙盒调试，不授予浏览器结算权 |

`BattleViewV2` 是正式对战 UI 的领域输入。页面可以决定如何展示操作，但不能把 `availableActions` 当作最终服务端授权的替代品。

## 3. 协议契约

- `PROTOCOL_VERSION_V2` 标识 V2 消息。
- 入站消息通过 `ClientMessageV2Schema` 校验。
- 服务端消息由 `ServerMessageV2Schema` 约束。
- 席位来自服务端会话绑定。
- `commandId` 用于幂等，`expectedRevision` 防旧写。
- `stateHash` 用于结果和恢复核验。
- `stateSchemaVersion = 1` 与 `eventSchemaVersion = 1` 标识投影和事件信封；迁移窗口、旧客户端拒绝和字段兼容见 [`PROTOCOL_COMPATIBILITY_V2.md`](PROTOCOL_COMPATIBILITY_V2.md)。
- `state` 与 `events` 已具备结构信封，具体联合类型后续只能按兼容矩阵逐步收紧。

## 4. 房间事务

目标顺序：

```text
连接与身份校验
→ 单房间串行边界
→ commandId 去重
→ expectedRevision 校验
→ game-core 权威结算
→ 幂等结果、事件和可选检查点原子持久化
→ 按接收者生成投影
→ 回执和广播
```

当前 `MatchRoomV2` 只持有 `ConnectionPortV2`、`KernelPortV2` 与 `MatchPersistencePortV2`。静态门禁禁止重新直连 WebSocket、具体存储或核心权威函数；事务顺序由测试冻结。

## 5. 三层一致性边界

| 层级 | 必须保持 |
| --- | --- |
| 单命令 | 接受/拒绝、revision、状态、事件、哈希和回执一致 |
| 跨 Decision | 每一步可恢复；重复提交或重连不重复支付和结算 |
| 对局结束 | 终局状态、结果保存和后续统计幂等 |

## 6. 版本边界

现有状态已经包含：

- `rulesetVersion`；
- `cardDataVersion`；
- `engineVersion`；
- `protocolVersion` 位于网络消息。

P3 已补齐：

- Journal 格式版本；
- 快照格式版本；
- 最低支持恢复版本；
- 不兼容旧版本的明确失败策略；
- 版本迁移和回滚规则。

当前状态哈希和黄金快照拥有独立 v1 契约，升级要求见 [`STATE_HASH_AND_SNAPSHOT_PROTOCOL.md`](STATE_HASH_AND_SNAPSHOT_PROTOCOL.md)；活动房间的 Journal、检查点、最低恢复版本和失败策略见 [`MATCH_RECOVERY_CONTRACT_V2.md`](MATCH_RECOVERY_CONTRACT_V2.md)。

## 7. 终局事实与回放契约

- 终局命令与 `match_facts_v2`、固定身份 `match_outbox_v2` 必须在同一事务提交；非命令终局统一调用幂等 finalize 事务。
- 事实保存参与者、牌库快照哈希、先手、结果、运行版本、卡牌使用和最终状态哈希，不依赖录像长期存在。
- public/player/referee/admin 回放视图按接收者裁剪；当前版本允许重建核验，旧版本不得调用当前规则运行时。
- 统计投影只消费版本化事实，删除后可从事实全集重建。

详细策略见 [`MATCH_FACTS_REPLAY_POLICY_V2.md`](MATCH_FACTS_REPLAY_POLICY_V2.md)。

## 8. 前端权威展示与传输契约

- `App.tsx` 只组合 Provider 与路由，功能状态由 `src/features` 所有。
- 正式 UI 只把 `BattleViewV2` 和权威事件作为领域输入；效果标签来自 `EFFECT_PRESENTED`，不读取规则注册表。
- WebSocket、Supabase 与管理 HTTP 只能由 `src/transport` 创建；功能层通过适配入口消费。

## 9. 卡牌数据与平台写契约

- `public/cards.json` 是运行时卡牌目录唯一源，版本化生成物不得手工编辑。
- `ruleCardId`、`printId`、`assetId`、`productId` 分层；卡图 URL 和发布位置不得改变规则哈希。
- 平台写入必须校验认证主体、命令作用域、幂等键和期望版本，并写审计记录；客户端不自动重试写入。
- 平台读取允许同请求合并、超时与最多两次有界重试；头像对象按内容寻址且不可覆盖。

详细策略见 [`CARD_DATA_AND_PLATFORM_GOVERNANCE_V2.md`](CARD_DATA_AND_PLATFORM_GOVERNANCE_V2.md)。

## 10. 质量与发布身份契约

- `verify:focused` 用于边界、类型和相关测试；`verify:batch` 显式覆盖全部工作区且不重复核心；`verify:release` 增加性能、构建、存储与部署契约。
- CI 与本地 Release 必须调用同一入口，不允许依赖 CI 私有补跑来发现 server 失败。
- 性能预算采用版本化夹具和上限；超限先解释基线变化，不静默放宽。
- 每份正式 release 必须绑定完整提交、干净工作树、Web/Server SHA-256、锁文件、规则/引擎/协议/卡牌和卡图身份。
- 健康探针与公网冒烟必须核对候选提交。程序回滚、数据恢复和维护状态分别授权。

运行契约见 [`PRODUCTION_RECOVERY_AND_ROLLBACK_V2.md`](PRODUCTION_RECOVERY_AND_ROLLBACK_V2.md)。

## 11. P1 黄金夹具范围

首个 SD01 对 SD02 黄金夹具、能力身份报告和依赖门禁已经建立，当前证据与余项见 [`P1_AUTHORITY_BASELINE.md`](P1_AUTHORITY_BASELINE.md)。

P1 至少冻结：

1. 固定种子与双方固定预组的初始完整状态、双方投影和哈希；
2. 调度、号召、战区调整、攻击、应对和回合结束的固定命令序列；
3. 目标选择、取消、可选效果和同时触发排序；
4. 重复 `commandId` 和旧 `expectedRevision`；
5. 对手手牌、牌库顺序和盖牌隐藏；
6. Journal 重放后的状态、事件和双方投影等价；
7. 调用投影、哈希和保存时不产生未声明规则副作用。

更新黄金夹具必须记录变化字段、影响接收者、兼容策略和回滚方式。

## 12. 当前明确不做

- 不拆分 `game-core` 的权威写入所有权；
- 不替换 WebSocket 或 Supabase；
- 不移动卡效语义来追求目录整齐；
- 不为联机提供浏览器规则降级路径；
- 不绕过版本迁移更换协议、Journal、快照、事实或平台写格式；
- 不提前引入 Redis、消息队列或微服务。
