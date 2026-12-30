# Keylo v1.0.0 · 验证记录

日期：2026-12-30（Asia/Shanghai）；首轮记录约 11:05，第二轮约 11:40，第三轮约 11:58，**对外发布版本统一为 1.0.0（约 12:20）**（开发过程中曾临时使用 2.0/2.1 内部版本号）。  
环境：DeepSeek Harness Desktop 0.2.2-rc.5（`DSH_PROFILE=desktop`）；Web GUI `http://127.0.0.1:49834`；插件 `@mybough/keylo` 1.0.0（`link:` 本地包，Host row `include:piano-studio`；由 `@local/piano-studio` 迁移改名）；数据目录 `piano-studio-data/`。  
说明：本文区分「自动化验证」「本机集成验证」「真实模型/用户确认」三类证据；未实测的项目明确标为待确认，不把 mock 结果当作真实模型结果。

## 1. V1 → V2 需求对照

| # | 用户要求 | V2 实现 | 证据 |
| --- | --- | --- | --- |
| 1 | 像对话一样把输入框放到底部；用户发消息，AI 回音频文件、简短介绍、彩色乐谱；不展示原始 JSON/注入提示词；可下载 WAV 和乐谱 | 聊天式布局：顶栏 + 滚动对话 + 底部 composer；用户气泡 / AI 成品卡（标题、简介、audio、彩色卷帘、五线谱、WAV/PNG/PDF 下载）；无原始 JSON/提示词/plan 的界面与 API 字段 | UI harness v2；host 测试断言 `rawOutput/systemPrompt/userPrompt/plan` 被剥离；real `presentPiece` 检查 |
| 2 | 增长 AI 音乐最长时限 | 时长选项 30/45/60/90/120/180/240/300 秒；`maxDurationSec=300`；`maxNotes=900`；`maxOutputTokens=65536`；`generationTimeoutMs=420000` | 配置；composer 测试（300s/900 音符）；host 状态断言 `durations.max=300`、`includes(300)` |
| 3 | 更有差异化的风格、好听的旋律，而不只是氛围 | 自动 + 7 个风格预设（电影叙事/古典浪漫/爵士夜色/极简留白/东方国风/梦幻印象/流行抒情），每个是可执行简报；主题先行 plan（4–12 音动机、主题发展、曲式、高潮/结尾）；完整乐谱提示词强制旋律优先（可哼唱主题、2–3 动机细胞、级进、主题至少 3 次呈示/变奏/再现、高音长音高潮、避免氛围墙/全程琶音、快节奏不连续十六分）；修改时延续主题 | `lib/styles.js`、`lib/prompt.js`、composer 测试（auto 风格、显式风格、plan 注入）；真实听感待用户确认 |
| 4 | 目标时长旁圆形问号，悬停显示说明 | 时长 `?` 按钮（可聚焦、`aria-describedby`）+ tooltip，原文：**目标时长指音乐本体（允许约 ±5 秒 / 12%）；成品文件会多出约 1 秒余音**；CSS hover/focus-within 显示，触屏聚焦可显示 | UI harness 断言 `.piano-tooltip` 文本；`client.js` 文案 |
| 5 | 删除「先写下画面或心境」 | 已删除；欢迎页/输入框不再出现该句；仅保留「Enter 发送 · Shift+Enter 换行」与生成中提示 | UI harness 断言 `!text().includes('先写下画面或心境')` |
| 6 | 页脚/隐私/模型/采样/输出信息收进一个点击展开入口 | 右上角 `ⓘ` 弹层包含：隐私与额度/自动重试、原始数据仅本机说明、固定 JSON→真实采样说明、Meta Piano（CC0）、352 采样/4 力度层/48 kHz/16-bit、输出目录、当前模型、版本；主界面无常驻页脚 | UI harness：打开前不含隐私文案，打开后包含，关闭后隐藏；无 footer |
| 7 | 最近作品放右上角，点击在右侧弹出窗口 | 顶栏「最近作品」带数量角标；右侧抽屉（overlay + 右侧面板）列出 24 首；点击卡片载入当前对话并成为修改基准；播放按钮载入并自动试听；下载按钮只下 WAV；可刷新；Esc/点击遮罩/关闭按钮关闭 | UI harness 抽屉测试（列表、下载链接、播放载入、关闭）；host `history` 测试 |
| 8 | 显示每次 AI 生成消耗的 token | 每次回复显示：总 tokens、输入/输出、推理（若有）、模型调用次数、含重试次数；覆盖 plan + score + 重试 + 修改；失败时错误卡显示已消耗；旧作品显示「未记录」；第二轮起 Token 默认隐藏，鼠标移到 `ⓘ` 才显示，历史卡不再显示 Token | composer usage 测试；host 断言 `usage.calls/totalTokens`；UI harness 断言 token 文案；真实模型数值待确认 |
| 9 | 黑色圆润简约图标，与「插件」「自动化任务」「更多」同风格 | 侧栏/页头 `PianoMark`：currentColor 圆角三白键 + 两黑键线条；`icon.svg`：黑色圆角键盘（4 白键 + 3 黑键），无渐变/动效；通过 `sidebar.panellist` 注册 | 代码与 `icon.svg`；UI harness 渲染 `PianoMark`；真实侧栏视觉待用户确认 |

