# 五线谱排版引擎（v2）

`lib/engrave.js` 是 Keylo 1.0.0 内置的钢琴大谱表排版器：把规范化乐谱（`notation`）排成高音 + 低音大谱表，输出用于页面预览的独立 SVG，以及用于下载的完整 A4 PDF。

```js
import { engraveStaff } from './lib/engrave.js';

const { previewSvg, pdf, pages, svgPages, timeline } = await engraveStaff(score, meta, {
  previewMaxPages: 2,   // SVG 预览最多包含的页数（默认 2；Host 传 1000 以输出完整 SVG）
  splitMidi: 60,        // midi >= 60 进高音谱表，其余进低音谱表（默认 60 / C4）
  themeColor: '#111111', // 默认纯黑（标题/短横线也纯黑）
});
```

- `score`：`lib/score.js` 规范化后的乐谱（`title/description/tempo/timeSignature/key/totalBeats/endBeat/actualSec/noteCount/notes`）。
- `meta`：`{title, description, styleName, createdAt, durationSec}`；只使用 `title`（曲名）。用户灵感原文、AI 简介、风格/时长/音符数等元数据副标题**都不印在谱面上**；不包含原始 JSON、模型名或 Token。
- 谱面为**纯黑**：音符、谱号、符干、符梁、附点、临时记号、tie、谱线全部使用 `#111111`（无音区着色）；`colorNotes` 选项仅为内部遗留能力，Host 不启用。
- `previewSvg`：竖向拼接的独立 SVG，含 `viewBox`，最多 `previewMaxPages` 页；可直接放进 `<img>`。Host 使用完整页数，供五线谱标签与播放位置使用。
- `pdf`：`Uint8Array`，全部页面的 A4 纵向 PDF。
- `timeline`：小节级播放映射数组，每项 `{page, system, beatStart, beatEnd, x, w, y, h}`（A4 pt 坐标）；前端据此把当前播放时间映射到五线谱上的红色播放线，可跨页跟随。
- 纯 Node、无 npm 依赖、无外部可执行文件；确定性输出（相同输入得到逐字节相同的 SVG/PDF）。

## 版式

- A4 纵向（595.28 × 841.89 pt）；左右 40 pt、上 38 pt、下 30 pt 页边距；每页最多 6 个系统。
- 大谱表：高音谱号 + 低音谱号、左侧花括号式连接、共享小节线；两谱表下加终止小节线。
- 每系统小节数按拍号：4/4 → 4 小节，3/4 → 5 小节，2/4 → 6 小节，6/8 → 5 小节（`barBeats=3`）；小节宽度按音符密度在系统内动态分配（最小宽度 + 权重）。
- 调号：识别大调/小调（`C major`、`D minor`、`F# minor`、`Bb major` 等，升降号 0–7 个），按标准顺序和高/低音谱表位置绘制升号/降号。
- 拍号：任意 `n/d`（1–16，常见 4/4、3/4、2/4、6/8 等）；默认回退 4/4。
- 页眉（每页重复）：短横线 + **曲名**；**不显示用户灵感原文、不显示 AI 简介、不显示元数据副标题**（无 `D minor · 4/4 · …` 一行；简介/元信息仍在应用卡片与本机 JSON 中）。
- 速度：首行首小节上方以标准 `♩ = BPM` 记号绘制（真实四分音符图形 + `= 72`），不写“速度”文字。
- 页脚：`Keylo · 第 x / y 页`；SVG `<title>` 为 `曲名 — Keylo`。品牌名在乐谱中统一为 **Keylo**。
- 输出为**纯黑谱面**：所有音符与记号均为 `#111111`，不按高中低音着色；五线谱标签页不显示色带（低→高色带只属于彩色钢琴卷帘）。
- PDF 元数据：`/Producer (KeyloAI)`、`/Creator (KeyloAI)`、`/Author (mybough)`、`/Subject (KeyloAI)`；不写 CreationDate/ModDate/ID，保持确定性。
- 不显示力度/dynamics 记号、踏板、八度线、指法、连音线（slur）与渐强渐弱楔形。

## 音符与节奏

- 手部分配：`midi >= splitMidi` 进高音谱表，否则进低音谱表（默认 C4 分界）。
- 音高：按五线谱线/间定位，自动加线（ledger lines）；重升/重降不常见，按升降号/还原号处理。
- 和弦：同一 `(start, duration)` 的音合并为一个和弦（共享符干/符梁）；同一时刻不同时值的音分到不同符干/声部，必要时水平错开。
- 时值：全、二分、四分、八分、十六分，附点（3、1.5、0.75、0.375），以及 1/3、2/3、4/3 等三连音时值（用 `3` 标记）。较长时值按最大可记谱单位拆分并用延音线（tie）连接；拆分表见 `NOTE_VALUES`。
- 符干方向按音高自动决定（低于中线向上、高于中线向下）；八分/十六分按拍分组自动连符梁（含十六分第二层符梁）。
- 休止：按该谱表所有发声区间的并集推导，不会因多声部叠加而重复；整小节无音时画全休止，局部空隙补休止。
- 临时记号：根据调号与音符实际音高判断升号/降号/还原号；同小节同音名八度内不重复；跨小节重置。
- 连音线（tie）只连接同一和弦的拆分音（长音拆分的延续），用三次贝塞尔弧线绘制；**同一系统内**跨小节、同小节拆分均会画；**跨系统/跨页的 tie 不画**（最明显的取舍）。
- 音符头：全音符/二分音符空心，四分/八分/十六分实心；附点位于音符头右侧；二度叠置和弦已做符头左右错开；重升/重降画 `##`/`bb` 两个符号。
- 多声部：按 `(start, duration)` 分和弦 + 贪心分配最多 4 个声部；同起点不同时值保留为多声部，超过 4 个声部会合并；休止按“该谱表所有发声区间的并集”补，不做各声部独立休止对齐。
- 不自动识别弱起小节（按绝对拍对齐，末尾不足一小节用休止补齐）。

