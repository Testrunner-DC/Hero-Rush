# Hero-Rush 卡图资产管线

## 目标与边界

本管线参考 GrandUMI 的“原图外置、派生图分档、图片独立同步”方案，并采用 Legion12 的内容寻址、原子 manifest、长缓存和版本回滚设计。

- Git 只保存代码、卡牌数据、管线和发布清单契约，不再把持续增长的二进制当作普通源码管理。
- 中文原图、英文索引和生成物默认位于仓库同级 `F:\Projects\Hero-Rush\assets`。已提供的英文原包按只读方式引用，保留在同级 `downloads` 目录。
- 迁移期间 `public/cards/` 仍保留为兼容兜底；删除 Git 当前版本中的旧卡图和历史减重必须分别验收、分别批准。
- 图片发布与代码发布分离。任何 manifest、对象或公网缓存头不完整都会阻止图片切换，但不会影响旧图兜底。

## 目录结构

```text
F:\Projects\Hero-Rush\
├── app\                         # Git 工作树
├── downloads\en-official-20261227\  # 用户提供的英文原包，保留清单和原始目录
└── assets\                      # 不属于 Git
    ├── original\                # 中文原图归档，管线永不自动删除
    │   ├── english-archive.json # 指向英文原包的相对路径和内容摘要
    │   └── en\                 # 可选英文原图，按精确印刷 ID 命名
    ├── store\objects\           # SHA-256 内容寻址派生对象
    ├── releases\<assetVersion>\ # 历史 manifest，默认保留 3 版
    ├── current\                  # 当前 manifest 与 preload
    ├── current.json              # 当前版本指针
    └── transfer\                 # 可重建的上传临时包
```

P40 起，构建命令默认使用 `webp-v2-70-74-77`，三档 WebP 质量依次为 70、74、77，最大宽度保持不变。原始文件的 SHA-256 写入 `sourceHash`。对象键 `contentHash` 为字符串 `encoding:sourceHash` 的 SHA-256。相同原图与编码只存一次，改编码后使用新地址，避免命中旧缓存。旧版没有这两个新增字段时，原图指纹就是对象键。

使用 `build --stage-only` 可以生成版本并保留现用清单。正式切换本地清单前，普通 `build` 会先审计候选版本。使用 `build --legacy-encoding --stage-only` 可在相应卡表下重建旧地址。回收前先运行 `prune --keep 2`，检查现用和需保留版本。原图和下载包不在回收范围内。

对象路径不含卡名或卡号。

```text
objects/<哈希前两位>/<64位SHA-256>/thumb-240.webp
objects/<哈希前两位>/<64位SHA-256>/board-480.webp
objects/<哈希前两位>/<64位SHA-256>/detail-960.webp
```

三档用途：

| 变体 | 最大宽度 | 用途 |
| --- | ---: | --- |
| `thumb-240.webp` | 240px | 卡查、组卡器、卡组广场、起手小图 |
| `board-480.webp` | 480px | 对战场、手牌、基地 |
| `detail-960.webp` | 960px，不放大原图 | 悬停、侧栏、详情弹窗 |

## 卡图边界

构建时以透明度 128 为界测量卡体外接矩形。仅当有外部留白或图像横置时才采用 `webp-portrait-1-70-74-77`，去掉外围透明带，横图逆时针旋转 90 度，再按 746 ∶ 1041 生成三档。保留圆角和原图，不在浏览器逐帧读像素。其他印次复用既有内容地址，展示时填满同一规格的容器。短卡仍只在战场布局中裁切，详情使用整卡。

## 英泰共用一张英文卡图

### P20 按清单登记英文原包

在仓库根目录运行以下命令。首条命令预检，第二条写入外置索引。后两条生成三档图并检查本机当前版本。整个流程只读本机原图，不访问清单中的外部地址。

```powershell
.venv\Scripts\python.exe -B scripts/import_english_faces.py ..\downloads\en-official-20261227 --official
.venv\Scripts\python.exe -B scripts/import_english_faces.py ..\downloads\en-official-20261227 --official --apply
.venv\Scripts\python.exe -B scripts/card_asset_release.py build --concurrency 6
.venv\Scripts\python.exe -B scripts/card_asset_release.py audit
```

保持一个 5177 开发预览，使用本机已有的 Playwright 和 Chrome 运行 `node scripts/smoke_english_archive.mjs <Playwright目录> <Chrome可执行文件>`。测试检查三语图档路径、BP01-050-R 详情实际加载的图片，以及中文归档的异画与待确认印次。此项测试需要已构建的中英文资源。

