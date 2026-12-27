# P8 生产启用与数据库验收

状态：2026-09-27 代码侧准备中。本文不构成正式数据库迁移、维护切换或部署授权。

## 目标

把 P3—P7 已验证的程序契约落实到真实数据库与运行环境，并保留可核验的备份、迁移、恢复和发布证据。

## 批次

1. **代码侧预检**：`npm run database:contract` 静态验证迁移序列、表、RPC、生产失败关闭和环境变量样例。
2. **隔离环境预检**：依次应用 003—006 后，以 Service Role 运行 `npm run database:preflight`。脚本只调用只读 Schema 检查函数，不打印密钥、不写业务数据。
3. **隔离恢复演练**：从明确备份恢复，验证认证、牌库、收藏、活动对局、终局事实、outbox 和平台写审计。
4. **正式迁移**：单独授权维护、备份、003—006 迁移和只读验收。
5. **程序发布**：只有收到“部署”或等同指令后，才执行正式发布链路。
6. **解除维护**：迁移或部署成功不会自动解除维护，必须再次授权。

## 自动证据

- `contracts/production-database.v2.json`：迁移顺序、必需表、RPC 和环境变量。
- `006_production_readiness_v2.sql`：仅限 Service Role 的只读 Schema 报告。
- `scripts/check_database_migration_contract.mjs`：不联网的仓库契约。
- `scripts/preflight_database_v2.mjs`：显式配置目标环境后的远端只读检查。

## 退出条件

- 隔离环境使用真实备份身份完成恢复和顺序迁移；
- Schema 报告 `ready=true`；
- 对局恢复、终局事实、outbox 和平台写治理查询级验收通过；
- RPO、RTO、负责人、回滚点和演练时间有记录；
- 正式环境的维护、迁移、部署和解除维护分别获得授权。
