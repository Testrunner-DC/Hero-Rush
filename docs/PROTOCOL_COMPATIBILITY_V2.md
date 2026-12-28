# V2 协议版本边界

开发阶段仅维护一套现行协议。

## 1. 当前版本

| 维度 | 当前值 | 接受范围 | 不兼容处理 |
| --- | ---: | --- | --- |
| 客户端网络协议 | `protocolVersion = 2` | 仅 2 | 接入 Schema 拒绝，服务端返回 `INVALID_MESSAGE` |
| 玩家状态投影 | `stateSchemaVersion = 1` | 仅 1 | 缺失或不匹配均拒绝解析 |
| 权威事件信封 | `eventSchemaVersion = 1` | 仅 1 | 缺失或不匹配均拒绝解析 |
| 状态哈希 | `STATE_HASH_VERSION_V2 = 1` | 1 | 按失败关闭升级协议处理 |
| 权威快照 | `STATE_SNAPSHOT_VERSION_V2 = 1` | 1 | 按失败关闭升级协议处理 |

代码事实源是 `packages/protocol/src/v2/messages.ts` 中的版本常量与消息 Schema。本表不得独立改变接受范围。

## 2. Schema 收窄策略

- `state` 不再是无约束值，至少校验对局、规则/引擎、revision、哈希、状态、观察者、流程与双方玩家信封；额外字段暂时允许，以支持小步扩展。
- `events` 不再是无约束数组；每项至少必须有非空 `type`，额外事件字段暂时允许。
- 含状态的消息必须声明状态版本，含事件的消息还必须声明事件版本。
- 客户端输入继续使用严格的 `protocolVersion = 2`。未知附加字段允许被忽略，但不能改变已知字段语义。

## 3. 单命令事务顺序

接入层完成握手身份和席位解析后，官方对局路径固定为：

`身份/席位 → 房间串行 → 连接代际复核 → commandId 去重 → expectedRevision → KernelPort → MatchPersistencePort → 内存提交 → 核心投影 → ConnectionPort 广播`

持久化失败时不提交内存状态；旧连接迟到命令在连接代际复核处停止；投影只能来自 `KernelPort.project`。

## 4. 同步变更

开发期同步切换所有读写端。删除废弃字段和路径，拒绝缺失或不匹配的必需版本。浏览器使用共享包的规则和引擎版本。恢复与回放共用创建记录校验，回放按当前规则、引擎、卡表版本筛选，分页必须同时提供结束时间及对局 ID。原始记录和独立统计不随版本切换删除。

## 5. 自动证据

- `packages/protocol/src/v2/__tests__/compatibility.test.ts`：旧版本拒绝、附加字段、缺少状态或事件版本时拒绝、版本化状态/事件结构。
- `server/test/v2-websocket.test.ts`：旧客户端协议在真实 WebSocket 接入边界收到 `INVALID_MESSAGE`，不会进入握手或房间。
- `server/test/match-room-v2.test.ts`：事务顺序、持久化先于提交、连接接管、迟到命令、串行/并行和私有投影。
- `server/test/kernel-port-v2.test.ts`：端口路径与 P1 核心直接调用的状态、事件、投影、哈希和检查点等价。
- `npm run gate:p2`：P1 黄金基线、P2 构建、边界门禁和上述测试的统一入口。
