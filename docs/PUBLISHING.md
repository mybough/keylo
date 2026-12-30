# 发布 Keylo 插件（给其他人使用）

本文按当前 DSH `0.2.2-rc.5` 的插件机制说明如何把 `piano-studio` 发布出去。依据：DSH 内置 `dsh-doc` 的 `plugin-development.md`、`host-plugin.md`、`plugin-details.md`，以及 `@deepseek-ai/dsh-plugin-manager`、`@deepseek-ai/dsh-plugin-market`、`@deepseek-ai/dsh-plugin-market-index` 的 README/类型定义。

> **当前状态（2026-12-30）**：发布准备已基本完成——公开包名 **`@mybough/keylo`**（npm 以 `keylo` 与 `keyv` 过相似为由拒绝无 scope 名，官方建议改用 `@mybough/keylo` 并 `--access public`；该 scoped 名查 npm 为 404 可用）、版本 **1.0.0**、`MIT` 许可、`author: mybough`、`engines.dsh: >=0.2.2-rc.5`、去掉 `private`、删除机器相关的绝对路径、默认数据目录为 `$DSH_HOME/piano-studio`；新增首启采样包自动下载/校验/解压（`lib/sample-pack.js`，Host 已接入，含单测与首启集成测试）；已构建采样包（750,791,789 字节 ≈ 716 MB，SHA-256 `3af757391b6f88868164b007c50bc25e9c77dcf7d09d57905c263286166377ac`）。
>
> **维护者发布前还需**：① 创建公开 GitHub 仓库并上传采样包到 Release；② 填写 `cordis.patch.yml` 的 `samplePackUrl` 与 `package.json` 的 `repository/homepage`；③ 本机 `npm login` 后执行 `npm publish`。下文是完整流程与依据。

## 0. 发布形态总览

DSH 里“别人能用”有三条路，按省事程度排序：

| 方式 | 用户怎么装 | 适合 |
| --- | --- | --- |
| **A. npm 公开包** | Plugins 页面 Add plugin / `plugin_manager install_bundle` 填 `包名@版本` | 最标准、可更新；配合自建 market index 可进 Discover |
| **B. Git 仓库（commit 固定）** | `install_bundle` 填 `git+https://…#<40位commit>&path:/…` | 不想发 npm、想直接开源 |
| **C. 本地目录 / zip** | 解压后 Plugins 页面选目录，或 `install_bundle` 填绝对路径 | 给朋友/内测；当前 `link:` 就是这种 |

**Discover 没有官方索引**：DSH 文档明确“There is no official index; Discover lists only the index sources the user adds”。想让别人在 **Plugins → Discover** 里搜到，需要你自己托管一个 **plugin market index JSON**（格式 1），让用户开启 **Custom plugin indexes** 后添加你的 index URL。见第 4 节。

## 1. 发布前必须处理的清单

### 1.1 包名、private、元数据（已完成大部分，仅剩仓库 URL）

- [x] `package.json`：`name: "@mybough/keylo"`、`version: "1.0.0"`、`license: "MIT"`、`author: "KeyloAI"`、`keywords`、`engines.dsh: ">=0.2.2-rc.5"`；去掉 `private`。
- [x] 改名同步：`cordis.patch.yml` row `name: '@mybough/keylo'`、`client.js` 模块 id `@mybough/keylo`、开发 profile 已迁移为 `@mybough/keylo`（link 本地包，active）。注：无 scope 的 `keylo` 被 npm 以“与 keyv 过于相似”拒绝发布，因此按 npm 建议改用 `@mybough/keylo`（`--access public`）。
- [x] `LICENSE`（MIT，2026 mybough；附采样 CC0 / 谱号公共领域说明）。
- [ ] `repository` / `homepage`：等你给 GitHub 仓库 URL 后补进 `package.json`（npm 详情页会显示）。
- [ ] 发布前 `npm pack --dry-run` 复核文件清单（当前 `files` 含 `LICENSE`、`docs`、`vendor`、`tests`；`vendor/examples/sample-45s.pdf` 约 5 MB，如想更小可去掉 `vendor` 或 examples）。
- [x] 数据目录：默认 `$DSH_HOME/piano-studio/{samples,outputs}`；开发时如需复用已有数据，可把采样/作品放到该目录，或用 `sampleDir`/`outputDir` 指向现有目录。