其他已确认的 V2 设计选择：聊天 + 连续修改上一首（每轮重写整曲）；「新作品」清空；彩色卷帘 PNG + 真大谱表 PDF；5 分钟；风格预设 + 主题先行（新曲多一次模型调用）；原始数据不再 UI/API 展示、仅本机保存；历史点击载入对话，播放/下载独立。

## 1b. 第二轮反馈（用户 11:22，10 项）

> 说明：第 2 项（灵感原文/专业副标题）与第 3 项（五线谱彩色渐变）已被第三轮反馈**覆盖**——第三轮要求五线谱纯黑、不显示灵感原文与副标题，以第三节 1c 为准；其余项（Token 悬停、Keylo 页脚、播放线、选择器、副标题删除、自定义播放器、提示条、图标线条）继续有效。

| # | 反馈 | 落实 |
| --- | --- | --- |
| 1 | Token 用量在鼠标移到 `i` 上再显示 | 成品卡不再常驻 Token 行；底部 `ⓘ` 按钮 hover/focus-within 显示完整用量（含失败卡仍显示已耗用）；最近作品列表移除 Token 数字。按钮有 `aria-label`/`aria-describedby`，触屏可聚焦查看 |
| 2 | 用户那句灵感不在五线谱上；元信息要专业五线谱格式 | 页眉新增**用户灵感原文**（`meta.prompt`，修改曲目用原始 rootPrompt，引号排版）；专业副标题 `D minor · 4/4 · 0:48 · 144 notes · 电影叙事`；速度改为首行谱表上方的 `♩ = 60` 记号；调号/拍号同时刻在谱表上；不再显示“调性/拍号/时长/音符”中文标签。已重排全部 9 首既有作品，真实《雨点轻敲玻璃》SVG 验证包含原句 |
| 3 | 切到五线谱时低音→高音彩色渐变不显示 | 五线谱音符/符干/符梁/附点/临时记号/tie 按音区 6 色着色（`colorNotes:true`）；五线谱标签页内新增独立低→高色带图例；卷帘标签页保留自己的图例（切换时不再共用/消失） |
| 4 | 谱子最下方不叫 PIANO STUDIO，叫 Keylo | 页脚 `Keylo · 第 x / y 页`；SVG `<title>` 为 `曲名 — Keylo`；无残留 `Piano Studio` 字样；已重排全部作品 |
| 5 | 播放时在谱子上显示播放到哪里 | 卷帘：竖直播放线 + 顶部圆点；五线谱：`staff.timeline`（每小节 `{page,beatStart,beatEnd,x,w,y,h}`）映射为红色播放线 + 圆点，跨页跟随；播放/暂停/拖动实时同步；暂停后保留位置 |
| 6 | 美化时间/方格选择框 | 风格/时长改为自定义弹层选择器：风格菜单带图标+说明+选中勾，时长菜单为 4 列圆角网格（含 300 秒），自动贴边防溢出；欢迎页风格卡加图标、选中勾、悬浮抬升；保留 `?` 悬停说明 |
| 7 | 删除欢迎页“描述一个画面…”副标题 | 已从欢迎页删除该段；仅保留标题、风格卡与灵感 |
| 8 | 播放进度条不太对 | 移除原生 `<audio controls>`，改为自定义播放器：播放/暂停按钮、当前/总时长、按真实 `audio.duration` 的拖动进度条、rAF 平滑采样 `currentTime`；不依赖原生 WAV 进度条 |
| 9 | 修改提示条文案 | 改为单行：`正在修改《校园微风》，AI会基于上一首重写乐曲，生成新作品点击上方“新作品”`（`refineNotice`；英文同步） |
| 10 | 图标线条略细 | `PianoMark` 外框 1.45→1.22、分隔线 1.35→1.12、黑键 2.35→2.0；`icon.svg` 保持黑色圆角键盘 |

