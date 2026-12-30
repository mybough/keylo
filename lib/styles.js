/**
 * Piano Studio — style presets (v2).
 *
 * Each preset is a small, executable composition brief: tempo range, tonal
 * palette, harmony, texture, rhythm, form, melodic contour, a signature device
 * and things to avoid. `lib/prompt.js` injects the matching guidance into both
 * the theme-planning prompt and the full-score prompt so that different styles
 * produce audibly different pieces instead of one generic "ambient piano" sound.
 *
 * Design notes:
 *  - `jazz` is written for a straight-eighth, unswung piano rendering: it leans
 *    on syncopation, 7th/9th/13th chords, walking bass and the blues scale.
 *  - `auto` is not a style of its own: the model picks one concrete preset
 *    (usually while planning) and the composer resolves it to that preset.
 *  - `tempoRange` stays inside the score normalizer's 40–160 BPM bounds.
 *
 * Only `node:*` built-ins / local modules may be imported here; no npm
 * dependencies are allowed in the plugin package.
 */

/** Ordered ids; `auto` is always first and the other ids are concrete presets. */
export const STYLE_IDS = Object.freeze([
  'auto',
  'cinematic',
  'romantic',
  'jazz',
  'minimal',
  'chinese',
  'dreamy',
  'pop',
]);

/** Default style when no valid style id is supplied. */
export const DEFAULT_STYLE = 'auto';

/**
 * @typedef {Object} StylePreset
 * @property {string} id
 * @property {string} nameZh
 * @property {string} nameEn
 * @property {string} descriptionZh
 * @property {string} descriptionEn
 * @property {[number, number]} tempoRange - recommended BPM range (inclusive).
 * @property {string} mode - tonal palette / modes / suggested keys.
 * @property {string} harmony - harmonic language and progressions.
 * @property {string} texture - piano texture and voice distribution.
 * @property {string} rhythm - groove, note values, syncopation.
 * @property {string} form - section plan and energy arc.
 * @property {string} melody - melodic contour, register, phrase shape.
 * @property {string} signature - the one device that makes the style recognizable.
 * @property {string} avoid - clichés / failure modes to avoid for this style.
 */

/**
 * @param {Omit<StylePreset, 'tempoRange'> & { tempoRange: [number, number] }} definition
 * @returns {StylePreset}
 */
function defineStyle(definition) {
  return Object.freeze({
    ...definition,
    tempoRange: Object.freeze([...definition.tempoRange]),
  });
}

