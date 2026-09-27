# Hero Rush 当前架构

状态：2026-09-27 P7 架构事实基线。本文描述当前主线的真实结构；分阶段改造目标见 [`docs/HERO_RUSH_PHASED_ARCHITECTURE_TARGET.md`](docs/HERO_RUSH_PHASED_ARCHITECTURE_TARGET.md)。

## 1. 项目定位

Hero Rush（斗界竞技场）是超英击战卡牌查询、构筑与服务端权威在线对战平台。当前范围包括：

- 346 个规则卡号、456 个卡面变体、9 个产品系列；
- 4 套官方预组；
- 卡牌检索、卡组构筑、本地卡组和公开卡组；
- Supabase 账号、个人资料和平台数据；
- 休闲匹配、好友房和测试沙盒；
- 服务端权威 V2 规则核心、隐藏信息投影、断线恢复和持久化；
- GitHub Actions 正式发布、版本切换和线上健康验收。

本项目不是旧文档所述的纯前端单机 SPA。当前主线是 React 客户端、共享协议包、确定性规则核心和 Node.js 权威服务端组成的模块化单体。

## 2. 架构北极星

```text
玩家操作
  → @hero-rush/protocol 校验消息
  → HTTP/WebSocket 接入与身份绑定
  → MatchCoordinator 匹配、房间和恢复路由
  → MatchRoom 单房间串行、连接代际与请求去重
  → KernelPort → @hero-rush/game-core 权威结算
  → MatchPersistencePort 持久化
  → 权威事件、状态哈希和玩家专属投影
  → 持久化、广播、日志与前端展示
```

长期原则：

1. 正式联机只由服务端推进权威状态。
2. `game-core` 是规则、卡效和单局状态的唯一所有者。
3. 客户端只提交意图，不提交伤害、合法性、随机结果或胜负结论。
4. 隐藏信息在服务端按接收者裁剪，不依赖 CSS 或组件隐藏。
5. 随机状态、命令、选择流程和状态哈希必须可重放。
6. 日志、动画、回放和统计消费权威事实，不重新计算规则。
7. 近期保持模块化单体，不以微服务化为目标。

## 3. 技术栈

| 层级 | 技术 |
| --- | --- |
| Web | React 18、React Router 6、TypeScript 5.7、Vite 6、Tailwind CSS 3 |
| 协议 | 独立 npm workspace、Zod 4、JSON WebSocket 消息 |
| 规则核心 | 独立 TypeScript workspace、纯函数状态转换、确定性随机 |
| 服务端 | Node.js、TypeScript、`ws`、HTTP |
| 身份与存储 | Supabase Auth、PostgreSQL 适配 |
| 测试 | Vitest、静态报告和 PowerShell 发布门禁 |
| 发布 | GitHub Actions、不可变 release、Nginx、systemd、原子切换 |

## 4. 模块边界

| 层级 | 位置 | 当前职责 | 不应承担 |
| --- | --- | --- | --- |
| Web 组合 | `src/app`、`src/App.tsx` | Provider、路由、应用壳和动态模块边界 | 加载领域数据、保存功能状态 |
| Web 功能 | `src/features`、`src/pages`、`src/components`、`src/hooks` | cards/decks/battle 功能用例、权威展示和 UI | 推进正式规则、修改服务端权威状态 |
| Web 传输 | `src/transport`、`src/services` | WebSocket、HTTP、Supabase 适配、读取协调和平台写命令 | 保存或重建权威对局、解释卡效规则 |
| 协议包 | `packages/protocol` | 协议版本、Zod Schema、消息类型 | 依赖 UI、服务端或规则实现 |
| 规则核心 | `packages/game-core` | 状态机、卡效、原子操作、投影、哈希、重放 | 网络、数据库、React、文件系统 |
| 服务接入 | `server/src/index.ts`、`auth`、`admin` | HTTP/WS、认证、健康和管理入口 | 具体卡牌规则 |
| 匹配与房间 | `server/src/matchmaking`、`server/src/game`、`server/src/ports` | 匹配、席位、连接代际、串行、端口编排、重连和广播 | 在内核之外结算卡效、直连传输或具体存储 |
| 持久化与事实 | `server/src/store`、`server/src/facts`、`server/src/replay` | 命令、快照、终局事实、outbox、回放和统计投影 | 参与实时合法性判断、用当前规则重算旧版本 |
| 数据与资产 | `public`、`scripts`、`packages/game-core/src/v2/contracts` | 卡牌源、生成目录、预组、卡图清单和资产发布 | 作为运行时规则旁路或维护多份手工真相 |