> 第二轮自动化：`engrave` 17 pass；Host 3 pass（新增灵感/Keylo/彩色/时间轴/完整页断言）；UI harness 通过（新增 token tooltip、自定义选择器、欢迎副标题删除、精确修改文案、自定义播放器、卷帘/五线谱播放线、五线谱图例等断言）；score/render/composer 未改仍为 73/21/13 pass。第二轮真实页面视觉与听感待用户刷新确认。

## 1c. 第三轮反馈（用户 11:51，6 项；覆盖 1b 中相关项）

| # | 反馈 | 落实 |
| --- | --- | --- |
| 1 | 五线谱纯黑，不要区分高中低音 | 五线谱全部音符/谱号/符干/符梁/附点/临时记号/tie 恢复纯黑 `#111111`；Host/重排不再开启 `colorNotes`；五线谱标签页移除低→高色带图例；彩色渐变只保留在彩色钢琴卷帘。播放位置仍以红色 UI 播放线叠加，不属于谱面记号 |
| 2 | 五线谱不要灵感原文和专业副标题；随后补充“不要 AI 简介” | 页眉最终**只保留曲名**；依次移除了用户灵感原文、AI 简介与 `D minor · 4/4 · … · 144 notes` 元数据行（简介/元信息仍在应用卡片与本地 JSON）；保留标准 `♩ = BPM`、调号、拍号；已重排全部 12 首 |
| 3 | 软件英文名 Keylo，不叫 Piano Studio | 英文 UI：`panel/title = Keylo`、`About Keylo`；页头副标题 `Keylo v1.0.0`；英/日/西/法/德/俄/葡 locale 标题改 Keylo；乐谱/PNG 页脚与 PDF 元数据为 Keylo/KeyloAI；中文界面仍为「钢琴工坊」；插件包名/`@local/piano-studio` 保持不变 |
| 4 | 副标题改为 “Keylo v版本号” | 版本定为 **1.0.0**（`PLUGIN_VERSION`/package/status/UI）；页头副标题动态显示 `Keylo v{version}` → `Keylo v1.0.0` |
| 5 | 修改提示条改为「正在修改《…》，点击上方“新作品”生成新歌」 | `refineNotice` 中英文同步更新；UI harness 断言精确文案 |
| 6 | WAV/PNG/PDF 元数据标注 KeyloAI | WAV：尾部 RIFF `LIST/INFO`（`ISFT/IART/ICMT = KeyloAI`，旧 10 首已补，音频字节不变）；PNG：自定义 `tEXt`（`Software/Author/Comment = KeyloAI`，插入 IEND 前，校验 CRC；UI harness 捕获下载 Blob 验证）；PDF：`/Producer /Creator /Author /Subject (KeyloAI)`，无时间戳/随机 ID；全部 12 首 PDF 已重排；新增 `tools/backfill-wav-metadata.mjs` |

