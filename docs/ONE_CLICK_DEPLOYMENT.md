# 正式服一键发布

正式服使用 GitHub Actions 工作流 **一键发布正式服 V2**。项目经理在本项目下达“部署”或“发布正式服”命令时，即执行门禁、提交、推送、触发工作流和线上验收的完整链路。

正式验收地址：<https://hero-v2.grand-umi.com/battle>

## 项目内部署命令

项目经理在本项目下达“部署”或“发布正式服”后，执行者完成门禁、提交并推送 `main`，再将同一个提交快进推送到专用发布分支：

```bash
git push origin HEAD:refs/heads/deploy-production
```

该分支只承担 GitHub Actions 触发信号，不接受独立开发；工作流和服务器发布器都会再次确认目标提交属于 `origin/main`。这样项目内命令不依赖浏览器登录态，也不会让普通 `main` 推送自动上线。

## GitHub 页面手动发布

1. 确认待发布代码已经合并并推送到 `main`。
2. 打开 GitHub 仓库的 **Actions** 页面。
3. 选择 **一键发布正式服 V2**，点击 **Run workflow**。
4. `revision` 保持 `main`，再次点击 **Run workflow**。
5. 等待“测试与构建”和“原子发布”两个任务变绿。
6. 打开正式验收地址进行人工验收。

工作流会执行本地同语义的 `npm run verify:release`、服务器隔离启动、原子 release 切换、本机健康检查、HTTPS 检查和双客户端 WSS 协议检查。

每个候选 release 都生成 `release-manifest.v2.json`，绑定完整提交、干净工作树、Web/Server SHA-256、锁文件、规则/引擎/协议、卡牌目录哈希和当前卡图 `assetVersion`。隔离探针、切换后探针和公网冒烟必须报告同一个候选提交；不能仅以进程存活作为成功。

同一时间只允许一个正式服发布任务运行。新版本在独立 release 目录中完成构建和启动预检后才会切换 `current`；切换后的检查失败会自动恢复上一个版本。服务器默认保留最近三个 release。

## 发布指定版本或回滚

在 `revision` 中填写以前成功发布版本的完整 40 位提交 SHA，再运行同一个工作流。

发布器只接受 `origin/main` 历史中的提交。回滚仍按新 release 构建和验收，不会执行 `git reset`，也不会修改已有 V2 对局数据。

GitHub Actions 的 `production` 环境保存部署记录，工作流摘要记录实际发布的提交 SHA。

## 一次性管理员配置

### 前置条件

- `hero-v2.grand-umi.com` 已解析到正式服务器。
- 服务器已有 Git、Node.js 22+、npm、Nginx、Certbot、curl、flock、sudo、ss 和 systemd。
- 现有正式服位于 `/opt/hero-rush-v2`，且包含可用 `.env`。
- 卡图发布管线当前版本位于 `/opt/hero-rush-static/card-assets/current`。
- 管理员已生成仅供 GitHub Actions 使用的 SSH 密钥；私钥只进入 GitHub Secret，公钥交给初始化脚本。

### 初始化服务器

把部署公钥放到服务器后，在当前仓库版本中以 root 身份执行一次：

```bash
sudo bash server/setup-deploy-workflow.sh /root/hero-deploy.pub
```

初始化脚本会：

- 建立专用发布账号 `hero-deploy`；
- 建立不可登录的应用账号 `hero-rush`；
- 使用 `/opt/hero-rush-v2-deploy` 保存持久发布仓库、release 和 `current` 链接；
- 安装 root 所有、发布账号不可修改的 `/usr/local/sbin/hero-rush-v2-deploy`；
- 只允许 `hero-deploy` 无密码重启 `hero-rush-v2-relay.service`；
- 把服务端密钥迁移到 `/etc/hero-rush-v2/server.env`；
- 配置 `hero-v2.grand-umi.com` 的 Nginx、TLS、SPA、`/api/` 和 `/ws/`。

### 配置边界

- `/opt/hero-rush-v2-deploy/shared/frontend.env`：只放 `VITE_` 前端公共构建变量；首次初始化会从现有 `.env` 提取。
- `/etc/hero-rush-v2/server.env`：服务端 Supabase 与管理员配置，权限固定为 root 与 `hero-rush` 可读。
- `/etc/hero-rush-v2/server.ready`：初始化脚本在迁移现有配置后创建的非敏感就绪标记。

`hero-deploy` 的专用 SSH 公钥使用 forced-command，只能提交一个 40 位 SHA 给发布器，不能获得 shell、SFTP 或端口转发能力。

### 上线前核对主管理员与发布器

1. 正式站主管理员为 `Admin`，区分大小写，登录入口为 `/admin`。普通玩家注册与管理员登录分开。开发预览中的自动登录不会在生产环境启用。
2. 通过受控主机配置渠道把本地受 Git 忽略的 `server/.env.production.local` 中的 `ADMIN_USERNAME` 和 `ADMIN_PASSWORD_SCRYPT` 合并到 `/etc/hero-rush-v2/server.env`。保留原有环境和权限。仅首次初始化使用该文件，轮换后禁止再次覆盖。禁止在仓库、前端配置、构建日志或工单中录入密码或摘要。首次登录验收后由主机管理员更换独立密码，替换随机盐和摘要，重启服务并复查旧凭证失效。
3. 核对 `ALLOWED_ORIGINS=https://hero-v2.grand-umi.com`，生产对战须关闭游客登录。确认服务端 Supabase 的 URL、匿名密钥、服务密钥和重连密钥齐备，前端公开配置指向同一项目。用具备相应环境的受控终端运行数据库预检。启动校验会拒绝缺失的主管理员或无效的摘要格式。
4. 已初始化的主机须由管理员从已核准的代码更新下列 root 所有的文件。Git 推送不会更新它们。先运行 `bash -n server/deploy-release.sh` 和 `node --check scripts/smoke-production-v2.mjs`，核对无误后在受控维护窗口安装。首次安装使用上方初始化流程。
   - `server/deploy-release.sh` → `/usr/local/sbin/hero-rush-v2-deploy`
   - `scripts/smoke-production-v2.mjs` → `/usr/local/lib/hero-rush-v2/smoke-production-v2.mjs`