### 1.2 采样（已实现“单独托管 + 首启自动下载”）

- [x] 采样包：`piano-studio-data/dist/keylo-samples-1.0.0.tar.gz`（355 个条目：352 WAV + LICENSE + meta-piano.sfz + SHA256SUMS；750,791,789 字节 ≈ 716 MB；SHA-256 `3af757391b6f88868164b007c50bc25e9c77dcf7d09d57905c263286166377ac`，同目录 `.sha256`）。
- [x] 下载器：`lib/sample-pack.js`（fetch 流式下载、SHA-256 校验、流式解 tar.gz、防路径穿越、成功后原子替换）；`index.js` 已接入：`cordis.patch.yml` 的 `samplePackUrl`/`samplePackSha256`/`autoDownloadSamples`；状态接口返回 `samples.download` 进度；首启/生成前自动下载；UI 显示下载进度并自动轮询；下载失败可重试。
- [x] 测试：`tests/sample-pack.test.mjs`（4 pass：下载/校验/解压/进度、SHA 不匹配、HTTP 错误/空包/路径穿越、PAX 头）；`tests/host.test.mjs` 新增首启自动下载集成测试（4 pass）。
- [x] 配置默认值：采样 `$DSH_HOME/piano-studio/samples`、输出 `$DSH_HOME/piano-studio/outputs`；`cordis.patch.yml` 已删除绝对路径。
- [ ] **发布前操作**：把 `keylo-samples-1.0.0.tar.gz` 上传到 GitHub Release（建议 tag `v1.0.0`），把下载地址填到 `cordis.patch.yml` 的 `samplePackUrl`（形如 `https://github.com/mybough/keylo/releases/download/v1.0.0/keylo-samples-1.0.0.tar.gz`）。`samplePackSha256` 已预填；如重新打包必须同步更新 SHA。重新生成采样包：`node tools/build-sample-pack.mjs <samplesDir> <outDir>`。
- 说明：GitHub Release 单资产上限 2 GB，716 MB 可以；不要上传到 npm 包。用户首次打开插件/生成时会自动下载并显示进度（约 850 MB 解压后）；若用户已有采样目录则直接使用、不下载。

### 1.3 运行时/隐私/安全

- [ ] 插件不内置任何 DeepSeek 凭证；运行时用 **用户自己的 DSH 默认模型/账号**（当前实现即如此），每次生成消耗用户额度。README 与 `meta.description` 已说明。
- [ ] 原始 JSON/提示词只写本地输出目录；API 不返回（已实现并测试）。
- [ ] 输出目录默认在用户 `$DSH_HOME/piano-studio/outputs`；README 写明“删除输出目录即可清理”。
- [ ] 安装的 Host 插件在 DSH 进程内运行、不在 workspace 沙箱里；发布说明里提醒用户只安装信任来源的包（第三方 market index 未签名）。
- [ ] 用 `npm pack` 后检查没有把 `piano-studio-data/outputs`（含用户作品）或任何 `.env`/凭证打进去。

### 1.4 验证

- [ ] `npm pack` 后在**干净环境/另一台机器**安装测试：新 profile → 安装包 → 采样就位 → 登录 DeepSeek → 生成 45s/90s → 下载 WAV/PNG/PDF → 检查 Keylo/KeyloAI 元数据。
- [ ] 测 5 分钟曲目（长输出/超时/Token）。
- [ ] 刷新/重启 DSH 后确认插件与侧栏入口仍在。
- [ ] `tests/` 全通过（score 73 / render 21 / composer 13 / engrave 17 / host 3；UI harness 通过）。

## 2. 方式 A：发布到 npm（推荐）

1. 完成第 1 节剩余项（GitHub URL / samplePackUrl；npm 账号由你登录）。
2. 登录并发布：

```powershell
cd keylo
npm login
npm pack --dry-run          # 检查清单/大小；确认名字 keylo、版本 1.0.0
npm publish --access public # 公开包；若 npm 提示 keylo 已被占用请先用 npm view @mybough/keylo 确认
```

