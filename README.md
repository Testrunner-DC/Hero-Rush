# 斗界竞技场（HeroRushArena / HRA）

超英击战非官方卡牌查询、构筑与服务端权威在线对战平台。

当前主线使用 React 18 + TypeScript + Vite 客户端、独立协议包、确定性 V2 规则核心和 Node.js WebSocket 服务端。当前改动只在本地验证，原生产地址不代表这版已部署。

## 三语与卡图

中文、英文、泰文使用同一份 `public/cards.json` 和同一个规则引擎。界面语言、卡面语言与战区显示偏好不进入对局命令、存档或哈希。中文显示中文图，英文和泰文共用英文卡面。缺图仅借用同一印次的插画，重新排版卡面文字。详情可切换异画，语言跟随设置。

使用 `npm run preview:local` 启动单个本机预览。未配置外部 Supabase 时，可在 [本机登录页](http://127.0.0.1:5177/login) 选择 Hero 或 Rival。双人测试请用两个独立浏览器窗口或各自的隐私会话。账号资料、广场和联机记录只保存在该进程，重启清空。玩家身份不含后台权限。

在「设置 → 卡牌显示 → 对战短卡」开启短卡，默认关闭。对战中的战区、手牌、基地明牌及结附卡共用该偏好，所有详情、查卡、组牌和导出均保留完整卡面。详见[规则与卡图核对记录](docs/CARD_REFERENCE_AUDIT.md)。

## 当前能力

- [P42 多专家对抗](docs/P42_EXPERT_REVIEW.md)记录战斗、结附、区域常驻和同种子双策略实战。构建完成后运行 `npm run practice:challenge` 可复测。
- [P41 组合对抗与裁定复核](docs/P41_COMBAT_REVIEW.md)记录 531 个角色的先锋对位、动态目标测试和混合卡组实战。
- [P40 扩卡与验证](docs/P40_PROGRESS.md)采用规则 1.04。本地官方目录 643/643 个卡号已开放对战，内部共 645 个规则身份、755 个印次、15 个系列。
- SD01—SD04 四套官方预组，以及 SD05、SD06 两套 HRA 练习构筑。
- 卡牌检索、筛选、变体展示和卡图资产清单；
- 本地卡组、公开卡组、导入导出和构筑校验；
- Supabase 注册、登录、资料、头像、牌库和收藏；
- 休闲匹配、好友房、三档陪练、排位计时、测试沙盒和断线宽限恢复。
- 服务端权威阶段、行动、号召、战斗、应对、卡效和胜负结算；
- 按席位裁剪的隐藏信息投影；
- 玩家对局回放、受控公开/裁判观战；
- 管理概览、结构化运行指标、规则/卡池覆盖报告和正式发布门禁。

## 架构

```text
React Web
  → @hero-rush/protocol
  → HTTP/WebSocket Gateway
  → MatchCoordinator
  → MatchRoom
  → @hero-rush/game-core
  → recipient BattleViewV2 / events / hash / persistence
```

正式联机中，浏览器只提交玩家意图；服务端绑定席位、串行处理命令并调用规则核心。客户端不决定命令是否合法，也不计算随机结果和胜负。

完整说明见 [当前架构](ARCHITECTURE.md)，演进路线见 [分阶段架构目标](docs/HERO_RUSH_PHASED_ARCHITECTURE_TARGET.md)。

## 技术栈

| 层级 | 选型 |
| --- | --- |
| Web | React 18、React Router 6、Vite 6、Tailwind CSS 3 |
| 语言 | TypeScript 5.7 |
| 协议 | Zod 4、JSON WebSocket 消息 |
| 规则核心 | 独立 npm workspace、确定性状态机 |
| 服务端 | Node.js、`ws`、HTTP |
| 身份与持久化 | Supabase Auth、PostgreSQL |
| 测试 | Vitest 4、PowerShell/Node 门禁 |
| 发布 | GitHub Actions、Nginx、systemd、原子 release 切换 |

## 目录

```text
Hero-Rush/app/
├─ src/                         React 客户端
│  ├─ pages/                    路由页面
│  ├─ components/               通用和 V2 对战组件
│  ├─ hooks/                    认证、平台和对战连接状态
│  ├─ battle-v2/                V2 客户端领域适配
│  ├─ services/                 Supabase 平台服务
│  ├─ transport/                WebSocket、HTTP 与 Supabase 适配
│  └─ __tests__/                Web 与 UI 契约测试
├─ packages/
│  ├─ game-core/                权威规则核心、卡效、投影、哈希、重放
│  └─ protocol/                 V2 消息 Schema 和类型
├─ server/
│  ├─ src/game/                 正式房间和沙盒
│  ├─ src/matchmaking/          匹配、私人房、恢复路由和构筑验证
│  ├─ src/store/                内存/Supabase 对局存储适配
│  ├─ src/auth/                 Supabase 身份验证
│  ├─ src/admin/                管理 API
│  ├─ src/access/               接收者权限策略
│  ├─ src/operations/           结构化运行事件和指标
│  └─ test/                     服务端测试
├─ public/                      卡牌目录、预组和轻量静态资源
├─ scripts/                     数据、资产、验证、存储和发布工具
├─ docs/                        当前架构、规则、运行和发布文档
└─ .github/workflows/           正式发布工作流
```

## 本地运行

要求：Node.js 22+、npm 10+、PowerShell 7+。

安装依赖：

```powershell
npm ci
```

本地联调只需启动一次预览。

```powershell
npm run preview:local
```

打开 [本机对战](http://127.0.0.1:5177/battle)。页面、热更新、`/api/` 和 `/ws/` 共用 5177。端口被占用时退出，不另开端口。对局仅保存在内存中，结束进程后清空。修改规则包或服务端后，停止原进程再运行本命令。

单独开发 Web 时可以使用以下命令。

```powershell
npm run dev
```

需要单独调试权威服务端时使用以下命令。

```powershell
npm run dev -w hero-rush-server
```

环境变量示例见 `.env.example`。开发环境可通过 `VITE_BATTLE_V2_WS_URL` 指定 V2 WebSocket 地址。

## 验证

[维护与扩展约定](docs/MAINTAINABILITY.md)列出每个模块的职责、数据来源、测试入口与复查方法。登录只恢复账号，保存在本机的卡组由玩家主动发布。

```powershell
npm run maintainability:check    # 模块依赖、命令归属与测试约束，可离线执行
npm run maintainability:report   # 增加本地改动频次和共同修改统计
npm test                         # 构建工作区并运行当前测试
npm run build                    # Web 生产构建和资产契约
npm run cards:catalog:check      # 离线检查英文数值、技能类型与生成目录
npm run cards:english:audit      # 手动在线比对现有角色卡，遇到异常停止
npm run cards:prints:audit       # 手动核对本地图和中英文公开目录的图片引用
npm run rules:v2:coverage        # 严格规则覆盖
npm run cards:v2:coverage        # 卡池覆盖报告
npm run architecture:check       # 架构依赖方向门禁
npm run rules:v2:effects         # 能力身份与唯一出口报告
npm run state:contract           # 状态哈希与黄金快照契约
npm run gate:p1                  # P1 黄金夹具和架构契约
npm run gate:p2                  # P2 端口、协议版本和房间事务门禁
npm run gate:p3                  # P3 幂等、检查点和重启恢复门禁
npm run gate:p4                  # P4 终局事实、outbox、回放与统计门禁
npm run gate:p5                  # P5 前端功能分层和权威展示门禁
npm run gate:p6                  # P6 卡牌数据、平台写入和存储门禁
npm run gate:p7                  # P7 Release、性能与制品身份门禁
npm run verify:focused           # 类型、边界和默认聚焦测试；可附测试路径
npm run verify:batch             # 全工作区验证，核心测试不重复
npm run verify:release           # CI/本地统一正式候选验证
npm run gate:v2                  # V2 框架发布门禁
npm run gate:v2:release          # 含完整卡池要求的正式门禁
npm run storage:audit -- -Strict # 存储预算
npm run deploy:contract          # 发布契约
npm run database:contract        # P8 数据库迁移与生产失败关闭契约
npm run database:preflight       # 已配置目标环境后的远端只读 Schema 预检
npm run rules:v2:semantic-debt:plan # P12 embedded 语义债务批次建议
```

本地可再生产物可安全清理：

```powershell
npm run clean:generated
```

默认保留 `node_modules`；需要重新安装依赖时使用 `scripts/clean_generated.ps1 -Dependencies`。

## 文档入口

- [当前架构](ARCHITECTURE.md)
- [架构锁](docs/ARCHITECTURE-LOCK.md)
- [核心契约目录](docs/CORE-CONTRACT-CATALOG.md)
- [P1 权威内核冻结基线](docs/P1_AUTHORITY_BASELINE.md)
- [P1 完成验收报告](docs/P1_COMPLETION_REPORT.md)
- [V2 协议版本边界](docs/PROTOCOL_COMPATIBILITY_V2.md)
- [P2 完成验收报告](docs/P2_COMPLETION_REPORT.md)
- [V2 活动对局恢复契约](docs/MATCH_RECOVERY_CONTRACT_V2.md)
- [P3 完成验收报告](docs/P3_COMPLETION_REPORT.md)
- [V2 终局事实、回放与 outbox 策略](docs/MATCH_FACTS_REPLAY_POLICY_V2.md)
- [P4 完成验收报告](docs/P4_COMPLETION_REPORT.md)
- [P5 完成验收报告](docs/P5_COMPLETION_REPORT.md)
- [卡牌数据与平台写入治理](docs/CARD_DATA_AND_PLATFORM_GOVERNANCE_V2.md)
- [P6 完成验收报告](docs/P6_COMPLETION_REPORT.md)
- [生产备份、恢复与回滚契约](docs/PRODUCTION_RECOVERY_AND_ROLLBACK_V2.md)
- [P7 完成验收报告](docs/P7_COMPLETION_REPORT.md)
- [P8 生产启用与数据库验收](docs/P8_PRODUCTION_ACTIVATION.md)
- [P9 可运维性与可观测性](docs/P9_OPERABILITY_AND_OBSERVABILITY.md)
- [P10 玩家回放产品入口](docs/P10_PLAYER_REPLAY_PRODUCT.md)
- [P11 接收者权限与观战](docs/P11_RECEIVER_PERMISSION_MATRIX.md)
- [P12 卡效语义债务棘轮](docs/P12_SEMANTIC_DEBT_RATCHET.md)
- [状态哈希与快照升级协议](docs/STATE_HASH_AND_SNAPSHOT_PROTOCOL.md)
- [架构债务台账](docs/ARCHITECTURE-DEBT-LEDGER.md)
- [分阶段架构目标](docs/HERO_RUSH_PHASED_ARCHITECTURE_TARGET.md)
- [当前项目状态](docs/PROJECT_STATUS.md)
- [对战网站任务台账（P45–P65）](docs/BATTLE_BACKLOG.md)
- [权威联机架构](docs/AUTHORITATIVE_ONLINE_ARCHITECTURE.md)
- [V2 对战运行结构](docs/V2_BATTLE_RUNTIME.md)
- [卡牌数据与资产流程](docs/CARD_DATA_AND_ASSET_WORKFLOW.md)
- [正式发布](docs/ONE_CLICK_DEPLOYMENT.md)
- [历史资料索引](docs/archive/README.md)

## 发布边界

推送代码不等于部署。正式发布必须按仓库 `AGENTS.md` 和 [一键发布正式服 V2](docs/ONE_CLICK_DEPLOYMENT.md) 执行：完成发布门禁、提交并推送 `main`、将同一提交快进推送到 `deploy-production`，再验证正式站 HTTPS、健康接口和双客户端 WSS。

旧 `hero.grand-umi.com` root 直连流程已经退出，不作为默认或降级方式。