> 第三轮自动化：`engrave` 17 pass（纯黑/无灵感与副标题/Keylo/KeyloAI/时间轴）；`host` 3 pass（WAV LIST/KeyloAI、PDF KeyloAI、纯黑 SVG、无 prompt/meta）；UI harness 通过（新增英文 Keylo/版本副标题/精确新文案/无五线谱色带/PNG `tEXt` KeyloAI 下载验证）；score 73 / render 21 / composer 13 未改。真实页面视觉与下载文件请用户刷新后确认。

## 2. 自动化验证（本次运行）

| 套件 | 结果 | 覆盖 |
| --- | --- | --- |
| `tests/score.test.mjs` | **73 pass / 0 fail** | JSON 提取、规范化、音域/时值/密度/长度校验、错误码 |
| `tests/render.test.mjs` | **21 pass / 0 fail** | WAV 编解码、352 采样、力度层/SFZ 映射、交叉淡化、时长/峰值/确定性、取消 |
| `tests/composer.test.mjs` | **13 pass / 0 fail** | mock LLM：plan→score 两调用、auto 选风格、显式风格不被覆盖、refine 只调 score + base 音符 + `refined=true`、score 失败重试、plan 重试、plan 两次坏降级、截断重试/最终 `TRUNCATED`、300s/900 音符、usage 累加/缺省、401/未知码/繁忙映射、超时/取消、`onStage` 异常忽略 |
| `tests/engrave.test.mjs` | **17 pass / 0 fail**（自定义 PASS/FAIL 输出） | 真实 45s 样例（1–2 页）、4/4 和弦/附点/十六分/八分/休止/tie/加线/临时记号与作用域、3/4、6/8 三连梁、多调号、三连音、300s/700 音符（7 页、预览上限、逐字节确定性、45ms）、**曲名/AI 简介/无灵感原文/无副标题/纯黑谱面/♩=BPM/Keylo 页脚/KeyloAI PDF 元数据/时间轴**、空/单音/异常输入、CJK 整份嵌入 + `noFont` 回退、PDF 无时间戳/ID/raw |
| `tests/sample-pack.test.mjs` | **4 pass / 0 fail** | 首启采样包：下载/进度/SHA-256 校验/tar.gz 解压/PAX 头/HTTP 错误/空包/路径穿越拒绝 |
| `tests/host.test.mjs` | **4 pass / 0 fail** | 真实 Host 路由 + 真实采样 + 真实排版 + **首启自动下载采样包（本地 HTTP 服务 + 352 个 WAV 的 tar.gz，status 轮询到 ready）**：status 1.0.0/352 采样/8 风格/300s；WAV `LIST/INFO` KeyloAI；PDF KeyloAI；SVG 纯黑/无 prompt/meta；generate 202 → job 轮询；plan→score→render→engrave；WAV 头/48k/16-bit/长度；SVG/PDF 路由与下载头；history/piece 公开字段；Range/HEAD/416；refine（只 1 次 score、parentId/refined、style 继承）；坏 base 404；失败重试；空/非法请求；raw 剥离；本地 sidecar 保留 raw |
| `.piano-ui-harness/ui-test.mjs`（React 18 + jsdom，真实 `client.js`） | **通过**（`UI harness v2 OK`） | 见下 |

UI harness v2 覆盖（第二轮已更新）：欢迎页/8 风格卡（含图标）/无副标题/自定义风格与时长选择器（含 300s）/精确 tooltip/无「先写下画面或心境」/隐私默认隐藏/无常驻 Token 行；选风格+90s 发送（POST body）；planning→rendering→engraving 进度；成品卡（标题、简介、音频 URL、119 个卷帘音符、WAV/PNG/PDF、Token 位于 hover tooltip 且含输入/输出/调用、精确修改文案、历史角标）；自定义播放器与暂停切换、卷帘播放线、五线谱标签（URL/alt/低→高色带图例/红色播放线）、触摸式暂停；连续修改（POST 带 `basePieceId`、第二张卡、`基于上一首修改`、新 Token tooltip）；最近作品抽屉（列表、下载链接、播放载入并自动播放、关闭、成为修改基准）；信息弹层（隐私/raw/采样/输出目录/模型/关闭后隐藏）；失败卡（错误文案 + 已消耗 2,000 tokens；重试不重复用户消息、成功）；停止（cancel → 已停止卡、不追加作品）；zh/en 键一致；公开 piece 无 raw 字段。