3. 验证：`npm view @mybough/keylo version dist.tarball`。
4. 用户安装（任选其一）：
   - DSH Web：**Plugins** → **Add plugin** → 输入 `@mybough/keylo@1.0.0`；
   - 或让 agent 调 `plugin_manager` `action: install_bundle`，`target: "@mybough/keylo@1.0.0"`；
   - 或使用当前 DSH 版本提供的 `dsh plugin` 命令（以 `dsh plugin --help` 为准；例如 `dsh plugin --profile <profile> add @mybough/keylo@1.0.0`）。
5. 首次使用：打开侧栏「钢琴工坊」；插件会从 `samplePackUrl` 自动下载采样包（约 716 MB 压缩 / 850 MB 解压）并校验、解压到 `$DSH_HOME/piano-studio/samples`，状态条显示进度；完成后即可生成。若用户已有采样，则跳过下载。
6. 后续发版：改版本号（SemVer）→ `npm publish` → 用户 Plugins 页 **Update**（registry 安装的 bundle 支持版本更新；替换已安装包后按 DSH 提示可能需要重启 DSH 才加载新 JS 生成）。

> 当前 DSH 的 registry 回退顺序：配置的 registry → `https://registry.npmmirror.com/`；国内用户可配镜像。包名/版本/`engines.dsh` 必须与 npm 上一致。

## 3. 方式 B：GitHub / Git 仓库

1. 把包（package root）推到公开仓库；如果包在子目录，记下 POSIX 相对路径。
2. 用户安装时使用**固定 commit** 的 spec（DSH market 的 git 安装就是这种形式）：

```text
git+https://github.com/<org>/<repo>.git#<40位commit SHA>&path:/<子目录可选>
```

`plugin_manager` `install_bundle` 的 `target` 填这个 spec；GitHub 仓库也支持 `github:<org>/<repo>#<commit>` 形式（以插件管理器实际接受为准）。Git 安装要求 40 位 commit 固定才可被 `updateBundle` 更新；分支/标签一般不能自动更新。
3. GitHub Release 里同时上传采样 zip（如果采用第 1.2 节方案 1），README 写下载/放置步骤。
4. 如果通过自建 market index 发布，`source` 写成 `{"type":"git","url":"https://github.com/<org>/<repo>","commit":"<40位>","path":"<子目录>"}`。

## 4. 方式 C：自建 plugin market index（进入 Discover）

DSH 没有官方索引；用户需在 **Plugins → Experimental plugins → Custom plugin indexes** 打开后，到 **Discover** 添加你的 index URL。你的工作：

1. 把包发到 npm 或公开 Git 仓库（见方式 A/B）。
2. 托管一个合法 JSON（格式 1）到最终 HTTPS 地址（GitHub Pages / raw.githubusercontent.com / 自有静态站；**不能有重定向**，不能带凭证/片段；默认上限 128 MiB，缓存 10 分钟）。
3. 在 README/主页告诉用户：开启 Custom plugin indexes → Discover → 添加 `https://…/index.json`。

最小示例（字段按 `dsh-plugin-market-index` 的 `src/types.ts` 与校验规则整理；`title/description` 可用字符串或 `{en, zh}`，对象必须含 `en`；`publishTimestamp` 是 Unix 秒；`icon` 可用绝对 URL 或 data URL；`engines.dsh` 可省略）：

```json
{
  "format": 1,
  "title": { "en": "Keylo plugins", "zh": "Keylo 插件" },
  "description": { "en": "Piano composition for DSH by KeyloAI", "zh": "KeyloAI 的 DSH 钢琴作曲插件" },
  "metadata": { "categories": {}, "labels": {}, "sortKeys": {} },
  "plugins": [
    {
      "name": "keylo",
      "title": { "en": "Keylo", "zh": "钢琴工坊" },
      "description": {
        "en": "Chat-style piano composition with real Meta Piano samples, colored roll, pure-black staff PDF, and token usage.",
        "zh": "聊天式 AI 钢琴作曲：真实 Meta Piano 采样、彩色钢琴卷帘、纯黑五线谱 PDF、Token 用量。"
      },
      "icon": "https://raw.githubusercontent.com/mybough/keylo/main/icon.svg",
      "author": "mybough",
      "homepage": "https://github.com/mybough/keylo",
      "repository": { "url": "https://github.com/mybough/keylo" },
      "metadata": { "keywords": ["piano", "music", "ai", "composition"], "labels": [], "sortKeys": {} },
      "versions": [
        {
          "version": "1.0.0",
          "publishTimestamp": 1798588800,
          "source": { "type": "npm" },
          "engines": { "dsh": ">=0.2.2-rc.5" }
        }
      ]
    }
  ]
}
```

