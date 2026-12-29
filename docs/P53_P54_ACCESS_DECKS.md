# 第四批：账号、后台和完整卡组

2026-12-29 · P53.1 / P53.2 / P54.1。本地专项验收，不代表已部署。见 [对战台账](BATTLE_BACKLOG.md)。

## 玩家侧

- 仍然使用用户名登录。个人页 → 生成恢复链接 → 核验当前密码 → 私下保存链接。它等同于重设凭据，不应交给客服、写进日志或附在工单里。有效期 90 天，仅一次，再次生成使前一条失效。
- 打开链接，或登录 → 忘记用户名或密码 → 粘贴链接或凭证 → 重复输入新密码（10–128 位）。成功后显示用户名，重新登录并生成新链接。链接片段读取后从地址栏移除，服务端只存摘要。数据库先原子消费凭证，再调用账号服务；账号被限制或后续服务异常时，已消费的链接不可重用。
- 用户名映射的内部地址不是收件邮箱。**未预先保存链接且已经忘记密码的旧账号无法使用本次自助恢复**，不允许凭昵称或用户名直接改密。上线前应提示现有玩家先生成链接。
- 组卡器和我的卡组共用发布校验。主卡组 50 张，冲击卡自动或手选 9 张；按主卡组、冲击卡顺序写入原 cards_json，按卡种读取。旧版没有冲击卡的记录保持自动；无法补回旧版本已经遗漏的手选信息，须从原构筑重新发布。普通玩家保留印次偏好，不获得高罕印次实战权限。

## 正式站部署后待办

2026-12-30 登记，未开工。待[正式站](https://hero-v2.grand-umi.com/battle)完成部署，按[发布流程](ONE_CLICK_DEPLOYMENT.md)通过 HTTPS、健康接口和双客户端 WSS 检查后再推进。

- 沿用 Supabase Auth，按 [Resend 接入指南](https://resend.com/docs/send-with-supabase-smtp)配置免费 SMTP。届时核对[免费额度](https://resend.com/docs/knowledge-base/account-quotas-and-limits)、验证发信域名并设置发送频率上限。候选发件地址为 `noreply@hero-v2.grand-umi.com`。
- 开放真实邮箱注册，支持中英泰三语注册验证码、密码登录和邮件重置密码。保留用户名登录，接入 [Google 一键登录](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)。QQ 邮箱走普通邮箱流程，QQ 账号授权登录另行评估。
- 验收时实测 QQ 邮箱、Gmail、163 邮箱的到达率、验证码过期与重发、密码重置和 Google 登录回调。核对已有账号绑定后卡组、战绩、积分和外观归属不变。

## 后台与运维

沿用 ADMIN_USERNAME / ADMIN_PASSWORD_SCRYPT。可选 ADMIN_SUPPORT、ADMIN_REFEREE、ADMIN_EFFECTS、ADMIN_OPERATIONS 四组前缀分别配置 _USERNAME 和 _PASSWORD_SCRYPT，每组使用不同用户名，无需启用全部角色。不得把后台凭据或服务端密钥写入客户端配置。未创建线上账号。

| 身份 | 允许的业务操作 |
| --- | --- |
| 主管理员 | 全部 |
| 客服 | 完整用户名查询、确认用户后填写原因限制或解限 |
| 裁判 | 工单和录像复核 |
| 卡效审核 | 查看原子、实现和效果注册信息，不授权修改线上卡效 |
| 运维 | 运行状态、维护开关及最近 30 条账号与维护审计 |

维护原因会对玩家公开，解除原因仅供内部留痕。开启时取消排队、暂停匹配、新私人房及再战，已开局和观战不因维护主动断线。公告轮询间隔 30 秒。解除后玩家重新排队。封禁或改密时关闭本实例对应玩家的连接，不保证所有既有第三方访问令牌立即失效。按单对战服务实例设计，多实例需另行验证状态传播。

## 验证与发布前置

- 14 文件 / 88 项专项通过。本机 HTTP、WebSocket 搭配替身账号服务验证密码复核、换发、过期、并发一次性消费、角色越权拒绝、限制与解限、审计、暂停→拒绝加入→解除→双端匹配。见 server/test/access-controls.test.ts。
- src/__tests__/publishedDeckRoundTrip.test.ts 以 SD01 主卡组、BP01-121 × 6 和 SD03-019 × 3 验证发布载荷、公开详情解析、分享码、导入、本地存取和服务端开局校验。模拟平台写入，未在生产发布卡组。
- 数据库静态契约含 011 共 37/37。node scripts/check_account_sql.mjs 使用本地 PGlite 验证角色隔离、过期与一次消费、审计不可删。加入 011 前的回放保留与工单 SQL、前端和平台边界通过。共享工作区的全量检查另见台账，未做真人账号或浏览器端到端验收。
- 16:02 联验：001–010 隔离恢复已通过，加入工单线 011 后 node scripts/p50_restore_drill.mjs 在删除约束时报 42704。隔离重放 008 查询 pg_constraint 得到 match_issues_v2_check，而 011 当时引用 match_issues_v2_issue_check。修正后需重跑完整迁移和恢复，不可跳过 011。应用测试 679/682：两处观战恢复取到了人数通知而非视图，一处排位名称预期 Alice 实为 Player。类型检查已通过，verify:batch 停在 facts:contract。以上为共享工作区当时结果，未修改协作者测试。
- **部署前必须先确认目标库迁移顺序，按契约依次执行 010_account_controls_v2.sql 及后续迁移 并通过预检**。服务启动读取维护表。核对 SUPABASE_URL、SUPABASE_ANON_KEY、SUPABASE_SERVICE_ROLE_KEY、管理端来源和 HTTPS 反向代理，验证 /api/access、/api/recovery/* 和 /api/admin/* 转发与限流。未配置账号库时恢复与账号管理不可用，临时模式维护状态不跨重启。
- 联验：用隔离账号实测旧链接失效、改密后登录、限制后拒绝重连、解限恢复；复核维护开关与重启保持、公开直链复制并开局、普通用户印次；协作分支合拢后重跑 npm run verify:batch。不得将本报告当作部署或数据库变更授权。

参考：[Supabase 管理端账号更新](https://supabase.com/docs/reference/javascript/auth-admin-updateuserbyid)、[OWASP 找回密码指引](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)。