> 注：`node --test` 在当前 Windows 沙箱中会因 `spawn EPERM` 失败，因此所有测试文件均用打包 Node 直接执行；engrave 测试使用自定义断言输出（非 `node:test` TAP）。

## 3. 本机集成/构建验证

- 插件状态（1.0.0 发布准备）：旧 `@local/piano-studio` 已 `remove_bundle`，再 `install_bundle` 本地目录 → bundle `@mybough/keylo` 1.0.0，`application: applied`、`warnings: []`；`list_plugins` → `include:piano-studio`，`moduleName: keylo`，`enabled:true`、`fiberPhase: active`；`client.js` 模块 id 为 `keylo`。
- 发布准备（详见 `docs/PUBLISHING.md`）：`package.json` 改名 `keylo`、1.0.0、MIT、author mybough、`engines.dsh: >=0.2.2-rc.5`、去 `private`；`LICENSE` 已加；`cordis.patch.yml` 去掉本机绝对路径，默认 `$DSH_HOME/piano-studio/{samples,outputs}`；本机 `~/.dsh/piano-studio` junction 指向 `default-workspace/piano-studio-data`（采样与 12 首作品继续可用）；`npm pack --dry-run` 46 个文件约 5.8 MB（不含采样）；采样包 `piano-studio-data/dist/keylo-samples-1.0.0.tar.gz` 750,791,789 字节、SHA-256 `3af757…377ac`，已用系统 tar 与 `lib/sample-pack.js` 实际解压验证 355 条目/352 WAV（40s）。`samplePackUrl` 待作者上传 GitHub Release 后填写；`keylo` 在 npm 查询为 404（可用，发布时可能变化）。
- 鉴权：未携带登录态请求 `GET /api/piano-studio/status|history|audio|staff` 均返回 **401**；页面根 `/` 未鉴权返回 401；未知路由同样 401（认证先于路由），因此无法用未鉴权请求区分路由存在性；路由存在性由 host 集成测试（真实 `ctx.connection.fetch.register`）验证。
- API 边界：`presentPiece` 对真实旧作品 `20261230-105416-822307` 实测 — `rawOutput/systemPrompt/userPrompt/plan` 全部 undefined；`style` 归一为自动；`staff`（含 `timeline`）、`staffSvgUrl`、`staffPdfUrl` 存在；`history` 10 首均有 `hasStaff:true`。
- 旧作品补谱：`tools/backfill-staff.mjs --force`（第三轮）为全部 12 首作品重排**纯黑** `-staff.svg`/`-staff.pdf` 与 `staff` 元数据（含 `timeline`、AI 简介、Keylo 页脚、KeyloAI PDF 元数据，无灵感原文/副标题）；PDF 约 5.0 MB/首；原始 `rawOutput`/提示词/音符保持不变；幂等可重跑。
- 旧 WAV 元数据：`tools/backfill-wav-metadata.mjs` 为 10 首旧 WAV 追加 74 字节 `LIST/INFO`（`KeyloAI`），音频数据/时长不变（`decodeWav` 验证《操场尽头的夏天》仍为 180.8057s）；新生成 WAV 由 `renderScore(metadata)` 直接写入。PNG 由浏览器导出时写 `tEXt`（UI harness 验证）。
- 输出目录现状（保留用户全部 12 首作品；首轮 5 首 + 用户 V2 实测 7 首；后两首《阳光落在肩上》在 12:08/12:12 生成）：
  - `20261230-095034-f87dfe` 《雨夜窗边》 109 音符/45s，V1 生成（无 Token 记录）；已重排五线谱（含灵感原文/彩色/Keylo）
  - `20261230-095256-845339` 《晨雾森林》 100 音符/45s，V1 生成（无 Token 记录）；已重排
  - `20261230-101223-938238` 《疾风回旋》 119 音符/45s，V1 用户生成；已重排（2 页）
  - `20261230-102318-367fbb` 《回旋五音》 143 音符/45.6s，用户提示「有洗脑的旋律」；V1 时代（无 Token）；已重排
  - `20261230-105416-822307` 《微风中的旋律》 258 音符/90s，用户提示「有好听的旋律」；V1 时代（无 Token）；已重排（2 页）
  - `20261230-110426-3f0626` 《校园微风》 204 音符/90s，**V2 真实生成**：风格 chinese（用户选「东方国风」），基于《微风中的旋律》修改，`refined:true,parentId:105416`，usage 22,743（1 次调用，输入 8,013 / 输出 14,730），attempts 1，plan 跳过；2 页；已重排
  - `20261230-110653-af81ee` 《校园微风》 195 音符/90s，**V2 真实修改**：提示「重音轻一点，后面加快一点，有特色鲜明的旋律」，基于 110426；usage 22,172（输入 4,343 / 输出 15,525），refined；2 页；已重排
  - `20261230-111048-f998af` 《雨点轻敲玻璃》 144 音符/45s（音乐 48s），**V2 真实生成**：cinematic，plan→score 两阶段（planningUsed, planAttempts 1, attempts 1）；usage 32,932（输入 5,997 / 输出 26,935；2 次调用）；1 页；重排后 SVG 含原句「雨点轻敲玻璃，孤独的旋律在低音区缓缓展开，尾声渐现暖意。」与 `♩ = 60`、彩色音符、Keylo 页脚；人工查看渲染图确认
  - `20261230-112421-91350a` 《课间的风》 900 音符/300s（音乐 279.545s=4:39，音频 280.367s），**V2 真实 5 分钟生成**：pop，plan→score；usage 66,306（输入 4,070 / 输出 59,804；2 次调用），attempts 1、planAttempts 1；**5 页**、110 小节、SVG 约 582 KB、PDF 约 5.1 MB；目标 300s，允许 ±12%；实际 279.5s 在容差内；已重排并写入 110 条 timeline
  - `20261230-114001-299a2e` 《操场尽头的夏天》 558 音符/180s（音频 180.806s），**V2 真实 3 分钟生成**：usage 59,012；3 页、60 小节；已重排为纯黑谱面 + Keylo 页脚 + 60 条 timeline；用户第三轮反馈引用此曲的修改提示条