/** @type {ReadonlyArray<StylePreset>} */
export const STYLES = Object.freeze([
  defineStyle({
    id: 'auto',
    nameZh: '自动',
    nameEn: 'Auto',
    descriptionZh: '让 AI 根据提示词选择最合适的风格',
    descriptionEn: 'Let AI choose the best style',
    tempoRange: [48, 120],
    mode: '由模型根据提示词决定',
    harmony: '由模型根据选定风格决定',
    texture: '由模型根据选定风格决定',
    rhythm: '由模型根据选定风格决定',
    form: '由模型根据选定风格决定',
    melody: '由模型根据选定风格决定',
    signature: '先选定一种具体风格并贯彻到底，不要混合成没有辨识度的通用氛围曲。',
    avoid: '不要因为“自动”就写成没有风格特征的泛泛铺底。',
  }),
  defineStyle({
    id: 'cinematic',
    nameZh: '电影叙事',
    nameEn: 'Cinematic',
    descriptionZh: '由弱到强的画面推进，开放和声与层层加厚的动态弧线',
    descriptionEn: 'Slow-burn cinematic build with open harmonies and a wide dynamic arc',
    tempoRange: [58, 92],
    mode: '小调色彩为主：D minor、A minor、E minor、C minor；可用多利亚（Dorian）或弗里吉亚（Phrygian）增添银幕感，中段可短暂转向关系大调再回落。',
    harmony: '以开放、有空间感的进行为主：i–VI–III–VII、i–iv–VI–V、i–VII–VI–VII；常用空五度、附加二度/四度、挂留（sus2/sus4）与持续低音；高潮处可加入 iv–V–i 或 bVI–bVII–i 的推进，但不要密集堆叠功能性和弦。',
    texture: '从稀疏到丰满：引子用低音八度+单音动机；呈示加入中声部流动分解和弦；高潮用右手八度旋律+左手宽琶音与柱式和弦；回归时抽掉中声部只留低音与旋律。',
    rhythm: '4/4 为主，长音铺陈与附点、切分推进交替；低音可用均匀八分或四分脉冲推动；旋律多用二分、附点二分与四分，避免连续十六分；段落转换处可用 2–4 拍的停顿或渐强滚奏。',
    form: '典型的银幕弧线：慢引子（建立画面）→ 主题呈示（克制）→ 发展（加入中声部与对位，逐层加厚）→ 全曲高潮（高音长音+八度+厚和弦）→ 回归（主题变形、抽薄织体）→ 尾声（低音收束、余音）。',
    melody: '先抑后扬的拱形长线条：低音区短动机起句，级进上行为主、跳进后反向级进；4–8 小节主题可哼唱；高潮处旋律上到 C5–C7 并保持长音（至少 2 拍），让最高音成为全曲记忆点；结尾回到低音区主题动机。',
    signature: '由稀疏到丰满再回落的动态弧线 + 空五度/开放和声 + 高潮高音长音。',
    avoid: '避免从头到尾同一层琶音铺底；避免没有主题的“氛围墙”；避免所有段落同样响。',
  }),
  defineStyle({
    id: 'romantic',
    nameZh: '古典浪漫',
    nameEn: 'Classical romantic',
    descriptionZh: '如歌的长线条旋律，流动琶音与古典和声的深情表达',
    descriptionEn: 'Singing legato melody over flowing arpeggios and classical harmony',
    tempoRange: [60, 100],
    mode: '大小调体系：F major、Bb major、Eb major、C major、D minor、G minor 等；可用关系大小调对比（主歌小调、副歌关系大调）与副属和弦增添色彩。',
    harmony: '功能性和声清晰：I–V–vi–IV、I–vi–IV–V、ii–V–I、I–IV–V–I；常用七和弦与转位、副属（V/V、V/vi）、减七经过、拿波里或增六和弦作色彩；终止式明确（V–I 或 IV–I），乐句末尾落在和弦音。',
    texture: '左手以宽琶音、阿尔贝蒂低音或“八度低音+分解和弦”支撑；右手歌唱性单音旋律，可在重复时加三度/六度/八度叠奏或短小装饰音（倚音、回音用快速音符表达）；高潮可双手八度与柱式和弦。',
    rhythm: '4/4 或 3/4（圆舞曲感）；旋律多用二分、附点四分、八分与切分，乐句前可加短倚音；伴奏保持连续流动的八分/十六分分解音型；高潮处节奏放宽，结尾可渐慢（用更长的音符时值体现）。',
    form: '引子（和弦铺垫或短动机）→ A 段歌唱主题（8 小节左右）→ B 段对比（关系调或下属方向）→ A′变奏（加花、八度、织体加厚）→ 华彩式高潮 → 尾声（主题动机再现，渐弱收束）。',
    melody: '长线条、如歌的连奏旋律：级进为主，三度/四度跳进后反向级进；乐句呈拱形（起—扬—落），每句有呼吸（休止或长音）；主题 4–8 小节可哼唱，至少在呈示、变奏、再现出现 3 次；高潮用高音区长音与八度叠奏。',
    signature: '如歌连奏的拱形旋律 + 流动的古典分解和弦 + 明确终止式。',
    avoid: '避免只有琶音没有旋律；避免旋律、伴奏同一力度；避免无解决的刺耳和弦。',
  }),
  defineStyle({
    id: 'jazz',
    nameZh: '爵士夜色',
    nameEn: 'Jazz after dark',
    descriptionZh: '直拍切分、七九和弦与 walking bass 的深夜爵士钢琴',
    descriptionEn: 'Straight-eighth late-night jazz: syncopation, 7th/9th chords and walking bass',
    tempoRange: [62, 112],
    mode: '大调/小调爵士语汇：C major、F major、Bb major、G minor、D minor；旋律可使用 blues scale（1–b3–4–b5–5–b7）与小调五声，和声用 ii–V–I 与调式互换（bVII、bVI、IV7）制造色彩。',
    harmony: '七和弦起步：大七（maj7）、小七（m7）、属七（7）、半减七（m7b5）、减七；常用 ii–V–I、I–vi–ii–V、iii–vi–ii–V、I–bVII–IV7–I；可加九和弦（9）、十三和弦（13）、69 和弦与三全音替代（bII7→I）；用经过减七或转位低音连接和弦。',
    texture: '左手以 walking bass（每拍一个四分音符低音，级进为主、偶尔跳进到下一个和弦根音）或根–七–三–五的 comping 支撑；右手旋律用单音+少量双音（三度/六度），和弦用切分的短促柱式（comping）；引子可用根–五–七的稀疏低音与切分和弦。',
    rhythm: '4/4 直拍，不要求 swing：用切分、延音（把和弦或旋律音提前/延后落在弱拍）、短休止与少量三连音制造摇摆感；旋律避免每拍都落在正拍；walking bass 保持均匀四分音符；即可听出爵士律动。',
    form: '引子（walking bass 或 ii–V 铺垫）→ A 段主题（8 或 16 小节感，蓝调/爵士旋律动机）→ B 段对比（转调或换和弦色彩）→ A′ 变奏（加花、和弦替换、转位、双音）→ 尾声（ii–V–I 解决，落在带九音的主和弦或蓝调终止）。',
    melody: '切分、口语化的旋律：短小动机（2–4 个音）反复并变化，句尾常落在蓝调音（b3、b5、b7）或九音上；级进与三度/四度跳进结合，句内有停顿；主题在呈示、变奏、再现至少出现 3 次，高潮用高音区切分长音与和弦呼应。',
    signature: 'walking bass 四分音符低音线 + 7/9/13 和弦 + 切分旋律与蓝调音。',
    avoid: '不要写成纯古典分解和弦；不要所有旋律都落在正拍；不要使用要求 swing 的指示（渲染器为直拍）。',
  }),
  defineStyle({
    id: 'minimal',
    nameZh: '极简留白',
    nameEn: 'Minimal',
    descriptionZh: '少量音型的重复与细微变化，留白与缓慢叠加的冥想感',
    descriptionEn: 'Repetitive cells with subtle variation, space and slow layering',
    tempoRange: [48, 80],
    mode: '明亮或空灵的大调/调式色彩：C major、F major、G major、D major；可用利底亚（Lydian）或 D Dorian 增添悬浮感；避免浓重的小调悲剧色彩。',
    harmony: '少量和弦循环（2–4 个）：I–vi–IV–I、I–V–vi–IV、I–IV–I–V，或加 add9/sus2/开放五度；和声变化缓慢（每 2–4 小节一次），可用一个和弦长时间停留；避免复杂功能和声与密集转位。',
    texture: '高声部单音重复音型（ostinato）或稀疏旋律，中声部少量长音/分解音，低声部长音或八度根音；留白多，音符之间的空隙和延音是织体的一部分；逐层叠加声部（先低音→音型→旋律→加八度）。',
    rhythm: '4/4 或 3/4；以均匀的四分/八分音符为主，极少十六分与三连音；动机节奏严格重复，变化主要体现在音高、末尾音或声部叠加；乐句间留 1–2 拍呼吸。',
    form: '音型建立（低音+重复细胞）→ 主题进入（稀疏、单音）→ 逐层叠加（中声部、八度、和声加厚）→ 短暂抽离（只留音型或留白）→ 主题回归 → 淡出尾声。整体动态变化克制，但要有明确的层次对比。',
    melody: '2–4 个音的极简动机，在重复中做细微变化（移高/移低八度、换尾音、加经过音、换和声）；旋律音域集中（C4–C6），以级进和小三度为主；每 4–8 小节形成一个可辨认的乐句；高潮通过叠加声部与提高音区实现，而不是靠密集音符。',
    signature: '重复音型 + 大量留白 + 缓慢叠加与细微变化。',
    avoid: '避免写成密集的琶音洪流；避免和声变化过快；避免没有重复记忆点的散漫旋律。',
  }),
  defineStyle({
    id: 'chinese',
    nameZh: '东方国风',
    nameEn: 'Chinese-inspired',
    descriptionZh: '五声音阶、空五度和声与装饰性旋律的东方意境',
    descriptionEn: 'Pentatonic melody, open fifths and ornamental phrasing with an Eastern atmosphere',
    tempoRange: [52, 92],
    mode: '五声音阶：宫商角徵羽（1–2–3–5–6），可用 D 宫（D E F# A B）、G 宫、C 宫、A 羽（A C D E G）等；可在经过处少量加入清角（4）或变宫（7）作偏音，但不要变成西洋大小调。',
    harmony: '五声纵合与空五度/四度叠置：根音+五度、四度+五度、加二度/四度色彩；避免浓重的三度叠置功能性和声与密集七和弦；可用持续低音（空五度）与五声琶音；结尾落在主音或徵音上，可用四度/五度叠置的开放和弦收束。',
    texture: '右手五声旋律，带装饰性小音符（倚音、快速级进滑音感、同音反复后的加花）；左手以空五度/八度低音、五声琶音与点状高音（泛音感）支撑；模仿古琴的散音、按音与古筝的点指/刮奏，避免厚重柱式和弦。',
    rhythm: '4/4 或 3/4；引子可用散板感（长音+稀疏点音，靠时值而非速度变化）；主题多用四分、附点、切分与留白；装饰音用 0.125–0.25 拍的短音；避免连续十六分音符跑动。',
    form: '引子（泛音/空五度，散板感）→ 主题呈示（五声旋律，单音为主）→ 变化展衍（加花、移调、五声模进）→ 高潮（双手八度或五声叠置，音区上移）→ 回归（主题简化）→ 尾声（稀疏高音与空五度，余韵消散）。',
    melody: '五声级进与四度/五度跳进为主，句尾常下行落在宫音或徵音（可用滑音式级进收尾）；4–8 小节主题可哼唱，带 2–3 个短动机；主题至少出现 3 次（呈示、加花变奏、再现/高潮）；高潮用高音区长音与八度，但保持旋律的歌唱性而非炫技。',
    signature: '五声音阶旋律 + 空五度/四度叠置 + 装饰性级进与泛音感高音。',
    avoid: '避免写成西洋功能和声进行；避免连续快速音阶跑动；避免把“国风”做成只有古筝音效而无主题的拼贴。',
  }),
  defineStyle({
    id: 'dreamy',
    nameZh: '梦幻印象',
    nameEn: 'Dreamy impressionist',
    descriptionZh: '平行和声、全音色彩与漂浮旋律的印象派梦境',
    descriptionEn: 'Parallel harmonies, whole-tone colour and floating impressionist melody',
    tempoRange: [50, 84],
    mode: '模糊调性色彩：大调加九/加六、利底亚（#4）、全音阶（C D E F# G# A#）片段、五声音阶混合；常用 C、F、G、D、Eb 大调色彩，避免强烈的小调悲剧与明确的功能性解决。',
    harmony: '平行三/六/四/五度与平行和弦（如平行大七、平行九和弦）；加六/加九、sus2/sus4、maj7、m7、全音阶经过和弦；避免强 V–I 终止，改用 IV–I、bVI–I、ii–I 或悬停不解决；低音常保持长音或缓慢移动。',
    texture: '高音区流动分解和弦/波浪琶音与散落的高音点；中声部平行和声或长音；左手中低音长音、五度空音与宽琶音；左右手交替接力流动，像水波与光影；大量延音（长时值）与踏板感（用长音+留白模拟）。',
    rhythm: '6/8 或 4/4；流动八分/十六分琶音与三连音、五连音感（可用三连音表达）；旋律节奏自由（长音、附点、切分、留白交替）；避免机械重复同一节奏型太久。',
    form: '雾状引子（高音区散落音型）→ 主题浮现（短动机+平行和声）→ 流动展开（琶音波浪、音区上移、和声色彩变化）→ 色彩高潮（厚平行和弦+高音长音）→ 消散尾声（动机碎片、高音渐稀、悬停和弦结束）。',
    melody: '短小动机在音区间漂浮：以级进与三度为主，常由平行和声或八度加倍；乐句呈波浪形，句尾多用长音悬停或下行消散；主题至少出现 3 次，但每次换和声色彩/音区/织体；高潮有明确的高音长音，结尾不强行解决。',
    signature: '平行和声 + 高音区波浪琶音 + 悬停不解决的色彩和弦。',
    avoid: '避免强功能和声与明确终止；避免只有无主题的琶音噪音；避免所有音都用同样力度。',
  }),
  defineStyle({
    id: 'pop',
    nameZh: '流行抒情',
    nameEn: 'Pop ballad',
    descriptionZh: '主歌—副歌对比与抓耳 hook 的钢琴流行抒情曲',
    descriptionEn: 'Verse-chorus piano ballad built around a catchy, repeatable hook',
    tempoRange: [64, 108],
    mode: '大调/小调流行语汇：C major、G major、D major、F major、A minor、E minor；主歌可偏小调或低音区，副歌转向关系大调或同主音大调提亮。',
    harmony: '流行经典进行：I–V–vi–IV、vi–IV–I–V、I–V–vi–iii–IV、IV–I–V–vi；副歌可用 IV–V–iii–vi 或 I–V–vi–IV 强化记忆点；加 sus4、add9、转位低音（如 I/3、V/7）与预副歌的 IV–V 推进；避免过于复杂的爵士和弦。',
    texture: '主歌：左手八度/根五低音+流动分解和弦（4 拍分解音型），右手单音旋律；预副歌加厚低音与和声，右手加入三度/六度叠奏；副歌：左手柱式和弦+八度根音，右手高音区旋律并叠加三度/六度/八度，织体最丰满；第二段副歌可加高八度与切分和弦。',
    rhythm: '4/4；主歌平稳八分/四分，预副歌用附点与切分推进，副歌用切分、附点与延音制造 hook 节奏；hook 的节奏型在副歌中重复出现；避免连续十六分音符填满。',
    form: '前奏（hook 预告或副歌和声）→ 主歌 A（低音区叙事）→ 预副歌 B（推进、和声上行）→ 副歌 C（hook，高音长音）→ 间奏/变奏（hook 动机发展）→ 第二段主歌 A′→ 预副歌 B′→ 副歌 C′（加厚/转调）→ 尾声（hook 动机+和弦收束）。',
    melody: '强记忆点 hook：2–4 小节的短句，音域集中（C4–C6），级进为主加三/四度跳进，节奏型固定且易哼唱；副歌最高音用长音（至少 1.5–2 拍）并重复出现；主歌旋律偏低、留白较多，副歌抬高音区形成对比；hook 在整曲至少出现 3 次（呈示→变奏/加花→再现/高潮）。',
    signature: '主歌/副歌对比 + 可重复的 hook 节奏型 + 副歌高音长音 + IV–V–I 推进。',
    avoid: '避免写成没有 hook 的通用抒情铺底；避免主歌和副歌一样响、一样密；避免复杂到无法哼唱的和声。',
  }),
]);

const STYLE_BY_ID = new Map(STYLES.map((style) => [style.id, style]));
const AUTO_STYLE = STYLE_BY_ID.get(DEFAULT_STYLE);
if (AUTO_STYLE === undefined) throw new Error('piano-studio: default style "auto" is missing from STYLES');

/**
 * Resolve a style id (or a style object with an `id`) to a preset.
 * Unknown, missing, or malformed ids fall back to the `auto` preset.
 *
 * @param {unknown} id
 * @returns {StylePreset}
 */
export function resolveStyle(id) {
  let key = id;
  if (key !== null && typeof key === 'object' && typeof key.id === 'string') key = key.id;
  if (typeof key === 'string') {
    const trimmed = key.trim();
    const found = STYLE_BY_ID.get(trimmed);
    if (found !== undefined) return found;
  }
  return AUTO_STYLE;
}

/** Whether `id` is one of the concrete (non-`auto`) presets. */
export function isConcreteStyle(id) {
  return typeof id === 'string' && id !== 'auto' && STYLE_BY_ID.has(id);
}

/** The concrete presets, i.e. everything except `auto`. */
export const CONCRETE_STYLES = Object.freeze(STYLES.filter((style) => style.id !== 'auto'));