目标依赖方向：

```text
React Web ───────→ protocol ←────── server 接入
     │                                  │
     └─ 类型/只读目录 → game-core ←─────┘
                                         │
                       room → Kernel/Connection/Persistence ports
                                         │
                               persistence adapter → Supabase
```

`game-core` 和 `protocol` 都位于依赖图底部。协议包不依赖规则核心，避免网络 Schema 被卡效注册表和规则运行时代码绑定。

## 5. 规则核心

`packages/game-core/src/v2` 当前包含：

- `model.ts`：权威状态、命令、事件、Decision 和战斗上下文；
- `setup.ts`：固定版本、卡组实例化、确定性洗牌和开局；
- `kernel.ts`：普通玩家命令的权威执行入口；
- `effects`：原子操作、效果注册、运行时和持续效果；
- `cards`：按产品组织的能力实现和覆盖清单；
- `projection.ts`：按席位生成 `BattleViewV2`；
- `stateHash.ts`：状态一致性哈希；
- `replay.ts`：已接受命令的确定性重放；
- `invariants.ts`：状态不变量；
- `commandPolicy.ts`：对外可用动作与约束。

普通正式命令的目标写入口是 `executeAuthoritativeCommandV2`。沙盒 GM 原子能力由服务端隔离调用，不是正式对局的备用写入口。

## 6. 协议与房间

`@hero-rush/protocol` 提供 V2 客户端消息和服务端消息 Schema。当前安全边界包括：

- 客户端消息必须通过 Zod 校验；
- 席位来自连接会话，不接受客户端自报玩家索引；
- `commandId` 用于去重；
- `expectedRevision` 防止旧状态命令覆盖新状态；
- `stateHash` 用于结果一致性核验；
- `stateSchemaVersion` 与 `eventSchemaVersion` 标识结构化投影/事件信封；
- 恢复令牌由服务端签发并以稳定部署密钥签名，可跨服务进程验证；
- 排位模式要求认证身份和完整卡池门禁。

当前 `MatchRoomV2` 只协调 Connection、Kernel 和 Persistence 三类端口。接入层维护身份、席位和单调连接代际；房间在串行边界内复核代际，并按“去重 → revision → Kernel → 持久化 → 提交 → 投影 → 广播”执行。协议兼容规则见 [`docs/PROTOCOL_COMPATIBILITY_V2.md`](docs/PROTOCOL_COMPATIBILITY_V2.md)。

## 7. 状态、事件与隐私

权威状态保存：

- 对局版本、revision 和状态；
- 双方牌库、手牌、基地、战区、时间线、撤退区和虚空区；
- 当前流程、待处理 Decision、效果队列和持续修正；
- 战斗上下文、行动次数和确定性随机状态；
- 终局状态和胜者。

`projectBattleViewV2` 为指定席位生成只读投影。客户端根据 `availableActions`、`pendingDecision` 和公开战斗上下文显示控件，但最终合法性仍由内核判断。

当前玩家投影已存在；观战、裁判和后台视角的完整权限矩阵属于后续阶段，不能通过向所有客户端发送完整状态实现。

## 8. 持久化与恢复

`MatchPersistencePortV2` 定义对局创建、接受/拒绝命令结果、事件、检查点、隔离和结束结果的存储语义；当前提供内存实现与 Supabase 实现。`MatchStoreV2` 仅保留为内部迁移类型别名。

已经具备：

- 对局规则、卡牌数据和引擎版本；
- 接受/拒绝命令结果与已接受命令 Journal；
- 权威事件；
- 初始检查点、周期检查点和逐步哈希；
- 确定性随机状态随完整状态保存；
- 当前连接与进程重启后的命令去重；
- 断线宽限、活动房间重启恢复和签名身份恢复；
- 检查点/Journal/版本损坏隔离和失败关闭。

P4 已补齐事务内终局事实和固定身份 outbox。回放服务提供 public/player/referee/admin 视图：当前版本可以通过 Journal 重建并核验终态哈希；旧版本只读取保存事实和兼容投影，不调用当前规则运行时。独立保留的终局事实允许回放载荷按策略裁剪，统计投影可完全从事实重建。

恢复最低版本、算法和性能预算见 [`docs/MATCH_RECOVERY_CONTRACT_V2.md`](docs/MATCH_RECOVERY_CONTRACT_V2.md)。

