# 历史资料索引

## P39 后的仓库清理

以下文件可从提交 `8d04b5a` 读取。使用 `git show 8d04b5a:docs/rules/rulebook-v1.00-archive.md` 查看旧规则。

- `docs/rules/rulebook-v1.00-archive.md` 已由[当前规则基线](../rules/rulebook.md)替代。
- `scripts/build_precon.py` 曾按稀有度估算张数并覆盖 SD01、SD02。现有预组清单保留，扩充时需核对实际张数。
- `scripts/legacy/batch_process_cards.py` 使用旧工作区绝对路径。现行流程见[卡图管线](../CARD_ASSET_PIPELINE.md)。
- `public/` 中的 `favicon.png`、`favicon.svg`、`logo.png` 和 `illustration.webp` 已无页面引用。现用字标和站点图标共用 `public/hra.svg`。

## P0 清理记录

2026-09-27 P0 架构清理从当前工作树移除了已经与 V2 主线冲突的 V1 文档、规划、图表和旧部署入口。内容仍保留在 Git 历史中，没有改写仓库历史。

主要恢复基线：提交 `9c7a060`；`PM_HANDBOOK.md` 的最近版本可从提交 `365f2a2` 读取。

已退出当前入口：

- 根目录 `overview.md`；
- `docs/BATTLE_DEV_GUIDE.md`；
- `docs/BATTLE_ENGINE_EDITOR_MANUAL.md`；
- `docs/EDITOR_GUIDE.md`；
- `docs/PM_HANDBOOK.md`；
- `docs/incremental_prd.md`；
- `docs/incremental_design.md`；
- 旧 class/sequence Mermaid 图；
- `docs/system_design.md`；
- `docs/planning/` 下三份旧立项文档；
- V2 旁路建设时期的重构方案、完成性审计和统一验收单；
- 两份旧 Legion12 对照/差距审计和旧框架整改清单；
- 未被引用的根目录 `msa-fullpage.png`；
- 旧 `hero.grand-umi.com` root 直连部署脚本 `deploy-hero.ps1`。

恢复示例：

```powershell
git show 9c7a060:docs/BATTLE_DEV_GUIDE.md
git show 365f2a2:docs/PM_HANDBOOK.md
```

历史资料只用于追溯决策，不作为当前开发、测试或发布说明。当前入口为：

- `README.md`：项目使用入口；
- `ARCHITECTURE.md`：当前架构事实；
- `docs/HERO_RUSH_PHASED_ARCHITECTURE_TARGET.md`：分阶段目标；
- `docs/ARCHITECTURE-LOCK.md`：长期不变量；
- `docs/CORE-CONTRACT-CATALOG.md`：核心契约；
- `docs/PROJECT_STATUS.md`：当前状态；
- `docs/ONE_CLICK_DEPLOYMENT.md`：正式发布。