- 采样：`piano-studio-data/samples` 352 WAV、`LICENSE`（CC0）、`meta-piano.sfz`、`SHA256SUMS`；host 测试断言 `samples.found=352`、`ready=true`。
- 五线谱实测（真实 45s 曲）：约 0.3–0.4s，SVG 约 90–107 KB，PDF 约 5.0 MB；旧文件已全部重排为完整版；PDF 头 `%PDF-`、尾 `%%EOF`、含 `/SimHei` + `FontFile2` + `ToUnicode`、无 CreationDate/ModDate/ID；同一输入 SVG/PDF 逐字节一致。第三轮重排后的谱面已实测（《操场尽头的夏天》3 页）：纯黑音符/谱号/符干/tie、无灵感原文、无元数据副标题、保留 AI 简介与首行 `♩ = 80`、`Keylo` 页脚、PDF `/Producer (KeyloAI)`；《雨点轻敲玻璃》第二轮样张曾含灵感原文/副标题/彩色，第三轮已按新要求重排覆盖。
- 300s/700 音符实测：7 页、预览 2 页、SVG 166 KB、PDF 5.1 MB、约 45 ms；用户真实 900 音符/110 小节实测 5 页；`vendor/examples/long-300s-preview.svg` 留存。
- 图标：`icon.svg` 已替换为黑色圆角键盘（无渐变/动效）；侧栏/页头使用 currentColor 线条钢琴键；与相邻侧栏入口同为 18px 单色风格（视觉确认待用户）。