注意：

- `versions` 必须非空且按 SemVer 降序；`name` 在 index 内唯一，且必须等于 npm 包名（或 Git 包 manifest 的 name）。
- 若 `source` 用 Git：`url` 为规范 https 仓库地址、`commit` 为 40 位小写 SHA、`path` 为相对 POSIX 子目录。
- `icon` 相对路径按 index URL 解析；建议用绝对 HTTPS 或 data URL。
- 发布前用当前 DSH 的 `@deepseek-ai/dsh-plugin-market-index` 的 `parseMarketIndex` 校验（或在 DSH Discover 里直接加 URL 试装）；`metadata` 根对象与插件 `metadata` 都保留；`category`/`labels`/`sortKeys` 若引用，必须在 `metadata` 中声明。
- 索引**未签名**：index 里的 name/version 只是声明；实际安装的 manifest 决定包内容。第三方索引需要用户自行信任。
- 只改索引不会让用户自动看到；他们必须添加你的 index URL。想“内置可见”需要进入 DSH 官方分发，当前文档没有公开的官方索引提交入口——通常走 npm/Git 自建索引或联系 DSH 团队。

## 5. 方式 D：本地目录 / zip（内测最快）

- 把整个 `piano-studio` 目录（或打包 zip 解压后的目录）发给对方；对方在 DSH **Plugins → Add plugin** 选择该目录（或 agent `plugin_manager install_bundle` 填绝对路径）。
- 仍需解决采样：把 `samples` 放到对方 `$DSH_HOME/piano-studio/samples`，或让对方修改 `cordis.patch.yml` 的 `sampleDir`（注意绝对路径因机器而异）。
- 本地目录安装是 `link:` 语义：改代码后需重新加载/重启；不适合作为长期分发方式。

## 6. 推荐落地顺序（最省力）

1. 建公开 GitHub 仓库（如 `github.com/mybough/keylo`），把本目录推上去；创建一个 Release（如 `v1.0.0`），上传采样包 `keylo-samples-1.0.0.tar.gz`（以及 `.sha256`）。把仓库 URL 和 Release 资产 URL 填入 `package.json` 的 `repository/homepage` 与 `cordis.patch.yml` 的 `samplePackUrl`。
2. `npm login` → `npm publish`（公开包 `@mybough/keylo@1.0.0`）。
3. 验证 `npm view @mybough/keylo`；在全新 profile 安装 `@mybough/keylo@1.0.0`，确认首启下载采样、生成 45s/90s、KeyloAI 元数据。
4. 如需 Discover：托管 `index.json`（把示例里的 URL 换掉），让用户在 Plugins → Experimental plugins → Custom plugin indexes 打开后添加你的 index URL。
5. 每次发版：SemVer + npm publish + 更新 index 的 `versions`/`publishTimestamp`；若重新打包采样，更新 `samplePackSha256`/`samplePackUrl`。

## 7. 参考（本机安装的 DSH 0.2.2-rc.5 文档）

- `dsh-doc` → `references/plugin-development.md`、`host-plugin.md`、`plugin-details.md`
- `@deepseek-ai/dsh-plugin-manager` README（安装/更新/兼容/回退 registry）
- `@deepseek-ai/dsh-plugin-market` README（index 读取、Discover、detail 文件）
- `@deepseek-ai/dsh-plugin-market-index` `src/types.ts`（格式 1 字段）
- `@deepseek-ai/dsh-experimental-plugin-market-bundle` README（Custom plugin indexes 开关）

> 说明：以上是本机 DSH 版本的机制；不同 DSH 版本的安装/市场界面可能变化，发布前请用目标版本复核并做一次全新 profile 的安装测试。
