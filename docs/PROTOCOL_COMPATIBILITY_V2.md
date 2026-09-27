# V2 协议兼容矩阵

状态：2026-09-27，P2 生效。

## 1. 当前版本

| 维度 | 当前值 | 接受范围 | 不兼容处理 |
| --- | ---: | --- | --- |
| 客户端网络协议 | `protocolVersion = 2` | 仅 2 | 接入 Schema 拒绝，服务端返回 `INVALID_MESSAGE` |
| 玩家状态投影 | `stateSchemaVersion = 1` | 1；迁移期兼容缺少该字段的既有 V2 服务端消息 | 非 1 的显式版本拒绝解析 |
| 权威事件信封 | `eventSchemaVersion = 1` | 1；迁移期兼容缺少该字段的既有 V2 服务端消息 | 非 1 的显式版本拒绝解析 |
| 状态哈希 | `STATE_HASH_VERSION_V2 = 1` | 1 | 按失败关闭升级协议处理 |
| 权威快照 | `STATE_SNAPSHOT_VERSION_V2 = 1` | 1 | 按失败关闭升级协议处理 |

代码事实源是 `packages/protocol/src/v2/messages.ts` 中的 `PROTOCOL_COMPATIBILITY_V2`。本表不得独立改变接受范围。

## 2. Schema 收窄策略

- `state` 不再是无约束值，至少校验对局、规则/引擎、revision、哈希、状态、观察者、流程与双方玩家信封；额外字段暂时允许，以支持小步扩展。
- `events` 不再是无约束数组；每项至少必须有非空 `type`，额外事件字段暂时允许。
- 当前输出统一携带状态/事件 Schema 版本；旧 V2 输出缺少这两个字段时，客户端迁移窗口内仍可解析。
- 客户端输入继续使用严格的 `protocolVersion = 2`。未知附加字段允许被忽略，但不能改变已知字段语义。

## 3. 单命令事务顺序

接入层完成握手身份和席位解析后，官方对局路径固定为：

`身份/席位 → 房间串行 → 连接代际复核 → commandId 去重 → expectedRevision → KernelPort → MatchPersistencePort → 内存提交 → 核心投影 → ConnectionPort 广播`

持久化失败时不提交内存状态；旧连接迟到命令在连接代际复核处停止；投影只能来自 `KernelPort.project`。

## 4. 兼容变更规则

- 新增可选字段：可以在 V2 内进行，必须有序列化测试。
- 收紧已有字段、删除字段或改变语义：必须提升对应 Schema/协议版本并提供迁移窗口。
- 旧客户端版本：在接入边界明确拒绝，不进入房间。
- 状态或事件扩展：先保持信封兼容，再逐步收紧具体联合类型，不一次性替换全部 V2 消息。

## 5. 自动证据

- `packages/protocol/src/v2/__tests__/compatibility.test.ts`：旧版本拒绝、附加字段、无版本迁移兼容、版本化状态/事件结构。
- `server/test/v2-websocket.test.ts`：旧客户端协议在真实 WebSocket 接入边界收到 `INVALID_MESSAGE`，不会进入握手或房间。
- `server/test/match-room-v2.test.ts`：事务顺序、持久化先于提交、连接接管、迟到命令、串行/并行和私有投影。
- `server/test/kernel-port-v2.test.ts`：端口路径与 P1 核心直接调用的状态、事件、投影、哈希和检查点等价。
- `npm run gate:p2`：P1 黄金基线、P2 构建、边界门禁和上述测试的统一入口。