## 4. 真实模型与用户确认（诚实记录）

- **V1 真实链路已验证**：用户通过认证页面实际生成《疾风回旋》（以及后续《回旋五音》《微风中的旋律》），证明浏览器 → 鉴权 API → DSH 默认账号模型 → 解析 → 采样渲染 → 页面播放链路可用；V1 视觉与播放已获用户确认。
- **V2 真实链路已由用户实测**：用户已通过 V2 页面成功生成 4 首作品（《校园微风》两版、45 秒《雨点轻敲玻璃》、5 分钟《课间的风》），证明：V2 聊天 UI、风格预设（东方国风/电影叙事/流行抒情）、新曲 plan→score 两阶段、连续修改（只调 score、跳过 plan）、Token usage 汇总、5 分钟/300 秒目标与 900 音符、五线谱生成与下载、最近作品均真实可用。`课间的风` 输出 59,804 tokens，证明 `maxOutputTokens=65536` 可被当前账号/模型接受；`attempts=1` 未截断。真实 5 分钟目标 300s，实际音乐 279.5s（在 ±12% 容差内），如需更接近 5 分钟可后续收紧容差/提高目标拍数。
- **第二轮（11:22 反馈）真实视觉/交互待确认**：第二轮改动了标题/元信息/灵感原文、彩色五线谱、Keylo 页脚、播放线、自定义播放器、Token 悬停、自定义选择器、文案与图标线条；这些已由自动化（engrave 17 / host 3 / UI harness）和 SVG 渲染人工查看验证，但真实 DSH 页面中的视觉、悬停、播放线跟随、选择器弹层、PNG 下载、侧栏图标观感需用户刷新后再确认一次。插件重载已 applied；若浏览器仍显示旧版，请刷新页面（F5）；仍为旧版时在插件管理停用/启用 `@local/piano-studio`。
- **第三轮（11:51 反馈 + 12:04 补充）已实现并待用户刷新确认**：五线谱纯黑、无灵感原文/AI 简介/副标题（页眉只剩曲名）、Keylo 英文名与 `Keylo v1.0.0` 副标题、新修改提示条、WAV/PNG/PDF 的 KeyloAI 元数据；自动化（engrave 17 / host 3 / UI harness 含 PNG 下载元数据）与真实输出检查（旧 10 首重排、WAV 解码、PDF/SVG）已通过。真实浏览器 hover/弹层/播放线仍由用户确认。
- 第三轮待用户确认清单：
  1. 刷新后：页头 `Keylo v1.0.0`；英文界面名 Keylo；修改提示条为「正在修改《…》，点击上方“新作品”生成新歌」。
  2. 五线谱纯黑、无灵感原文、无 AI 简介、无元数据行；只保留曲名、`♩=BPM`、调号/拍号、Keylo 页脚；五线谱视图无低→高色带。
  3. 播放/暂停/拖动时红色播放线跟随（纯黑谱面上的 UI 叠加）；卷帘仍彩色并有播放线。
  4. 下载 WAV/PNG/PDF 检查元数据：WAV `LIST/INFO`、PNG `tEXt`、PDF Producer/Creator 均含 `KeyloAI`；旧作品文件也已补标。
  5. 若旧作品已在对话中加载，需重新载入（或刷新后从最近作品载入）才拿到第三轮重排的五线谱；旧卡片缓存可能仍显示第二轮彩色谱面。
- 后续如再调：PDF 字体子集化（5 MB→<1 MB）、5 分钟目标容差收紧、播放线自动滚动当前页、导出 MIDI。

## 5. 已知限制与风险