5. 隔离预检只在回环地址运行候选版本中的 `scripts/smoke_release_server.mjs`，使用内存对局和进程临时密钥，不连接正式库。切换后公网检查还要求 `adminConfigured=true`。上线验收用独立会话登录后台，检查[赛季设置](SITE_OPERATIONS.md)和审计，退出后复查权限。隔离预检无法验证线上凭证和数据库迁移。

### P3—P8 数据库前置条件

首次发布包含 P3—P6 架构能力的版本前，必须先完成：

1. 通过受控 Supabase 迁移流程应用 `supabase/migrations/003_match_recovery_v2.sql`；
2. 按顺序应用 `supabase/migrations/004_match_facts_replay_outbox_v2.sql` 至 `supabase/migrations/020_site_operations.sql`。007 提供录像保护和维护入口，008 和 009 增加工单、进度和复现审计，010 增加账号恢复，011 允许提交不关联对局的站内反馈。预检须返回 `tables.issueProtection=true` 和 `tables.generalFeedback=true`。 012–016 依次增加卡组版本、排位复核、异画权限、社交及赛事保护。017 仅添加试算表和受限结算入口，不开启正式发分。018 增加冲击卡直兑和随机冲击包的结算校验。019 保存个人赛事通知的已读记录。020 扩展维护配置并校验新注册的内部账号，预检要求 `tables.site_operations_v2=true`。发布前核对[玩家更新日志和运营设置](SITE_OPERATIONS.md)。预检还须覆盖上述表及 RPC，按 [迁移契约](../contracts/production-database.v2.json) 逐项核对。
3. 配置目标环境变量后运行 `npm run database:preflight`，确认恢复命令结果、终局事实/outbox、平台命令回执/审计表及对应 RPC 均存在；
4. 在 `/etc/hero-rush-v2/server.env` 配置至少 32 字节的稳定 `BATTLE_RESUME_TOKEN_SECRET`；
5. 运行 `npm run verify:release`；正式服务器会在构建后再绑定当前卡图版本生成并验证发布清单。

迁移必须按编号顺序应用；004 依赖 003 的恢复结构，005 引入用户/牌库版本字段和受治理平台写入口，006 提供只读 Schema 预检。该密钥必须在 release 之间保持不变且不得进入前端环境。缺少迁移或密钥时停止发布；不要降级到仅内存恢复，也不要把旧活动记录或旧版本回放强行改算为当前版本。

### 配置 GitHub

仓库需要以下 Actions Secrets：

| Secret | 内容 |
|---|---|
| `PROD_HOST` | 正式服务器地址 |
| `PROD_USER` | 固定为 `hero-deploy` |
| `PROD_SSH_KEY` | 专用部署账号的 SSH 私钥 |
| `PROD_SSH_KNOWN_HOSTS` | 人工核对指纹后的正式服务器 SSH 主机记录 |

不要只根据一次未经核对的 `ssh-keyscan` 输出建立信任；应通过服务器控制台或供应商面板核对主机指纹。

## 安全与存储边界

- GitHub Actions 只向服务器发送一个已经通过门禁的 40 位提交 SHA。
- 发布器拒绝不属于 `origin/main` 历史的提交。
- 仓库代码和 npm 构建不以 root 身份运行。
- Nginx、systemd、sudoers、SSH forced-command 和发布器本体只由一次性 root 初始化更新。
- 每个 release 使用 `npm ci` 和锁文件构建，构建后移除开发依赖。
- 生产构建与 `git archive` 均排除 `public/cards`，卡图使用独立内容寻址资产库，不在 release 中重复保存 500+ MiB 卡图。
- release 数量固定为最近三个，不会随每次发布无限增长。
- 程序发布器不应用或回滚数据库迁移，也不自动切换维护状态；备份、数据恢复和维护授权见 [`PRODUCTION_RECOVERY_AND_ROLLBACK_V2.md`](PRODUCTION_RECOVERY_AND_ROLLBACK_V2.md)。

## 故障排查

- **测试与构建失败**：修复代码或测试后重新运行；不会连接正式服务器。
- **缺少部署配置**：检查四个 GitHub Secrets、前后端两份 env 文件及 `server.ready`。
- **已有正式服发布正在执行**：等待前一个工作流完成后重试。
- **提交不在 origin/main 历史中**：先把提交合并并推送到 `main`，或选择以前成功发布的 SHA。
- **失败版本保留**：线上已自动回滚；检查失败 release 中的 `STATUS` 和 `server-smoke.log`。
- **页面正常但登录不可用**：检查 `frontend.env` 与 `/etc/hero-rush-v2/server.env`。
- **页面正常但 V2 无法连接**：检查 `/api/health`、`hero-rush-v2-relay.service` 和 Nginx 的 `/ws/` 代理。

旧 `deploy-hero.ps1` 所代表的 `hero.grand-umi.com` 直连 root 流程已经从当前工作树移除，不作为 V2 的默认或降级部署方式；历史实现仍可从 Git 读取。