导入时逐文件核对字节数和 SHA-256。匹配的印次还要通过卡号、角色数值与颜色或冲击点类型、PNG 解码、尺寸和图稿抽样检查。图稿比较只使用去除边缘、排除文字区的小样。生成物保留完整卡面。异罕贵或同号多图的人工判断绑定本批清单摘要，其他清单不会沿用这些决定。详见[本批核对记录](CARD_REFERENCE_AUDIT.md)。

原包中 852 张图片合计 1,621,112,054 字节，属于现有下载目录，独立于 `assets/original` 存储统计。重建时需要保留该目录和清单。备份时应一并保留。前端只读取派生图和发布清单，索引和原包路径不会进入发布清单。重建会核对清单和已登记图片的摘要，冲突或变动时中止，保留当前版本。复核新批次时先将旧索引备份到外置归档，再显式登记新批次。

### 逐印次补充本地英文原图

将本地素材目录作为参数传给 `scripts/import_english_faces.py`。脚本默认预检，添加 `--apply` 才写入外置归档。仅扫描目录第一层的受支持图片。按印刷 ID 核对竖版、扩展名、实际解码及哈希。图片内容与语言仍须人工确认。重复编号、未知编号、同名内容变化均需先处理。原图导入完成后按下文构建和审计。

```powershell
.venv\Scripts\python.exe -B scripts/import_english_faces.py "D:\HRA-inbox\en"
.venv\Scripts\python.exe -B scripts/import_english_faces.py "D:\HRA-inbox\en" --apply
```