## PDF 与中文字体

- PDF 手写对象/内容流，Flate 压缩；中文字体从系统字体查找并**整份（非子集）嵌入**：
  1. `%WINDIR%\simhei.ttf`（首选）
  2. `simkai.ttf`
  3. `msyh.ttc`（Microsoft YaHei，取集合中第一个可读 face）
  4. `simsun.ttc`
  5. Linux/macOS 常见 Noto CJK 路径
- 仅支持 TrueType（glyf）轮廓：`simhei.ttf`、`simkai.ttf`、`msyh.ttc` 首个 face、`simsun.ttc` 可读；OTF/CFF（如部分 Noto CJK OTF）会被跳过。
- 由于整份嵌入，含中文字体的 PDF 约 **5.0 MB**（`simhei.ttf` 9.75 MB → Flate 后约 4.99 MB）；`noFont` 回退时约 3 KB。PDF 无 CreationDate/ModDate/ID，输出确定。
- 如果找不到任何可用 CJK 字体，PDF 回退到 PDF 基础 14 字体 Helvetica，并把非 ASCII 字符降级为 `?`（仍可打开，但中文标题会丢失）。SVG 预览始终使用浏览器/系统字体，不受影响。
- 可通过 `options.fontPath` 指定 TTF/TTC；`options.noFont: true` 强制回退（便于测试）。
- 页面是矢量线条 + 文本（非位图截图）；粗体为伪粗体（`2 Tr` 描边），斜体用 `Tm` 倾斜。
- 中文字体可复制（PDF 含 `ToUnicode` 映射）。

## 实测与限制（如实说明）

- 这是面向「AI 生成钢琴曲」的**可读、可打印的钢琴大谱表**，不是 MuseScore/LilyPond 级别的出版级排版：不处理力度/渐强渐弱、踏板、指法、装饰音、反复记号、歌词、拍号/调号变化、slur、弱起。
- 真实 45 秒样例：`095034`（109 音符/54 拍）1 页；`101223`（119 音符/76 拍）2 页；约 0.3–0.4 秒。
- 5 分钟/700 音符（150 小节，120 BPM）实测 **7 页**（150 ÷ 4 小节/系统 ÷ 6 系统/页），预览限 2 页，SVG 约 166 KB、PDF 约 5.1 MB、约 45 ms。
- 用户真实生成的 5 分钟曲《课间的风》（900 音符，110 小节，4:39 音乐）：**5 页**，完整 SVG 约 582 KB、PDF 约 5.1 MB；`staff.timeline` 110 条，五线谱标签滚动跟随播放位置。
- 密集切分处（如“附点八分 + 十六分休止 + 四分”）水平空间偏紧；十六分休止为近似几何字；无光学间距优化。
- 三连音近似：1/3→八分、2/3→四分、1/6→十六分、4/3→二分，带 `3` 标记；不做连音比例精确排版。
- 同音异名按 `pitch` 拼写，临时记号按 (音名+八度) 追踪、同小节生效、跨小节重置。
- 乐谱只用于展示；音频由 `lib/render.js` 按原始 `notes` 精确渲染；两者在连音/拆分显示上可能略有差异（听感以 WAV 为准）。
- 极长曲目（> 12 分钟）或极密音符会使页数明显增加；5 分钟内页数一般 1–7 页。

## 素材与许可

- 高音/低音谱号轮廓取自 Wikimedia Commons 的公共领域 SVG（`GClef.svg` / `Bass_clef.svg`），归一化后作为路径数据内嵌在 `lib/engrave.js`；`vendor/clefs/` 保留校准用的原始/中间文件（不参与运行时）。
- 引擎代码为本项目原创（MIT/随项目许可）；字体文件不随包分发，运行时读取系统字体。

## 测试

直接执行（沙箱里避免 `node --test` 的 spawn EPERM）：

```powershell
& 'C:\Users\lixia\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' tests\engrave.test.mjs
```

当前 17 项全部通过（`PASS 17 / FAIL 0`）。覆盖：真实 45 秒样例（`095034` 1 页、`101223` 2 页、`111048` 1 页）；4/4 和弦/附点/十六分/八分/休止/tie/加线/临时记号与作用域；3/4、6/8（三连梁）；G/D/F/Bb/A minor 调号；三连音标 3；5 分钟/700 音符（7 页、预览上限 1/2/3/100、逐字节确定性、耗时）；**仅曲名/无灵感原文/无 AI 简介/无副标题/纯黑谱面/`♩ = BPM`/Keylo 页脚/KeyloAI PDF 元数据/时间轴**；空谱/单音/异常输入；CJK 整份嵌入（`/SimHei` + `FontFile2` + `ToUnicode`）与 `noFont` Helvetica 回退；PDF 无 CreationDate/ModDate/ID、无 raw/prompt/model。Host 集成测试（`tests/host.test.mjs`）还会验证 `engraveStaff` 生成的 SVG/PDF 通过 HTTP 路由返回、下载头、灵感/Keylo/彩色/时间轴与页数。示例产物在 `vendor/examples/`。