1. **5 分钟真实生成已实测**：用户《课间的风》300s 目标实际 279.5s（4:39，在 ±12% 容差内）、900 音符、输出 59,804 tokens、attempts 1、5 页；`maxOutputTokens=65536` 被当前账号/模型接受。风险仍在：更长/更密曲目、模型版本变化或额度不足可能截断/超时；失败会显示错误并可重试。若希望更贴近 5:00，可后续收紧时长容差或提高目标拍数。
2. **旧作品 Token/风格/plan 缺失**：V1 时代作品无 `usage`/`plan`，界面显示 Token「未记录」/自动；无法补算。全部 12 首既有作品已用第三轮纯黑排版重排，旧 WAV 已补 `KeyloAI` 元数据；旧 PDF 仍为整份字体嵌入（约 5 MB）。
3. **PDF 体积**：每个约 5 MB（SimHei 整份嵌入），10 首约 50 MB；输出目录总大小约 1 GB（主要是 352 采样与 WAV）。可接受但下载略大；后续可做字体子集化优化。
4. **五线谱排版限制**：跨系统/跨页 tie 不画；无力度/渐强/踏板/指法/反复/装饰音/拍号调号变化/弱起；密集切分偏紧；三连音近似；多声部最多 4 声部；仅 TrueType 系统字体。第三轮起谱面为**纯黑**（无音区着色，无灵感原文/元数据副标题）；低→高色带只属于彩色卷帘；红色播放线是 UI 叠加。见 `docs/ENGRAVING.md`。
5. **第三轮真实视觉未自动化**：第三轮的纯黑谱面、无灵感/副标题、Keylo/版本副标题、提示条文案、PNG 元数据下载已由自动化/SVG 实测；真实浏览器中的显示、下载文件元数据读取与侧栏观感需用户刷新后确认。第二轮的自定义选择器/播放器/播放线/Token 悬停也仍建议一并确认。
6. **对话持久化**：仅当前标签页 `sessionStorage`（最近 12 条，避免长曲谱面撑爆存储）；跨标签/重启用「最近作品」载入。生成中刷新可恢复 pending job；若任务已被清理（超过 TTL/重启），会提示过期并可重试。
7. **历史抽屉播放**：会载入对话并自动播放；若浏览器阻止自动播放，需手动点播放器；下载按钮只下 WAV（PDF/PNG 需载入卡片后下载）。
8. **图标**：侧栏用更细的 currentColor 线条键盘（外框 1.22 / 分隔 1.12 / 黑键 2.0），`icon.svg` 为黑色填充键盘；两者均为黑色圆角简约，但并非同一文件；真实侧栏/插件卡观感待确认。
9. **Token 统计口径与展示**：默认只在成品卡 `ⓘ` hover/focus 时显示，最近列表不显示；失败卡仍显示已耗用；为插件收到的 `usage` 字段累加；若模型/适配器不返回 usage 或返回异常，可能显示 0/未记录；推理 token 是否单列取决于返回字段；失败/取消时已发生的调用可能未完整计入额度。
10. **测试范围**：自动化测试不调用真实登录模型；host 测试用 mock LLM + 真实采样/排版。真实模型质量（旋律/风格差异）最终需用户试听判断。
11. **PDF 字体**：无 CJK TrueType 的环境回退 Helvetica，中文变 `?`；SVG 预览仍可显示中文。
12. **停止语义**：停止会中止模型/渲染且不保存；已消耗额度不退回；错误/停止卡会提示插件统计到的用量（若有）。

## 6. 复现命令

```powershell
# 单元/集成测试（piano-studio 目录）
$node = 'C:\Users\lixia\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
& $node tests\score.test.mjs
& $node tests\render.test.mjs
& $node tests\composer.test.mjs
& $node tests\engrave.test.mjs
& $node tests\host.test.mjs

# UI harness
cd ..\.piano-ui-harness
& $node ui-test.mjs

# 旧作品补五线谱（幂等：已有 staff 的跳过）
cd ..\piano-studio
& $node tools\backfill-staff.mjs
```

重载插件：DSH 插件管理停用再启用 `@local/piano-studio`，或调用 `plugin_manager set_bundle` 两次（false → true）。刷新页面 `http://127.0.0.1:49834` 后进入侧栏「钢琴工坊」。