## 9. 前端结构

`src/main.tsx` 装配顶层错误边界和认证 Provider；`src/App.tsx` 只组合 `CardCatalogProvider`、`DeckWorkspaceProvider` 与 `AppRoutes`。路由壳和懒加载边界位于 `src/app`，卡牌资源、卡组工作区和权威效果展示位于 `src/features`，WebSocket、Supabase 和管理 HTTP 位于 `src/transport`。

V2 对战路径：

- `/battle`：正式 V2 大厅；
- `/battle/sandbox`：服务端权威测试沙盒；
- `/battle-v2`：兼容跳转到 `/battle`；
- `/admin`：最小 V2 管理页。

在线连接由 `useOnlineBattleV2` 管理，沙盒连接由 `useSandboxBattleV2` 管理。正式 UI 只消费服务端 `EFFECT_PRESENTED` 等权威事实，并通过 presentation 适配器生成标签；生产浏览器代码不查询卡效注册表。

## 10. 数据与资产

- `public/cards.json`：456 个卡面变体、346 个规则卡号、9 个产品系列；
- `scripts/generate_card_catalog_contract.mjs`：从上述唯一运行时源验证并生成版本化卡牌契约；
- 卡牌身份分为 `ruleCardId`、`printId`、`assetId` 和 `productId`，图片位置不进入规则哈希；
- `public/precon_sd01.json` 至 `precon_sd04.json`：4 套官方预组；
- 大型卡图不进入应用 release，使用外部内容寻址资产库；
- `card-assets.manifest.json` 及构建脚本约束图片哈希、尺寸和路径；
- 换图、异画和资源发布不得改变规则卡牌身份；
- 牌库、收藏、资料和头像引用通过版本化平台写命令治理，包含认证主体、作用域、幂等键、期望版本和审计；
- 读取协调器负责同请求合并、超时和最多两次的有界重试，写入不自动重试。

## 11. 测试与发布

当前测试源码分布：

- `packages/game-core`：16 个测试文件；
- `packages/protocol`：1 个测试文件；
- Web：14 个测试文件；
- server：11 个测试文件。

`npm test` 等价于 Batch：构建工作区、类型检查、运行 P1—P7 契约，再分别执行核心 16 个文件和排除核心后的应用 26 个文件。核心不再由根 Vitest 重复发现。Focused 接受相关测试路径并保留类型/边界检查；Release 在 Batch 上增加生产构建、性能、存储和部署契约。

现有主要门禁：

```powershell
npm test
npm run build
npm run rules:v2:coverage
npm run cards:v2:coverage
npm run gate:v2
npm run gate:v2:release
npm run gate:p4
npm run gate:p5
npm run gate:p6
npm run gate:p7
npm run verify:focused
npm run verify:batch
npm run verify:release
npm run deploy:contract
```

性能预算覆盖权威命令 P95、快照、恢复、持久化批次、检查点间隔和首屏请求。正式发布器生成不可变清单，绑定提交、工作树、Web/Server SHA-256、锁文件、运行版本、卡牌目录和卡图版本；健康探针及公网冒烟核对同一身份。

正式发布以 `.github/workflows/deploy-production.yml` 和 `docs/ONE_CLICK_DEPLOYMENT.md` 为准。旧 `hero.grand-umi.com` root 直连入口已经从当前树移除。

## 12. 当前架构阶段

P0“建立架构事实基线”已于 2026-09-27 完成文档收口：

- 当前架构说明：本文；
- 长期不变量：[`docs/ARCHITECTURE-LOCK.md`](docs/ARCHITECTURE-LOCK.md)；
- 核心接口与已知边界：[`docs/CORE-CONTRACT-CATALOG.md`](docs/CORE-CONTRACT-CATALOG.md)；
- 架构债务：[`docs/ARCHITECTURE-DEBT-LEDGER.md`](docs/ARCHITECTURE-DEBT-LEDGER.md)；
- 分阶段目标：[`docs/HERO_RUSH_PHASED_ARCHITECTURE_TARGET.md`](docs/HERO_RUSH_PHASED_ARCHITECTURE_TARGET.md)；
- 历史文档清理：[`docs/archive/README.md`](docs/archive/README.md)。

P0—P7 已完成：权威规则、协议/房间、活动恢复、终局事实/回放、前端分层、数据/资产/平台写入、分级验证、性能预算和发布身份均具备可重复门禁。后续进入持续质量棘轮和已登记债务偿还。
