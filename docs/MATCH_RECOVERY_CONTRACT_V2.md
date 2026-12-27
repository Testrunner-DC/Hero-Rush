# V2 活动对局恢复契约

状态：2026-09-27，P3 生效。适用于正式双人权威对局，不替代 P4 的历史回放与结算事实契约。

## 1. 当前最低版本

| 维度 | 当前/最低可恢复版本 |
| --- | ---: |
| Recovery Contract | 1 |
| Journal | 1 |
| Snapshot | 1 |
| State Hash | 1 |
| Network Protocol | 2 |
| Ruleset | 1.02 |
| Engine | 2.0.0-framework-rc3 |
| Card Data | catalog-en-r1 |

代码事实源是 `server/src/recovery/recoveryContractV2.ts`。恢复器只接受完全匹配的当前版本；旧版本不会用新规则或新卡牌数据重新计算。

rc3 调整嵌套触发排序和同一时点新入手卡的处理。恢复器先检查初态，再检查选中的检查点。任一引擎版本为 rc2 时，即使记录哈希有效，也在重放命令前以 `UNSUPPORTED_ENGINE_VERSION` 隔离该房间。rc3 按原有快照格式保存排序续体中可选的 `afterOrder` 外层队列，详见[状态契约变更记录](STATE_HASH_AND_SNAPSHOT_PROTOCOL.md#6-变更记录)。

## 2. 持久化单元

新对局以单个数据库事务保存：

- 对局版本、模式、seed 和创建输入；
- 两个席位及完整卡组快照；
- revision 0 的完整隐藏状态检查点、状态哈希和快照版本。

每条命令结果以 `(matchId, seat, commandId)` 为幂等键保存。接受结果包含命令、expected revision、结果 revision、事件和状态哈希；拒绝结果包含稳定错误码与消息。相同幂等键对应不同命令内容时必须报冲突。

接受命令的结果、权威事件、可选检查点和对局当前 revision/hash 使用数据库函数在同一事务提交。每 10 条已接受命令保存一个周期检查点。完整状态已包含 Pending Decision、效果队列、随机游标、持续修正、附件、行动用量和战斗上下文。

## 3. 启动恢复算法

1. 只加载 `recovery_status = active` 且状态为 `setup/playing` 的记录。
2. 校验恢复、Journal、快照、哈希、规则、引擎和卡牌数据版本。
3. 校验 revision 0 初始检查点及其哈希。
4. 选择不超过当前 revision 的最新检查点，校验对局身份、版本、revision 和哈希。
5. 检查命令结果幂等键唯一性。
6. 从检查点后按结果 revision 重放已接受命令，逐步核对 expected revision、结果 revision、事件和状态哈希。
7. 核对最终 revision、状态、状态哈希和生命周期状态。
8. 恢复内存去重结果，随后才注册为可恢复活动房间。

检查点后最多重放 500 条命令；超过上限失败关闭，要求先生成受信检查点，不能无界拖慢启动。

## 4. 故障语义

- 检查点损坏、Journal 截断、重复结果、事件差异、哈希差异或版本不支持：隔离该对局并记录稳定错误码，不创建部分房间。
- 命令持久化结果不确定：不提交候选内存状态，冻结房间，后续命令返回 `MATCH_FROZEN`。
- 命令写入后比对回执的席位、用户、命令内容、事件、修订号、摘要与错误结果。投降或断线终局保存发生异常时，用同一份记录确认一次。仍不能确认则冻结并通知双方，禁止改用其他方式结束冻结房间。
- 服务停止：先停止房间接入并等待已排队命令完成，再关闭连接；不会把正常关机误判为玩家超时。
- 恢复生命周期：活动记录保留自最后命令结果起 12 小时的恢复窗口；首位玩家恢复后，未恢复对手进入普通断线宽限。
- 旧部署记录：迁移后标记 `legacy`，不会被当前恢复器静默加载。
- 恢复身份：使用 HMAC 签名令牌；生产必须配置稳定的 `BATTLE_RESUME_TOKEN_SECRET`，至少 32 字节。

## 5. 性能基线

- 目标：当前检查点加 1000 项持久化去重结果的内存恢复低于 250 ms。
- 安全上限：单次恢复最多重放 500 条检查点后命令。
- 自动测试记录本机耗时并执行 250 ms 预算；正式环境还应在 P7 增加数据库读取与批量房间启动预算。

## 6. 数据库迁移

`supabase/migrations/003_match_recovery_v2.sql` 提供：

- Recovery/Journal/Snapshot/Hash 版本与恢复状态字段；
- `match_command_results` 幂等结果表；
- `create_match_v2` 原子创建事务；
- `commit_match_command_v2` 接受命令原子事务；
- `record_rejected_match_command_v2` 拒绝结果事务；
- 损坏隔离字段与 Service Role 权限边界。

部署包含 P3 的版本前必须先应用该迁移并配置恢复令牌密钥；生产环境启用 V2 时还必须提供 Supabase URL 与 Service Role Key。任一前置条件未满足，服务端都会失败关闭，不会降级为仅内存恢复。