1. 用户提供的英文图片置于 `F:\Projects\Hero-Rush\assets\original\en\`，例如 `BP01-050-R.png`。文件名主体须与 `public/cards.json` 的 `id` 完全一致，包含罕贵度和全角标记。支持 PNG、JPG、JPEG、WebP。仅提供某一印次即可，无需改动目录或其他语言。未知 ID、同一印次多文件或链接路径会阻止离线构建。
2. 本机 Vite 开发模式下刷新页面即可检查缺图补入结果。仅回环连接可读取清单登记的预览文件。已发布的英文分档优先，替换已发布版本时须重建清单。本机临时资源不会传给 CDN、写入 Git 或打包进前端。
3. 运行 `npm run cards:assets:build` 和 `npm run cards:assets:audit` 生成并检查外置资源。测试可运行 `.venv\Scripts\python.exe -B -m unittest scripts.test_card_asset_release`。清单中的 `variants` 保留中文，`localized.en` 给出三档路径，`localizedMetadata.en` 记录来源哈希、尺寸和派生字节数。版本计算纳入英文来源，旧中文清单仍有效。
4. 同一文件跨语言及印次按 SHA-256 只保留一组分档。生成、传输清单、服务端检查、审计和历史回收均须计入英文对象。英文和泰文共享资源，不生成泰文副本或短卡图。
5. 查卡、构筑、导出及对战均按印刷 ID 选图。中文优先中文图，英文与泰文优先英文图。缺图或各档均加载失败时，另一语言只能提供同一印次上部插画，卡面文字按设置排版。详情不能跨语言切换。卡外说明随语言切换。导出为保证画布可读，仅绘制同源图片。

### 按清单登记审核通过的中文原图

对于目录中原先只绑定英文原图的印次，可以从同级 `downloads` 登记已审核的中文归档。先做只读预检，再登记并生成候选版本。

```powershell
.venv\Scripts\python.exe -B scripts/card_asset_release.py register-chinese "..\downloads\zh-official-20261228"
.venv\Scripts\python.exe -B scripts/card_asset_release.py register-chinese "..\downloads\zh-official-20261228" --apply
npm run cards:assets:build -- --stage-only
npm run cards:assets:audit -- --manifest "..\assets\releases\<assetVersion>\card-assets.manifest.json"
```

只读取归档 `images` 中状态为 `ready` 的条目。登记写入 `original/chinese-archive.json` 记录原包及清单哈希，构建复验每张图的哈希。中文图使用 `variants`，原有英文图使用 `localized.en`，印次 ID 和卡文沿用卡牌目录。本批登记 298 个印次。归档 `BINDINGS.md` 记录了 CB01-007-CR-v1 的中英文异画及各自来源，LP01-078-MR 仍按待确认印次使用英文图。本机已启用清单 `652d43106db0ba452ffaf83a7f57a4ddb1e2f426599a54085f3ade0f881fc2a5`，三档派生图共 294,919,180 字节。现用清单与审核过的候选文件逐字节一致，已保留上一版 `b5b8ea91`。此切换仅限本地。

## 本地流程

首次建立外置库：

```powershell
npm run cards:assets:archive
npm run cards:assets:build
npm run cards:assets:audit
npm run cards:assets:publish
```

其中 `cards:assets:publish` 默认只是预演，不连接服务器。只有明确执行下列命令才会上传并切换线上资产：

```powershell
pwsh -NoProfile -ExecutionPolicy Bypass -File scripts/publish_card_assets.ps1 -Upload
```

每次新卡更新的顺序：

1. 同步官方数据并完成透明边框裁切、尺寸标准化。
2. `cards:verify` 验证兼容图片与 `cards.json`。
3. `cards:assets:archive` 将新源图复制到外置唯一归档。
4. `cards:assets:build` 仅生成新增内容哈希对应的三档对象，并原子发布 manifest。
5. `cards:assets:audit` 逐张核对卡号、哈希、路径、尺寸、格式和总体积。
6. `cards:assets:publish` 查看增量上传规模；获得发布授权后才加 `-Upload`。

## 前端降级与缓存

卡图由 `src/lib/cardAssets.ts` 统一解析，网页通过 `src/components/CardImage.tsx` 使用。每个语种先尝试目标尺寸及同语种的其他尺寸，每个尺寸内按以下顺序加载。旧图与占位只在所有分档之后使用。

1. 配置的 CDN 内容寻址对象；
2. 同源 `/card-assets/` 内容寻址对象；
3. 当前 `image_url` 兼容图；
4. 内置 SVG 占位。

详情图还会依次回退到对战图和缩略图。清单请求 5 秒超时。页面仍有卡图等待清单时，共用一个重试计时器，首次等待 15 秒，后续逐步延长至 120 秒，全部离开后停止。失败的单图路径在内存中暂避 15 秒，最多保留 256 条。旧版英文预览路径还需核对规范化后的印刷 ID。

查卡列表、侧栏和弹框以印刷 ID 定位同一张图。预加载完成后，首帧直接读取该印次的图片地址。以印刷 ID、用途、卡面语言及旧图路径为键，最多缓存 96 组候选地址。短卡上下两处共用一组地址，前端不另存一份短图。移动端隐藏侧栏延迟加载。

2026-12-27 在 5177 本机预览中，BP01-002 从 UR 切换至 MR 后，依次选择中文、英语、泰语、中文均保留 MR。缩略图宽 240 像素，详情使用 960 档，原图宽度 746 像素，未被放大。现有本机清单的英语与泰语均使用缺图回退。

[双客户端脚本](../scripts/smoke_preview_battle.mjs)还会启动两个独立的无痕会话，仅在浏览器内替换该印次的英文资源响应。测试图可用时检查英语、泰语使用相同图片，隐藏叠字层。测试图返回 404 时检查两种语言回退到同一印次的中文图，确认原图未被摘要覆盖。不写入资源目录，也不计入英文原图覆盖率。

- 哈希对象：`Cache-Control: public, max-age=31536000, immutable`
- manifest/preload：`Cache-Control: public, max-age=300, must-revalidate`

`npm run cards:assets:contract` 会阻止新的 React 卡图入口绕过统一组件。

## 发布与回滚

服务器脚本 `server/publish-card-assets.sh` 会：

1. 校验受控 incoming 路径、压缩包 SHA-256 和内部路径；
2. 拒绝符号链接、路径穿越、错误哈希、缺图或大小不匹配；
3. 在文件锁内复用已有不可变对象并加入新对象；
4. 写入独立发布目录，然后原子切换 `current`；
5. 将 `dist/card-assets` 指向共享活动版本。

回滚只需把服务器 `current` 原子指回上一版 release。对象按内容寻址，回滚不会覆盖或重传二进制。

## 存储治理

- 原图预算：650 MiB。
- 派生对象预算：300 MiB。
- manifest 历史：最近 3 版。
- 传输缓存预算：320 MiB，可随时重建。
- `npm run cards:assets:prune` 永远是只读预演。
- 只有显式执行 `card_asset_release.py prune --apply` 才会删除未被保留版本引用的派生对象；不会删除 `original/`。
- Git 历史重写不属于本管线，仍需项目经理单独批准强推窗口和备份方案。

## 2026-08-29 首版结果

- 卡牌变体：456/456。
- 唯一源对象：456。
- 三档派生文件：1,368。
- 派生对象总量：130,113,176 字节，约 124.08 MiB。
- 相对兼容原图约 505.64 MiB，网页发布卡图减少约 75.5%。
- 版本：`a1b0baf911e0fe9ff4e1b778f47e1a9f28c25372880ed6ac94bbe7ec253e6f67`。
- 全量审计：通过。
- 服务器 SSH 检查：连接超时，因此尚未上传、切换或验证公网缓存头。
