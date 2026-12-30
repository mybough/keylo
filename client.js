window.__ModuleLoader__.load({
  id: '@mybough/keylo',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useRef, useMemo, useCallback } = React;

    const NS = 'pianoStudio';
    const PANEL_ID = 'piano-studio';
    const API = 'api/piano-studio';
    const THREAD_KEY = 'pianoStudio.thread.v2';
    const PENDING_KEY = 'pianoStudio.pending.v2';

    // Vivid, readable note colours for the colored score (artwork palette).
    const ROLL_PALETTE = ['#3B82F6', '#0D9488', '#7C3AED', '#D97706', '#DB2777', '#0891B2'];

    // ---------------------------------------------------------------------
    // Copy. Keep zh and en key-for-key aligned.
    // ---------------------------------------------------------------------
    const zh = {
      panel: '钢琴工坊',
      title: '钢琴工坊',
      subtitle: 'Keylo v{version}',
      newPiece: '新作品',
      recent: '最近作品',
      info: '关于钢琴工坊',
      infoTitle: '关于钢琴工坊',
      infoClose: '关闭',
      infoPrivacy: '提示词会发送给当前 DSH 默认模型（与对话同一通道）；每次生成消耗模型额度，校验失败会自动重试一次。',
      infoRaw: '原始 JSON 与注入提示词不会显示在界面或 API 中；它们仅保留在本机输出目录的 JSON 里供调试。',
      infoCredits: 'AI 返回固定 JSON 乐谱，插件解析后用真实钢琴单音采样渲染。',
      infoSamples: '音色：Meta Open Sound · Meta Piano（CC0）',
      infoTech: '352 个单音采样 · 4 个力度层 · 48 kHz · 16-bit 立体声 WAV',
      infoOutput: '输出目录：{dir}',
      infoModel: '当前模型：{name}（{provider} / {model}，{source}）',
      infoSourceDefault: 'DSH 默认',
      infoSourceConfig: '插件配置',
      infoSourceFallback: '回退',
      infoVersion: '版本 {version}',
      welcomeTitle: '今天想听什么样的钢琴曲？',
      welcomeSubtitle: '描述一个画面、一段情绪或一个故事。选好风格与时长，AI 会先构思主题动机，再写出完整钢琴曲。',
      welcomeStyleLabel: '选择风格',
      welcomeIdeasLabel: '灵感',
      welcomeHistoryHint: '也可以从右上角「最近作品」载入一首，继续修改。',
      styleAuto: '自动',
      styleNone: '未记录',
      shuffleIdeas: '换一批',
      idea1: '雨夜窗边，一个人静静听雨；旋律孤独，尾声透出一点暖意。',
      idea2: '清晨薄雾里的森林，光线慢慢变亮，像新的一天刚刚开始。',
      idea3: '旧胶片电影里的重逢，克制、温柔，带一点遗憾。',
      idea4: '夏夜烟火散去后，只剩海风和未散尽的余温。',
      idea5: '深海里缓慢上升的光，神秘、空旷，最后归于平静。',
      idea6: '雪夜车站，末班车驶远，站台上只剩一盏暖灯。',
      idea7: '午后咖啡馆，阳光落在琴键上，慵懒而松弛的爵士小品。',
      idea8: '暴雨将至的旷野，风越来越急，最后云开见月。',
      placeholderNew: '描述你想要的钢琴曲，例如：雨夜窗边，一个人静静听雨…',
      placeholderRefine: '说说想怎么修改《{title}》，例如：第二段更明亮，结尾慢一点…',
      styleLabel: '风格',
      durationLabel: '时长',
      durationSeconds: '{n} 秒',
      durationHelp: '目标时长指音乐本体（允许约 ±5 秒 / 12%）；成品文件会多出约 1 秒余音',
      durationHelpAria: '关于目标时长',
      send: '发送',
      stop: '停止生成',
      stopping: '正在停止…',
      composerHint: 'Enter 发送 · Shift+Enter 换行',
      composerBusyHint: '正在生成，点击右侧按钮可停止',
      refineNotice: '正在修改《{title}》，点击上方“新作品”生成新歌',
      tokenAria: '查看本次 Token 用量',
      play: '播放',
      pause: '暂停',
      seekAria: '播放进度',
      stylePickerAria: '选择风格',
      durationPickerAria: '选择时长',
      optionSelected: '已选择',
      stageQueued: '准备生成',
      stageDownloading: '正在下载钢琴采样',
      stagePlanning: 'AI 正在构思主题与结构',
      stageComposing: 'AI 正在编写完整乐谱',
      stageRefining: 'AI 正在按你的要求修改乐谱',
      stageRendering: '正在用真实钢琴采样合成',
      stageEngraving: '正在排版五线谱',
      hintDownloading: '首次使用需要下载约 850 MB 采样包，请保持网络畅通',
      hintPlanning: '先确定风格、主题动机、和声与结构',
      hintComposing: '按主题蓝图写完整钢琴谱',
      hintRefining: '基于上一首重写完整曲目',
      hintRendering: '逐音混音 Meta Piano 24-bit 采样 → 16-bit WAV（48 kHz）',
      hintEngraving: '生成高音/低音谱表预览与 PDF',
      stepTheme: '构思主题',
      stepScore: '编写乐谱',
      stepAudio: '采样成曲',
      stepStaff: '排版五线谱',
      elapsed: '已用时 {seconds} 秒',
      elapsedHint: '曲目越长，等待越久',
      progressAria: '生成进度',
      progressPercent: '{n}%',
      errorTitle: '这次生成没有完成',
      errorRetry: '再试一次',
      errorDismiss: '关闭',
      detailLabel: '技术细节',
      noticeDismiss: '知道了',
      cancelledTitle: '已停止生成',
      cancelledBody: '当前作品没有保存；可以重试，或修改要求后再发。',
      retry: '再试一次',
      errCancelFailed: '停止失败，请稍后再试一次。',
      errPngFailed: '无法生成 PNG，请稍后重试。',
      errPromptRequired: '请先输入你想听的钢琴曲描述，或想怎么修改上一首。',
      errPromptTooLong: '提示词太长了，请精简后再试。',
      errBusy: '当前已有作品正在生成，请稍候再试。',
      errSamples: '钢琴采样未就绪，请检查采样目录配置。',
      errOutput: '输出目录不可写，请检查插件配置中的输出目录。',
      errJobExpired: '这次生成任务已过期，请重新生成。',
      errPieceMissing: '没有找到这首作品，可能已被移动或删除。',
      errBaseMissing: '要修改的上一首作品不存在，可能已被移除；请开始新作品。',
      errBaseInvalid: '上一首作品的数据不完整，无法继续修改；请开始新作品。',
      errSignIn: 'DeepSeek 账号尚未登录或登录已失效，请先在 DSH 中登录。',
      errForbidden: '没有权限执行该操作。',
      errModel: '当前 DSH 默认模型不可用，请检查 DSH 的模型设置。',
      errContext: '提示词过长，超出了模型的上下文长度，请精简后重试。',
      errRefused: '模型拒绝了这次创作请求，请换一种描述后再试。',
      errTimeout: 'AI 谱曲超时，请稍后重试或缩短目标时长。',
      errTruncated: 'AI 输出的乐谱过长被截断，请缩短目标时长或再试一次。',
      errScoreInvalid: 'AI 返回的乐谱未通过校验，已自动重试仍未通过，请再试一次。',
      errRateLimit: 'DeepSeek 当前繁忙或额度不足，请稍后重试。',
      errPolling: '与 DSH 的连接中断，任务可能仍在后台继续；请刷新页面后重试或稍后查看最近作品。',
      errNetwork: '无法连接到 DSH 服务，请检查连接后重试。',
      errInternal: '请求失败，请稍后重试。',
      errGeneric: '生成失败，请稍后重试。',
      audioFailed: '音频加载失败，文件可能已被移动或删除；请刷新最近作品后重试。',
      modelWarningTitle: '模型提醒',
      modelWarningSignIn: 'DeepSeek 账号尚未登录或登录已失效，请先在 DSH 中登录。',
      modelWarningEmpty: '未发现可用模型，请确认 DSH 中的 DeepSeek 账号已登录。',
      modelWarningMissing: 'DSH 默认模型 {model} 当前不在可用列表中，请检查 DSH 的模型设置。',
      samplesWarningTitle: '钢琴采样未就绪',
      samplesDownloadingTitle: '正在下载钢琴采样包',
      samplesDownloadingBody: '首次运行需要下载约 850 MB 的 Meta Piano 采样；下载校验后会解压到本地采样目录。',
      samplesDownloadProgress: '已下载 {done} / {total} MB（{percent}%）',
      samplesDownloadProgressUnknown: '已下载 {done} MB',
      samplesDownloadError: '采样包下载失败：{error}',
      samplesDownloadHint: '请检查网络，或手动将采样放到采样目录后重试。',
      samplesWarningBody: '请检查插件配置中的采样目录（sampleDir），或配置 samplePackUrl 让插件自动下载，然后重试。',
      samplesCount: '已找到 {found}/{expected} 个采样（缺失 {missing} 个）。',
      samplesPathLabel: '当前采样路径',
      statusErrorTitle: '无法读取插件状态',
      statusRetry: '重试',
      statusUnavailable: '状态不可用',
      tokensSummary: '本次生成消耗 {total} tokens（输入 {input} / 输出 {output}{extra}）',
      tokensExtra: '；{items}',
      tokensReasoning: '推理 {n}',
      tokensCalls: '{n} 次模型调用',
      tokensRetries: '含 {n} 次重试',
      tokensUnknown: '本次生成 Token 未记录',
      tokensError: '本次失败已消耗 {total} tokens',
      tokensShort: '{n} tokens',
      metaDuration: '{n} 秒',
      metaMusicTarget: '音乐 {music} 秒（目标 {target} 秒）',
      metaFile: '文件 {n} 秒',
      metaTempo: '{n} BPM',
      metaNotes: '{n} 个音符',
      metaStyle: '风格',
      metaRefined: '基于上一首修改',
      downloadWav: '下载 WAV',
      downloadPng: '下载彩色乐谱 PNG',
      downloadPdf: '下载五线谱 PDF',
      tabRoll: '彩色钢琴卷帘',
      tabStaff: '五线谱',
      staffLoading: '正在加载五线谱…',
      staffFailed: '五线谱预览加载失败，可下载 PDF 查看。',
      staffAria: '《{title}》五线谱预览',
      scoreAria: '彩色钢琴卷帘：{notes} 个音符，约 {seconds} 秒，音域 {low}–{high}',
      scoreEmpty: '没有可展示的音符',
      legendLow: '低音',
      legendHigh: '高音',
      audioAria: '试听《{title}》',
      historyTitle: '最近作品',
      historyHint: '点击作品载入当前对话；播放按钮会载入并试听，下载按钮只下载 WAV。',
      historyRefresh: '刷新',
      historyRefreshAria: '刷新最近作品',
      historyClose: '关闭最近作品',
      historyLoading: '正在读取作品…',
      historyEmptyTitle: '还没有作品',
      historyEmptyBody: '写下第一段灵感，让 AI 为你弹奏。',
      historyError: '读取最近作品失败',
      historyRetry: '重试',
      historyPlayAria: '播放并载入《{title}》',
      historyDownloadAria: '下载《{title}》的 WAV',
      historyLoadAria: '载入《{title}》到当前对话',
      historyLoadHint: '点击载入对话',
      historyLoadingPiece: '正在载入…',
      historyCurrent: '当前',
      doneAnnounce: '已生成《{title}》',
    };

    const en = {
      panel: 'Keylo',
      title: 'Keylo',
      subtitle: 'Keylo v{version}',
      newPiece: 'New piece',
      recent: 'Recent pieces',
      info: 'About Keylo',
      infoTitle: 'About Keylo',
      infoClose: 'Close',
      infoPrivacy: 'Your prompt is sent to the current DSH default model on the same channel as chat; each generation uses model quota and validation failures retry once.',
      infoRaw: 'Raw JSON and injected prompts are not shown in the UI or API; they stay in the local JSON sidecars for debugging only.',
      infoCredits: 'AI returns a fixed-format JSON score; the plugin parses it and renders it from real piano note samples.',
      infoSamples: 'Samples: Meta Open Sound · Meta Piano (CC0)',
      infoTech: '352 note samples · 4 velocity layers · 48 kHz · 16-bit stereo WAV',
      infoOutput: 'Output folder: {dir}',
      infoModel: 'Current model: {name} ({provider} / {model}, {source})',
      infoSourceDefault: 'DSH default',
      infoSourceConfig: 'plugin config',
      infoSourceFallback: 'fallback',
      infoVersion: 'Version {version}',
      welcomeTitle: 'What shall we play today?',
      welcomeSubtitle: 'Describe a scene, a feeling, or a story. Pick a style and length; AI plans the theme and motif first, then writes the full piano piece.',
      welcomeStyleLabel: 'Choose a style',
      welcomeIdeasLabel: 'Ideas',
      welcomeHistoryHint: 'You can also load a piece from Recent pieces in the top-right corner and keep refining it.',
      styleAuto: 'Auto',
      styleNone: 'Not recorded',
      shuffleIdeas: 'Shuffle',
      idea1: 'A rainy night by the window, listening to the rain alone; a lonely melody with a little warmth at the end.',
      idea2: 'A misty forest at dawn, light slowly growing, like a new day beginning.',
      idea3: 'A reunion in an old film: restrained, tender, with a touch of regret.',
      idea4: 'After the summer fireworks, only sea breeze and lingering warmth remain.',
      idea5: 'Light rising slowly in the deep sea; mysterious, spacious, finally calm.',
      idea6: 'A snowy station at night, the last train gone, one warm lamp on the platform.',
      idea7: 'An afternoon café, sunlight on the keys, a lazy, relaxed jazz miniature.',
      idea8: 'A field before a storm, wind rising, then the clouds part and the moon appears.',
      placeholderNew: 'Describe the piano piece you want, e.g. a rainy night by the window…',
      placeholderRefine: 'Tell me how to change {title}, e.g. brighter second section, slower ending…',
      styleLabel: 'Style',
      durationLabel: 'Length',
      durationSeconds: '{n}s',
      durationHelp: 'Target length is the music itself (about ±5s / 12%); the file adds about a second of ring-out',
      durationHelpAria: 'About target length',
      send: 'Send',
      stop: 'Stop',
      stopping: 'Stopping…',
      composerHint: 'Enter to send · Shift+Enter for a new line',
      composerBusyHint: 'Generating; use the button on the right to stop',
      refineNotice: 'Refining {title}; click “New piece” above to create a new song.',
      tokenAria: 'View token usage for this generation',
      play: 'Play',
      pause: 'Pause',
      seekAria: 'Playback position',
      stylePickerAria: 'Choose a style',
      durationPickerAria: 'Choose a length',
      optionSelected: 'Selected',
      stageQueued: 'Getting ready',
      stageDownloading: 'Downloading piano samples',
      stagePlanning: 'AI is planning the theme and structure',
      stageComposing: 'AI is writing the full score',
      stageRefining: 'AI is revising the score',
      stageRendering: 'Rendering with real piano samples',
      stageEngraving: 'Engraving the staff score',
      hintDownloading: 'First run downloads the ~850 MB sample pack; keep the connection active',
      hintPlanning: 'Choosing style, motif, harmony, and form first',
      hintComposing: 'Writing the complete piano score from the theme plan',
      hintRefining: 'Rewriting the whole piece from the previous one',
      hintRendering: 'Mixing 24-bit Meta Piano samples → 16-bit WAV (48 kHz) note by note',
      hintEngraving: 'Building the treble/bass staff preview and PDF',
      stepTheme: 'Theme',
      stepScore: 'Score',
      stepAudio: 'Audio',
      stepStaff: 'Staff',
      elapsed: '{seconds}s elapsed',
      elapsedHint: 'Longer pieces take longer',
      progressAria: 'Generation progress',
      progressPercent: '{n}%',
      errorTitle: 'This generation did not finish',
      errorRetry: 'Try again',
      errorDismiss: 'Dismiss',
      detailLabel: 'Technical detail',
      noticeDismiss: 'Got it',
      cancelledTitle: 'Generation stopped',
      cancelledBody: 'The current piece was not saved; you can retry or change your request and send again.',
      retry: 'Try again',
      errCancelFailed: 'Could not stop generation; please try again.',
      errPngFailed: 'Could not create the PNG; please try again.',
      errPromptRequired: 'Describe the piano piece you want, or how to change the previous one.',
      errPromptTooLong: 'The prompt is too long; shorten it and try again.',
      errBusy: 'Another piece is being generated; please wait and try again.',
      errSamples: 'Piano samples are not ready; check the sample directory setting.',
      errOutput: 'The output folder is not writable; check the outputDir setting.',
      errJobExpired: 'This generation task expired; please compose again.',
      errPieceMissing: 'That piece could not be found; it may have been moved or deleted.',
      errBaseMissing: 'The piece you wanted to refine no longer exists; start a new piece.',
      errBaseInvalid: 'The previous piece has incomplete score data and cannot be refined; start a new piece.',
      errSignIn: 'Your DeepSeek account is signed out or the session expired. Sign in through DSH first.',
      errForbidden: 'You do not have permission to do that.',
      errModel: 'The current DSH default model is unavailable; check DSH model settings.',
      errContext: 'The prompt exceeds the model context window; shorten it and try again.',
      errRefused: 'The model declined this request; try a different description.',
      errTimeout: 'AI composition timed out; try again or choose a shorter length.',
      errTruncated: 'The AI score was cut off; choose a shorter length or try again.',
      errScoreInvalid: 'The AI score did not pass validation even after one retry; please try again.',
      errRateLimit: 'DeepSeek is busy or your quota is exhausted; try again shortly.',
      errPolling: 'The connection to DSH was interrupted; the job may still be running in the background. Refresh the page and try again, or check Recent pieces later.',
      errNetwork: 'Could not reach the DSH service; check the connection and retry.',
      errInternal: 'The request failed; please try again.',
      errGeneric: 'Generation failed; please try again.',
      audioFailed: 'The audio could not be loaded; the file may have been moved or deleted. Refresh Recent pieces and try again.',
      modelWarningTitle: 'Model notice',
      modelWarningSignIn: 'Your DeepSeek account is signed out or the session expired. Sign in through DSH first.',
      modelWarningEmpty: 'No available models were found. Check that your DeepSeek account is signed in through DSH.',
      modelWarningMissing: 'The DSH default model {model} is not in the current model list. Check DSH model settings.',
      samplesWarningTitle: 'Piano samples are not ready',
      samplesDownloadingTitle: 'Downloading the piano sample pack',
      samplesDownloadingBody: 'First run downloads the ~850 MB Meta Piano sample pack; it is verified and extracted into the local sample folder.',
      samplesDownloadProgress: 'Downloaded {done} / {total} MB ({percent}%)',
      samplesDownloadProgressUnknown: 'Downloaded {done} MB',
      samplesDownloadError: 'Sample pack download failed: {error}',
      samplesDownloadHint: 'Check the connection, or place the samples in the sample folder manually and retry.',
      samplesWarningBody: 'Check the sampleDir setting, or configure samplePackUrl so the plugin can download the samples, then retry.',
      samplesCount: 'Found {found}/{expected} samples ({missing} missing).',
      samplesPathLabel: 'Current sample folder',
      statusErrorTitle: 'Could not read plugin status',
      statusRetry: 'Retry',
      statusUnavailable: 'Status unavailable',
      tokensSummary: 'This generation used {total} tokens (input {input} / output {output}{extra})',
      tokensExtra: '; {items}',
      tokensReasoning: 'reasoning {n}',
      tokensCalls: '{n} model call(s)',
      tokensRetries: '{n} retry/retries',
      tokensUnknown: 'Token usage was not recorded for this piece',
      tokensError: 'This failed attempt used {total} tokens',
      tokensShort: '{n} tokens',
      metaDuration: '{n}s',
      metaMusicTarget: 'Music {music}s (target {target}s)',
      metaFile: 'File {n}s',
      metaTempo: '{n} BPM',
      metaNotes: '{n} notes',
      metaStyle: 'Style',
      metaRefined: 'Refined from previous piece',
      downloadWav: 'Download WAV',
      downloadPng: 'Download colored score PNG',
      downloadPdf: 'Download staff PDF',
      tabRoll: 'Colored piano roll',
      tabStaff: 'Staff score',
      staffLoading: 'Loading staff score…',
      staffFailed: 'Could not load the staff preview; download the PDF instead.',
      staffAria: 'Staff score preview for {title}',
      scoreAria: 'Colored piano roll: {notes} notes, about {seconds}s, range {low}–{high}',
      scoreEmpty: 'No notes to show',
      legendLow: 'Low',
      legendHigh: 'High',
      audioAria: 'Play {title}',
      historyTitle: 'Recent pieces',
      historyHint: 'Click a piece to load it into the conversation; Play loads and plays it; Download only saves the WAV.',
      historyRefresh: 'Refresh',
      historyRefreshAria: 'Refresh recent pieces',
      historyClose: 'Close recent pieces',
      historyLoading: 'Loading pieces…',
      historyEmptyTitle: 'Nothing here yet',
      historyEmptyBody: 'Write your first idea and let AI play it for you.',
      historyError: 'Could not load recent pieces',
      historyRetry: 'Retry',
      historyPlayAria: 'Play and load {title}',
      historyDownloadAria: 'Download the WAV of {title}',
      historyLoadAria: 'Load {title} into the conversation',
      historyLoadHint: 'Click to load',
      historyLoadingPiece: 'Loading…',
      historyCurrent: 'Current',
      doneAnnounce: 'Created {title}',
    };

    // ---------------------------------------------------------------------
    // Utilities
    // ---------------------------------------------------------------------
    const ERROR_KEYS = {
      PROMPT_REQUIRED: 'errPromptRequired',
      PROMPT_TOO_LONG: 'errPromptTooLong',
      BODY_TOO_LARGE: 'errPromptTooLong',
      INVALID_BODY: 'errInternal',
      INTERNAL: 'errInternal',
      BUSY: 'errBusy',
      RATE_LIMIT: 'errRateLimit',
      QUOTA: 'errRateLimit',
      ACCOUNT_QUOTA: 'errRateLimit',
      SAMPLES_NOT_READY: 'errSamples',
      OUTPUT_NOT_WRITABLE: 'errOutput',
      JOB_NOT_FOUND: 'errJobExpired',
      PIECE_NOT_FOUND: 'errPieceMissing',
      AUDIO_NOT_FOUND: 'errPieceMissing',
      BASE_NOT_FOUND: 'errBaseMissing',
      BASE_NOT_PLAYABLE: 'errBaseInvalid',
      INVALID_BASE: 'errBaseInvalid',
      ACCOUNT_SIGN_IN_REQUIRED: 'errSignIn',
      ACCOUNT_TOKEN_INVALID: 'errSignIn',
      AUTH: 'errSignIn',
      MISSING_CREDENTIAL: 'errSignIn',
      INVALID_CREDENTIAL: 'errSignIn',
      NO_CREDENTIAL_STORE: 'errSignIn',
      HTTP_401: 'errSignIn',
      HTTP_403: 'errForbidden',
      HTTP_429: 'errRateLimit',
      NO_ADAPTER: 'errModel',
      UNKNOWN_MODEL: 'errModel',
      MODEL_UNSUPPORTED: 'errModel',
      NO_LLM: 'errModel',
      CONTEXT_WINDOW_EXCEEDED: 'errContext',
      CONTENT_REFUSED: 'errRefused',
      TIMEOUT: 'errTimeout',
      TRUNCATED: 'errTruncated',
      INVALID_JSON: 'errScoreInvalid',
      NOTES_MISSING: 'errScoreInvalid',
      TOO_FEW_NOTES: 'errScoreInvalid',
      TOO_MANY_NOTES: 'errScoreInvalid',
      NO_VALID_NOTES: 'errScoreInvalid',
      INVALID_NOTES: 'errScoreInvalid',
      TOO_DENSE: 'errScoreInvalid',
      LENGTH_MISMATCH: 'errScoreInvalid',
      BAD_FINISH: 'errScoreInvalid',
      COMPOSE_FAILED: 'errGeneric',
      TRANSPORT: 'errNetwork',
      NETWORK: 'errNetwork',
      POLL_FAILED: 'errPolling',
    };

    function localizeError(error, t) {
      const code = error && typeof error === 'object' ? error.code : undefined;
      let key = code === undefined ? undefined : ERROR_KEYS[code];
      if (key === undefined && typeof code === 'string') {
        if (code.startsWith('HTTP_5')) key = 'errInternal';
        else if (code.startsWith('HTTP_4')) key = 'errGeneric';
      }
      let message;
      let detail = error && typeof error === 'object' ? error.detail : undefined;
      if (key !== undefined) message = t(key);
      else if (error && error.name === 'AbortError') message = t('errGeneric');
      else if (code !== undefined) {
        message = t('errInternal');
        if (!detail && error && error.message) detail = error.message;
      } else {
        message = (error && error.message) || t('errGeneric');
      }
      if (!detail && key !== undefined && error && error.message && error.message !== message) detail = error.message;
      return { message, detail };
    }

    function modelWarningText(model, t) {
      if (!model || (!model.warning && !model.warningCode)) return null;
      switch (model.warningCode) {
        case 'SIGN_IN_REQUIRED': return t('modelWarningSignIn');
        case 'MODEL_EMPTY': return t('modelWarningEmpty');
        case 'MODEL_MISSING': return t('modelWarningMissing', { model: model.model });
        default: return model.warning || null;
      }
    }

    function isZhDocument() {
      try { return /^zh/i.test(document.documentElement.lang || 'zh'); } catch { return true; }
    }

    function styleLabel(style, t, isZh) {
      if (!style || !style.id) return t('styleNone');
      if (style.id === 'auto') return t('styleAuto');
      return (isZh ? style.nameZh : style.nameEn) || style.id;
    }

    function styleDescription(style, isZh) {
      if (!style) return '';
      return (isZh ? style.descriptionZh : style.descriptionEn) || '';
    }

    function formatInt(value, isZh) {
      const n = Number(value);
      if (!Number.isFinite(n)) return '—';
      try { return new Intl.NumberFormat(isZh ? 'zh-CN' : 'en-US').format(Math.round(n)); } catch { return String(Math.round(n)); }
    }

    function fmtDuration(value) {
      const n = Number(value);
      if (!Number.isFinite(n)) return '—';
      return String(Math.round(n * 10) / 10);
    }

    function formatClock(value) {
      const n = Math.max(0, Number(value) || 0);
      const minutes = Math.floor(n / 60);
      const seconds = Math.floor(n % 60);
      return `${minutes}:${String(seconds).padStart(2, '0')}`;
    }

    function formatDate(value) {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      try {
        const language = (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang) || undefined;
        return new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(date);
      } catch {
        return date.toLocaleString();
      }
    }

    function usageTotal(usage) {
      if (!usage || typeof usage !== 'object') return 0;
      const input = Number(usage.inputTokens) || 0;
      const output = Number(usage.outputTokens) || 0;
      const total = Number(usage.totalTokens);
      return Number.isFinite(total) && total > 0 ? total : input + output;
    }

    function usageText(usage, t, isZh, { attempts = 1, planAttempts = 0 } = {}) {
      if (!usage || typeof usage !== 'object') return t('tokensUnknown');
      const input = Number(usage.inputTokens) || 0;
      const output = Number(usage.outputTokens) || 0;
      const total = usageTotal(usage);
      const reasoning = Number(usage.reasoningTokens) || 0;
      const calls = Number(usage.calls) || 0;
      const retries = Math.max(0, (Number(attempts) || 1) - 1) + Math.max(0, (Number(planAttempts) || 0) - 1);
      const items = [];
      if (reasoning > 0) items.push(t('tokensReasoning', { n: formatInt(reasoning, isZh) }));
      if (calls > 0) items.push(t('tokensCalls', { n: formatInt(calls, isZh) }));
      if (retries > 0) items.push(t('tokensRetries', { n: formatInt(retries, isZh) }));
      const extra = items.length > 0 ? t('tokensExtra', { items: items.join(isZh ? '；' : ' · ') }) : '';
      return t('tokensSummary', {
        total: formatInt(total, isZh), input: formatInt(input, isZh), output: formatInt(output, isZh), extra,
      });
    }

    function uid() {
      return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    }

    function readStorage(key, fallback) {
      try {
        const raw = sessionStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch { return fallback; }
    }

    function writeStorage(key, value) {
      try { sessionStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable or full */ }
    }

    function removeStorage(key) {
      try { sessionStorage.removeItem(key); } catch { /* ignore */ }
    }

    async function apiFetch(path, { method = 'GET', body } = {}) {
      let response;
      try {
        response = await fetch(`${API}/${path}`, {
          method,
          credentials: 'same-origin',
          headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
      } catch (error) {
        if (error && error.name === 'AbortError') throw error;
        const failure = new Error((error && error.message) || 'network error');
        failure.code = 'NETWORK';
        throw failure;
      }
      let data = null;
      try { data = await response.json(); } catch { /* non-JSON response */ }
      if (!response.ok) {
        const info = data && typeof data === 'object' && data.error && typeof data.error === 'object' ? data.error : {};
        const failure = new Error(info.message || `HTTP ${response.status}`);
        failure.code = info.code || `HTTP_${response.status}`;
        failure.detail = info.detail;
        failure.status = response.status;
        throw failure;
      }
      return data;
    }

    function midiName(midi) {
      const names = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
      const octave = Math.floor(midi / 12) - 1;
      return `${names[((midi % 12) + 12) % 12]}${octave}`;
    }

    function parseTimeSignature(value) {
      const match = /^(\d+)\/(\d+)$/u.exec(String(value || ''));
      if (!match) return [4, 4];
      const numerator = Number(match[1]);
      const denominator = Number(match[2]);
      if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || numerator <= 0 || denominator <= 0) return [4, 4];
      return [numerator, denominator];
    }

    function rollColor(midi) {
      if (midi < 36) return ROLL_PALETTE[0];
      if (midi < 48) return ROLL_PALETTE[1];
      if (midi < 60) return ROLL_PALETTE[2];
      if (midi < 72) return ROLL_PALETTE[3];
      if (midi < 84) return ROLL_PALETTE[4];
      return ROLL_PALETTE[5];
    }

    function prefersReducedMotion() {
      try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
    }

    function clamp(value, min, max) { return Math.min(max, Math.max(min, value)); }

    function safeFileName(value, fallback) {
      const base = String(value || '').replace(/[\\/:*?"<>|\u0000-\u001f]/gu, ' ').replace(/\s+/gu, ' ').trim().slice(0, 40);
      return base.length > 0 ? base : fallback;
    }

    // Cache-busting for piece assets: re-engraved staff/PDF and re-tagged WAVs
    // keep the same piece id, so old thread cards must still fetch the new files.
    const ASSET_VERSION = '4';
    function withAssetVersion(url) {
      if (typeof url !== 'string') return url;
      if (!/api\/piano-studio\/(audio|staff)\?/u.test(url)) return url;
      if (/[?&]v=/u.test(url)) return url;
      return `${url}&v=${ASSET_VERSION}`;
    }

    // ---------------------------------------------------------------------
    // Icons & chrome
    // ---------------------------------------------------------------------
    function PianoMark({ size = 28 }) {
      return h('svg', {
        width: size, height: size, viewBox: '0 0 18 18', fill: 'none',
        'aria-hidden': true, focusable: 'false', style: { display: 'block', flex: 'none' },
      },
      h('rect', { x: '2.1', y: '4.1', width: '13.8', height: '9.8', rx: '2.9', stroke: 'currentColor', strokeWidth: '1.22' }),
      h('path', { d: 'M6.7 8.2V13.9M11.3 8.2V13.9', stroke: 'currentColor', strokeWidth: '1.12', strokeLinecap: 'round' }),
      h('path', { d: 'M6.7 4.2V7.5M11.3 4.2V7.5', stroke: 'currentColor', strokeWidth: '2.0', strokeLinecap: 'round' }));
    }

    function SvgIcon({ children, size = 18, viewBox = '0 0 24 24', strokeWidth = 1.8, fill = 'none' }) {
      return h('svg', {
        width: size, height: size, viewBox, fill, stroke: 'currentColor', strokeWidth,
        strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, focusable: 'false',
        style: { display: 'block', flex: 'none' },
      }, children);
    }

    function IconSend({ size = 18 }) {
      return h(SvgIcon, { size, strokeWidth: 2.1 }, h('path', { d: 'M12 19V5' }), h('path', { d: 'M6.5 10.5L12 5L17.5 10.5' }));
    }
    function IconStop({ size = 16 }) {
      return h(SvgIcon, { size }, h('rect', { x: '6.5', y: '6.5', width: '11', height: '11', rx: '2.2', fill: 'currentColor', stroke: 'none' }));
    }
    function IconPlay({ size = 16 }) {
      return h(SvgIcon, { size }, h('path', { d: 'M8 5.2L18.2 12L8 18.8V5.2Z', fill: 'currentColor', stroke: 'none' }));
    }
    function IconDownload({ size = 16 }) {
      return h(SvgIcon, { size }, h('path', { d: 'M12 4V15' }), h('path', { d: 'M7.5 10.5L12 15L16.5 10.5' }), h('path', { d: 'M5 19.5H19' }));
    }
    function IconRefresh({ size = 16 }) {
      return h(SvgIcon, { size }, h('path', { d: 'M19 8.2A8 8 0 1 0 20 13' }), h('path', { d: 'M19 4V8.5H14.5' }));
    }
    function IconShuffle({ size = 15 }) {
      return h(SvgIcon, { size },
        h('path', { d: 'M4 7H7.2C9.2 7 10.8 8 12 9.7L12.6 10.6C13.8 12.3 15.4 13.3 17.4 13.3H20' }),
        h('path', { d: 'M4 16.6H7.2C8.9 16.6 10.3 15.9 11.5 14.6' }),
        h('path', { d: 'M15 9.6C16.1 8.4 17.4 7.7 19 7.7H20' }),
        h('path', { d: 'M17.6 5.4L20 7.7L17.6 10' }),
        h('path', { d: 'M17.6 11.2L20 13.5L17.6 15.8' }));
    }
    function IconWarning({ size = 18 }) {
      return h(SvgIcon, { size }, h('path', { d: 'M12 4.2L21 19.2H3L12 4.2Z' }), h('path', { d: 'M12 9.4V13.6' }), h('circle', { cx: '12', cy: '16.4', r: '0.75', fill: 'currentColor', stroke: 'none' }));
    }
    function IconInfo({ size = 18 }) {
      return h(SvgIcon, { size }, h('circle', { cx: '12', cy: '12', r: '8.5' }), h('path', { d: 'M12 11V16.2' }), h('circle', { cx: '12', cy: '7.9', r: '0.8', fill: 'currentColor', stroke: 'none' }));
    }
    function IconPlus({ size = 16 }) {
      return h(SvgIcon, { size }, h('path', { d: 'M12 5V19' }), h('path', { d: 'M5 12H19' }));
    }
    function IconList({ size = 16 }) {
      return h(SvgIcon, { size }, h('path', { d: 'M8.5 7H20' }), h('path', { d: 'M8.5 12H20' }), h('path', { d: 'M8.5 17H20' }), h('circle', { cx: '4.6', cy: '7', r: '1.1', fill: 'currentColor', stroke: 'none' }), h('circle', { cx: '4.6', cy: '12', r: '1.1', fill: 'currentColor', stroke: 'none' }), h('circle', { cx: '4.6', cy: '17', r: '1.1', fill: 'currentColor', stroke: 'none' }));
    }
    function IconClose({ size = 18 }) {
      return h(SvgIcon, { size }, h('path', { d: 'M6 6L18 18' }), h('path', { d: 'M18 6L6 18' }));
    }
    function IconMusic({ size = 18 }) {
      return h(SvgIcon, { size },
        h('path', { d: 'M9 17.5V6.2L19 4.4V15.8' }),
        h('path', { d: 'M9 17.5A2.8 2.8 0 1 1 6.2 14.7A2.8 2.8 0 0 1 9 17.5Z' }),
        h('path', { d: 'M19 15.8A2.8 2.8 0 1 1 16.2 13A2.8 2.8 0 0 1 19 15.8Z' }),
        h('path', { d: 'M9 9.2L19 7.4' }));
    }
    function IconChevron({ size = 14 }) {
      return h(SvgIcon, { size }, h('path', { d: 'M6 9L12 15L18 9' }));
    }
    function IconPause({ size = 16 }) {
      return h(SvgIcon, { size }, h('rect', { x: '7', y: '5.5', width: '3.4', height: '13', rx: '1.2', fill: 'currentColor', stroke: 'none' }), h('rect', { x: '13.6', y: '5.5', width: '3.4', height: '13', rx: '1.2', fill: 'currentColor', stroke: 'none' }));
    }
    function IconClock({ size = 14 }) {
      return h(SvgIcon, { size }, h('circle', { cx: '12', cy: '12', r: '8.2' }), h('path', { d: 'M12 7.4V12L15.1 14.2' }));
    }
    function IconCheck({ size = 13 }) {
      return h(SvgIcon, { size, strokeWidth: 2.2 }, h('path', { d: 'M5 12.6L9.8 17.2L19 7.2' }));
    }

    /** Small per-style glyph used on the welcome cards and in the picker. */
    function StyleGlyph({ id, size = 16 }) {
      const common = { size, viewBox: '0 0 24 24', strokeWidth: 1.7 };
      switch (id) {
        case 'cinematic': return h(SvgIcon, common, h('rect', { x: '3.5', y: '5.5', width: '17', height: '13', rx: '2.4' }), h('path', { d: 'M8 5.8V18.2M16 5.8V18.2M3.8 9.6H8M3.8 14.4H8M16 9.6H20.2M16 14.4H20.2' }));
        case 'romantic': return h(SvgIcon, common, h('path', { d: 'M12 20.2C9.4 18.4 4 14.4 4 9.6A4.2 4.2 0 0 1 12 7.5A4.2 4.2 0 0 1 20 9.6C20 14.4 14.6 18.4 12 20.2Z' }));
        case 'jazz': return h(SvgIcon, common, h('path', { d: 'M18.6 14.2A7.2 7.2 0 0 1 9.8 5.4A7.2 7.2 0 1 0 18.6 14.2Z' }), h('path', { d: 'M17.2 6.2L18.2 4.6M19.6 9.4L21.3 9.2' }));
        case 'minimal': return h(SvgIcon, common, h('circle', { cx: '12', cy: '12', r: '7.6' }), h('circle', { cx: '12', cy: '12', r: '2.4', fill: 'currentColor', stroke: 'none' }));
        case 'chinese': return h(SvgIcon, common, h('path', { d: 'M5 19.2C8.6 19 11.4 16.6 12 12.6C12.8 8.6 15.6 5.6 19.2 4.8C19 8.6 17 11.6 13.4 13.2C12.8 16.8 10.4 19.1 5 19.2Z' }), h('path', { d: 'M7.6 16.4C10.2 13.4 13.2 10.4 17 7.2' }));
        case 'dreamy': return h(SvgIcon, common, h('path', { d: 'M7.2 18.4H17A3.8 3.8 0 0 0 17.6 10.9A5.6 5.6 0 0 0 6.7 9.8A4.3 4.3 0 0 0 7.2 18.4Z' }), h('path', { d: 'M9 6.2V4.2M6.2 7.2L4.8 5.8M17.2 5.2L18.6 3.8' }));
        case 'pop': return h(SvgIcon, common, h('path', { d: 'M12 4.2L14.3 9.3L19.8 10L15.8 13.8L16.8 19.2L12 16.5L7.2 19.2L8.2 13.8L4.2 10L9.7 9.3L12 4.2Z' }));
        case 'auto':
        default: return h(SvgIcon, common, h('path', { d: 'M12 4.4L13.4 9.2L18.2 10.6L13.4 12L12 16.8L10.6 12L5.8 10.6L10.6 9.2L12 4.4Z' }), h('path', { d: 'M18.4 15.2L19.1 17.3L21.2 18L19.1 18.7L18.4 20.8L17.7 18.7L15.6 18L17.7 17.3L18.4 15.2Z' }));
      }
    }

    function Notice({ tone = 'info', title, icon, children, actions, role = 'status' }) {
      return h('div', { className: `piano-notice piano-notice-${tone}`, role },
        h('div', { className: 'piano-notice-icon' }, icon || (tone === 'error' || tone === 'warn' ? h(IconWarning, { size: 18 }) : h(IconInfo, { size: 18 }))),
        h('div', { className: 'piano-notice-body' },
          title ? h('div', { className: 'piano-notice-title' }, title) : null,
          h('div', { className: 'piano-notice-text' }, children),
          actions ? h('div', { className: 'piano-notice-actions' }, actions) : null,
        ));
    }

    // ---------------------------------------------------------------------
    // Colored piano roll (SVG in page, canvas export for PNG)
    // ---------------------------------------------------------------------
    function buildRollModel(score) {
      const notes = Array.isArray(score && score.notes)
        ? score.notes.filter((note) => note && Number.isFinite(note.start) && Number.isFinite(note.duration) && Number.isFinite(note.midi) && Number.isFinite(note.velocity))
        : [];
      if (notes.length === 0) return null;
      let minMidi = Infinity;
      let maxMidi = -Infinity;
      let maxEnd = 1;
      for (const note of notes) {
        if (note.midi < minMidi) minMidi = note.midi;
        if (note.midi > maxMidi) maxMidi = note.midi;
        const end = note.start + note.duration;
        if (end > maxEnd) maxEnd = end;
      }
      const totalBeats = Math.max(Number(score.endBeat) || 0, Number(score.totalBeats) || 0, maxEnd, 1);
      let lo = Math.max(21, minMidi - 3);
      let hi = Math.min(108, maxMidi + 3);
      if (hi - lo < 24) {
        const mid = (lo + hi) / 2;
        lo = Math.max(21, Math.floor(mid - 12));
        hi = Math.min(108, lo + 24);
        if (hi - lo < 24) lo = Math.max(21, hi - 24);
      }
      const [numerator, denominator] = parseTimeSignature(score.timeSignature);
      const barBeats = Math.max(0.5, (numerator * 4) / denominator);
      const bars = Math.max(1, Math.ceil(totalBeats / barBeats - 1e-6));
      const seconds = Number.isFinite(Number(score.actualSec))
        ? Number(score.actualSec)
        : ((Number(score.endBeat) || 0) * 60) / (Number(score.tempo) || 60);
      return { notes, minMidi, maxMidi, lo, hi, totalBeats, barBeats, bars, seconds };
    }

    function PianoRoll({ score, t, currentTime = 0 }) {
      const model = useMemo(() => {
        const base = buildRollModel(score);
        if (base === null) return null;
        const W = 1000;
        const H = 200;
        const padL = 42;
        const padR = 10;
        const padT = 12;
        const padB = 26;
        const plotW = W - padL - padR;
        const plotH = H - padT - padB;
        const beatW = plotW / base.totalBeats;
        const span = base.hi - base.lo + 1;
        const noteH = Math.max(3.2, Math.min(8, (plotH / span) * 0.74));
        const yFor = (midi) => padT + ((base.hi - midi) / (base.hi - base.lo)) * (plotH - noteH);
        const labelStep = base.bars > 32 ? 8 : base.bars > 16 ? 4 : base.bars > 8 ? 2 : 1;
        const grid = [];
        for (let bar = 0; bar <= base.bars; bar += 1) {
          const x = padL + Math.min(base.totalBeats, bar * base.barBeats) * beatW;
          grid.push(h('line', {
            key: `bar-${bar}`, x1: x, x2: x, y1: padT, y2: H - padB,
            stroke: 'var(--dsw-alias-border-l1)', strokeWidth: bar === 0 || bar === base.bars ? 1.2 : 0.8,
          }));
          if (bar < base.bars && bar % labelStep === 0) {
            grid.push(h('text', {
              key: `barlabel-${bar}`, x: x + 3, y: H - 8,
              style: { fill: 'var(--dsw-alias-label-tertiary)', fontSize: '12px' },
            }, String(bar + 1)));
          }
        }
        const octaveLabels = [];
        for (let octave = 0; octave <= 8; octave += 1) {
          const midi = (octave + 1) * 12;
          if (midi < base.lo || midi > base.hi) continue;
          const y = padT + ((base.hi - midi) / (base.hi - base.lo)) * (plotH - noteH) + noteH / 2;
          octaveLabels.push(h('line', {
            key: `octline-${octave}`, x1: padL - 4, x2: W - padR, y1: y, y2: y,
            stroke: 'var(--dsw-alias-border-l1)', strokeWidth: '1', strokeDasharray: '2 4',
          }));
          octaveLabels.push(h('text', {
            key: `octlabel-${octave}`, x: 4, y: y + 4,
            style: { fill: 'var(--dsw-alias-label-tertiary)', fontSize: '12px' },
          }, `C${octave}`));
        }
        const rects = base.notes.map((note, index) => {
          const x = padL + note.start * beatW + 0.5;
          const width = Math.max(2.2, Math.min(padL + plotW - x, note.duration * beatW - 1));
          const y = yFor(note.midi);
          const opacity = 0.68 + 0.32 * Math.min(1, Math.max(0, note.velocity / 127));
          return h('rect', {
            key: `note-${index}`, x, y, width, height: noteH, rx: Math.min(2.4, noteH / 2),
            style: { fill: rollColor(note.midi), opacity },
          });
        });
        return { W, H, grid, octaveLabels, rects, padL, padT, padB, plotW, ...base };
      }, [score]);

      if (model === null) return h('div', { className: 'piano-roll-empty' }, t('scoreEmpty'));
      const ariaLabel = t('scoreAria', {
        notes: model.notes.length,
        seconds: fmtDuration(model.seconds),
        low: midiName(model.minMidi),
        high: midiName(model.maxMidi),
      });
      let playhead = null;
      if (currentTime > 0.05) {
        const tempo = Number(score && score.tempo) > 0 ? Number(score.tempo) : 60;
        const beat = currentTime * (tempo / 60);
        const ratio = clamp(beat / Math.max(0.001, model.totalBeats), 0, 1);
        const px = model.padL + ratio * model.plotW;
        playhead = h('g', { className: 'piano-roll-playhead', 'aria-hidden': true },
          h('line', { x1: px, x2: px, y1: 6, y2: model.H - model.padB + 4, stroke: 'var(--dsw-alias-label-primary)', strokeWidth: '1.8', strokeLinecap: 'round', opacity: '0.9' }),
          h('circle', { cx: px, cy: 7, r: '4.2', fill: 'var(--dsw-alias-label-primary)' }));
      }
      return h('div', { className: 'piano-roll-scroll' },
        h('svg', {
          className: 'piano-roll-svg', viewBox: `0 0 ${model.W} ${model.H}`,
          preserveAspectRatio: 'none', role: 'img', 'aria-label': ariaLabel,
        }, ...model.grid, ...model.octaveLabels, ...model.rects, playhead));
    }

    function canvasRoundRect(ctx, x, y, w, h, r) {
      const radius = Math.min(r, w / 2, h / 2);
      ctx.beginPath();
      ctx.moveTo(x + radius, y);
      ctx.arcTo(x + w, y, x + w, y + h, radius);
      ctx.arcTo(x + w, y + h, x, y + h, radius);
      ctx.arcTo(x, y + h, x, y, radius);
      ctx.arcTo(x, y, x + w, y, radius);
      ctx.closePath();
    }

    function wrapCanvasText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 2) {
      const chars = Array.from(String(text || ''));
      let line = '';
      let lines = 0;
      for (let i = 0; i < chars.length; i += 1) {
        const test = line + chars[i];
        if (ctx.measureText(test).width > maxWidth && line.length > 0) {
          ctx.fillText(line, x, y + lines * lineHeight);
          lines += 1;
          line = chars[i];
          if (lines >= maxLines) { line = ''; break; }
        } else {
          line = test;
        }
      }
      if (line.length > 0 && lines < maxLines) {
        if (lines === maxLines - 1 && chars.length > 0) {
          let truncated = line;
          while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) truncated = truncated.slice(0, -1);
          ctx.fillText(lines === 0 ? truncated : `${truncated}…`, x, y + lines * lineHeight);
        } else {
          ctx.fillText(line, x, y + lines * lineHeight);
        }
      }
      return y + Math.min(lines + 1, maxLines) * lineHeight;
    }

    // --- PNG metadata (tEXt "Software"/"Author"/"Comment" = KeyloAI) ---------
    const CRC_TABLE = (() => {
      const table = new Uint32Array(256);
      for (let n = 0; n < 256; n += 1) {
        let c = n;
        for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        table[n] = c >>> 0;
      }
      return table;
    })();
    function crc32(bytes) {
      let c = 0xffffffff;
      for (let i = 0; i < bytes.length; i += 1) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    }
    function asciiBytes(text) {
      const out = new Uint8Array(text.length);
      for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0x7f;
      return out;
    }
    function pngTextChunk(keyword, text) {
      const key = asciiBytes(keyword);
      const value = asciiBytes(text);
      const data = new Uint8Array(key.length + 1 + value.length);
      data.set(key, 0);
      data[key.length] = 0;
      data.set(value, key.length + 1);
      const type = asciiBytes('tEXt');
      const out = new Uint8Array(12 + data.length);
      const view = new DataView(out.buffer);
      view.setUint32(0, data.length, false);
      out.set(type, 4);
      out.set(data, 8);
      const crcSrc = new Uint8Array(4 + data.length);
      crcSrc.set(type, 0);
      crcSrc.set(data, 4);
      view.setUint32(8 + data.length, crc32(crcSrc), false);
      return out;
    }
    function addPngMetadata(pngBytes, entries) {
      // PNG signature + ... + IEND (last 12 bytes). Insert tEXt chunks before IEND.
      if (!(pngBytes instanceof Uint8Array) || pngBytes.length < 20) return pngBytes;
      const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
      for (let i = 0; i < sig.length; i += 1) if (pngBytes[i] !== sig[i]) return pngBytes;
      const chunks = entries.map(([keyword, text]) => pngTextChunk(keyword, text));
      const extra = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const out = new Uint8Array(pngBytes.length + extra);
      const iendStart = pngBytes.length - 12;
      out.set(pngBytes.subarray(0, iendStart), 0);
      let at = iendStart;
      for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
      out.set(pngBytes.subarray(iendStart), at);
      return out;
    }

    async function downloadRollPng(piece, t, isZh) {
      try {
        const score = piece.notation;
        const base = buildRollModel(score);
        if (base === null) return false;
        const W = 1600;
        const H = 860;
        const canvas = document.createElement('canvas');
        canvas.width = W;
        canvas.height = H;
        const ctx = canvas.getContext('2d');
        if (!ctx) return false;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, W, H);
        const fontFamily = '"Microsoft YaHei", "PingFang SC", "Noto Sans SC", "Segoe UI", sans-serif';
        ctx.fillStyle = '#141414';
        ctx.font = `600 44px ${fontFamily}`;
        ctx.fillText(String(piece.title || 'Keylo'), 72, 84);
        ctx.fillStyle = '#444444';
        ctx.font = `400 20px ${fontFamily}`;
        let y = 120;
        if (piece.description) y = wrapCanvasText(ctx, piece.description, 72, y + 12, W - 144, 30, 2) + 6;
        const styleName = styleLabel(piece.style, t, isZh);
        ctx.fillStyle = '#666666';
        ctx.font = `400 18px ${fontFamily}`;
        const meta = [
          styleName,
          t('metaMusicTarget', { music: fmtDuration(piece.durationSec), target: fmtDuration(piece.durationTargetSec) }),
          t('metaTempo', { n: piece.tempo }),
          piece.key,
          piece.timeSignature,
          t('metaNotes', { n: piece.noteCount }),
        ].filter(Boolean).join('  ·  ');
        ctx.fillText(meta, 72, Math.max(y + 8, 160));
        const plotTop = 206;
        const plotBottom = 748;
        const left = 88;
        const right = 1540;
        const plotW = right - left;
        const plotH = plotBottom - plotTop;
        const beatW = plotW / base.totalBeats;
        const span = base.hi - base.lo + 1;
        const noteH = Math.max(5, Math.min(12, (plotH / span) * 0.74));
        const yFor = (midi) => plotTop + ((base.hi - midi) / (base.hi - base.lo)) * (plotH - noteH);
        // bar lines + bar numbers
        ctx.font = `400 15px ${fontFamily}`;
        const labelStep = base.bars > 32 ? 8 : base.bars > 16 ? 4 : base.bars > 8 ? 2 : 1;
        for (let bar = 0; bar <= base.bars; bar += 1) {
          const x = left + Math.min(base.totalBeats, bar * base.barBeats) * beatW;
          ctx.strokeStyle = bar === 0 || bar === base.bars ? '#D0D0D0' : '#ECECEC';
          ctx.lineWidth = bar === 0 || bar === base.bars ? 1.6 : 1;
          ctx.beginPath();
          ctx.moveTo(x, plotTop);
          ctx.lineTo(x, plotBottom);
          ctx.stroke();
          if (bar < base.bars && bar % labelStep === 0) {
            ctx.fillStyle = '#8A8A8A';
            ctx.fillText(String(bar + 1), x + 4, plotBottom + 22);
          }
        }
        // octave guides
        for (let octave = 0; octave <= 8; octave += 1) {
          const midi = (octave + 1) * 12;
          if (midi < base.lo || midi > base.hi) continue;
          const yy = plotTop + ((base.hi - midi) / (base.hi - base.lo)) * (plotH - noteH) + noteH / 2;
          ctx.strokeStyle = '#F0F0F0';
          ctx.setLineDash([4, 6]);
          ctx.beginPath();
          ctx.moveTo(left - 6, yy);
          ctx.lineTo(right, yy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = '#8A8A8A';
          ctx.fillText(`C${octave}`, 38, yy + 5);
        }
        const barStart = (bar) => left + Math.min(base.totalBeats, bar * base.barBeats) * beatW;
        for (const note of base.notes) {
          const x = left + note.start * beatW + 0.5;
          const w = Math.max(3, Math.min(right - x, note.duration * beatW - 1));
          const yy = yFor(note.midi);
          const opacity = 0.7 + 0.3 * Math.min(1, Math.max(0, note.velocity / 127));
          ctx.globalAlpha = opacity;
          ctx.fillStyle = rollColor(note.midi);
          canvasRoundRect(ctx, x, yy, w, noteH, Math.min(3, noteH / 2));
          ctx.fill();
          ctx.globalAlpha = 1;
        }
        // legend
        const grad = ctx.createLinearGradient(W - 300, 58, W - 72, 58);
        ROLL_PALETTE.forEach((color, index) => grad.addColorStop(index / (ROLL_PALETTE.length - 1), color));
        ctx.fillStyle = grad;
        canvasRoundRect(ctx, W - 300, 48, 228, 8, 4);
        ctx.fill();
        ctx.fillStyle = '#666666';
        ctx.font = `400 15px ${fontFamily}`;
        ctx.fillText(t('legendLow'), W - 300, 82);
        ctx.textAlign = 'right';
        ctx.fillText(t('legendHigh'), W - 72, 82);
        ctx.textAlign = 'left';
        // footer
        ctx.fillStyle = '#8A8A8A';
        ctx.font = `400 15px ${fontFamily}`;
        ctx.fillText('Keylo · Meta Piano (CC0) · ' + (piece.id || ''), 72, 812);
        ctx.textAlign = 'right';
        ctx.fillText(t('tabRoll'), W - 72, 812);
        ctx.textAlign = 'left';
        const blob = await new Promise((resolve) => canvas.toBlob((value) => resolve(value), 'image/png'));
        if (!blob) return false;
        let tagged = new Uint8Array(await blob.arrayBuffer());
        try {
          tagged = addPngMetadata(tagged, [['Software', 'KeyloAI'], ['Author', 'mybough'], ['Comment', 'Generated by KeyloAI']]);
        } catch { /* metadata is best-effort; keep the raw PNG */ }
        const url = URL.createObjectURL(new Blob([tagged], { type: 'image/png' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = `${safeFileName(piece.title, 'piano')}-${piece.id || 'score'}-roll.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1500);
        return true;
      } catch {
        return false;
      }
    }

    // ---------------------------------------------------------------------
    // Chat message components
    // ---------------------------------------------------------------------
    function AssistantMessage({ piece, t, isZh, autoplay, onAutoplayDone, onNotice }) {
      const [tab, setTab] = useState('roll');
      const [staffError, setStaffError] = useState(false);
      const [staffLoaded, setStaffLoaded] = useState(false);
      const [playing, setPlaying] = useState(false);
      const [current, setCurrent] = useState(0);
      const [duration, setDuration] = useState(() => Number(piece.audioDurationSec) || 0);
      const audioRef = useRef(null);
      const scrubbingRef = useRef(false);
      const hasStaff = Boolean(piece.staffSvgUrl);
      const effectiveTab = hasStaff ? tab : 'roll';

      useEffect(() => {
        setStaffError(false);
        setStaffLoaded(false);
        if (!hasStaff) setTab('roll');
      }, [piece.id, hasStaff]);

      // Reset transport when a different piece mounts in this slot.
      useEffect(() => {
        setPlaying(false);
        setCurrent(0);
        setDuration(Number(piece.audioDurationSec) || 0);
        scrubbingRef.current = false;
      }, [piece.id, piece.audioDurationSec]);

      useEffect(() => {
        if (!autoplay) return;
        const el = audioRef.current;
        if (!el) return;
        try {
          const played = el.play();
          if (played && typeof played.catch === 'function') played.catch(() => {});
        } catch { /* autoplay blocked; custom play button remains */ }
        onAutoplayDone?.();
      }, [autoplay, piece.id, onAutoplayDone]);

      // Smooth-ish playhead/progress: sample currentTime while playing instead of
      // relying only on the sparse native timeupdate event. Scrubbing wins.
      useEffect(() => {
        if (!playing) return undefined;
        let raf = 0;
        let last = 0;
        const tick = (stamp) => {
          if (stamp - last > 70) {
            last = stamp;
            const el = audioRef.current;
            if (el && !scrubbingRef.current) setCurrent(Number(el.currentTime) || 0);
          }
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
      }, [playing]);

      const onPng = async () => {
        const ok = await downloadRollPng(piece, t, isZh);
        if (!ok) onNotice?.('errPngFailed');
      };

      const togglePlay = () => {
        const el = audioRef.current;
        if (!el) return;
        if (playing) {
          try { el.pause(); } catch { /* ignore */ }
          return;
        }
        try {
          const total = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
          if (el.ended || (total > 0 && el.currentTime >= total - 0.05)) {
            el.currentTime = 0;
            setCurrent(0);
          }
          const played = el.play();
          if (played && typeof played.catch === 'function') played.catch(() => {});
        } catch {
          onNotice?.('audioFailed');
        }
      };

      const onSeek = (event) => {
        const value = Number(event.target.value);
        if (!Number.isFinite(value)) return;
        setCurrent(value);
        const el = audioRef.current;
        if (el) {
          try { el.currentTime = value; } catch { /* metadata may not be ready */ }
        }
      };

      const syncDuration = () => {
        const el = audioRef.current;
        if (!el) return;
        const d = Number(el.duration);
        if (Number.isFinite(d) && d > 0) setDuration(d);
      };

      const progress = duration > 0 ? clamp((current / duration) * 100, 0, 100) : 0;
      const styleText = styleLabel(piece.style, t, isZh);
      const tokenText = usageText(piece.usage, t, isZh, {
        attempts: piece.attempts ?? 1, planAttempts: piece.planAttempts ?? 0,
      });

      // Staff playback cursor: map the current time to the engraved bar timeline
      // (A4 coordinates in pt) and position an overlay via percentages, so it
      // stays aligned at every rendered width and across page breaks.
      let staffPlayhead = null;
      const staffPages = Math.max(1, Number(piece.staff && piece.staff.pages) || 1);
      const timeline = piece.staff && Array.isArray(piece.staff.timeline) ? piece.staff.timeline : [];
      if (timeline.length > 0 && current > 0.05) {
        const tempo = Number(piece.tempo) > 0 ? Number(piece.tempo) : 60;
        const beat = current * (tempo / 60);
        let bar = timeline[timeline.length - 1];
        for (const entry of timeline) {
          if (beat >= entry.beatStart - 1e-6 && beat < entry.beatEnd - 1e-6) { bar = entry; break; }
        }
        const ratio = clamp((beat - bar.beatStart) / Math.max(1e-6, bar.beatEnd - bar.beatStart), 0, 1);
        const x = bar.x + ratio * bar.w;
        const totalH = staffPages * 841.89;
        const y = (Number(bar.page) || 0) * 841.89 + bar.y - 8;
        const height = bar.h + 16;
        staffPlayhead = {
          left: `${(x / 595.28) * 100}%`,
          top: `${(y / totalH) * 100}%`,
          height: `${(height / totalH) * 100}%`,
        };
      }

      return h('div', { className: 'piano-assistant' },
        h('div', { className: 'piano-assistant-avatar', 'aria-hidden': true }, h(PianoMark, { size: 22 })),
        h('div', { className: 'piano-assistant-body' },
          h('div', { className: 'piano-card piano-piece' },
            h('div', { className: 'piano-piece-head' },
              h('div', { className: 'piano-piece-copy' },
                h('h2', { className: 'piano-piece-title', tabIndex: -1 }, piece.title || '—'),
                piece.description ? h('p', { className: 'piano-piece-desc' }, piece.description) : null,
                h('div', { className: 'piano-meta-row' },
                  piece.style ? h('span', { className: 'piano-meta-chip piano-meta-style' }, styleText) : null,
                  h('span', { className: 'piano-meta-chip' }, t('metaMusicTarget', {
                    music: fmtDuration(piece.durationSec), target: fmtDuration(piece.durationTargetSec),
                  })),
                  h('span', { className: 'piano-meta-chip' }, t('metaFile', { n: fmtDuration(piece.audioDurationSec) })),
                  h('span', { className: 'piano-meta-chip' }, t('metaTempo', { n: piece.tempo })),
                  piece.key ? h('span', { className: 'piano-meta-chip' }, piece.key) : null,
                  piece.timeSignature ? h('span', { className: 'piano-meta-chip' }, piece.timeSignature) : null,
                  h('span', { className: 'piano-meta-chip' }, t('metaNotes', { n: piece.noteCount })),
                  piece.refined ? h('span', { className: 'piano-meta-chip piano-meta-chip-soft' }, t('metaRefined')) : null,
                ),
              ),
            ),
            // Custom transport: accurate seek/progress + a shared playhead clock
            // for the colored roll and the staff score.
            h('div', { className: 'piano-player' },
              h('audio', {
                key: piece.id, ref: audioRef, preload: 'metadata', src: withAssetVersion(piece.audioUrl),
                'aria-hidden': 'true', tabIndex: -1,
                onLoadedMetadata: syncDuration, onDurationChange: syncDuration,
                onTimeUpdate: (event) => { if (!scrubbingRef.current) setCurrent(Number(event.currentTarget.currentTime) || 0); },
                onPlay: () => setPlaying(true),
                onPause: () => setPlaying(false),
                onEnded: () => {
                  setPlaying(false);
                  const el = audioRef.current;
                  setCurrent(el && Number.isFinite(el.duration) ? el.duration : duration);
                },
                onError: () => { setPlaying(false); onNotice?.('audioFailed'); },
              }),
              h('button', {
                type: 'button', className: 'piano-play-btn', onClick: togglePlay,
                'aria-label': playing ? t('pause') : t('play'), title: playing ? t('pause') : t('play'),
              }, playing ? h(IconPause, { size: 16 }) : h(IconPlay, { size: 16 })),
              h('div', { className: 'piano-player-main' },
                h('div', { className: 'piano-player-times' },
                  h('span', { className: 'piano-time-current' }, formatClock(current)),
                  h('span', { className: 'piano-time-sep', 'aria-hidden': true }, '/'),
                  h('span', { className: 'piano-time-total' }, formatClock(duration)),
                ),
                h('input', {
                  type: 'range', className: 'piano-seek', min: '0', max: String(Math.max(0.1, duration || 0.1)), step: '0.01',
                  value: String(clamp(current, 0, Math.max(0.1, duration || 0.1))),
                  style: { '--piano-progress': `${progress}%` },
                  'aria-label': t('seekAria'),
                  'aria-valuetext': `${formatClock(current)} / ${formatClock(duration)}`,
                  disabled: !(duration > 0),
                  onChange: onSeek,
                  onPointerDown: () => { scrubbingRef.current = true; },
                  onPointerUp: () => { scrubbingRef.current = false; },
                  onPointerCancel: () => { scrubbingRef.current = false; },
                  onBlur: () => { scrubbingRef.current = false; },
                }),
              ),
            ),
            h('div', { className: 'piano-score-block' },
              h('div', { className: 'piano-score-tabs', role: 'tablist', 'aria-label': t('tabRoll') + ' / ' + t('tabStaff') },
                h('button', {
                  type: 'button', role: 'tab', id: `tab-roll-${piece.id}`,
                  'aria-selected': effectiveTab === 'roll' ? 'true' : 'false', 'aria-controls': `panel-roll-${piece.id}`,
                  className: `piano-tab${effectiveTab === 'roll' ? ' is-active' : ''}`,
                  onClick: () => setTab('roll'),
                }, t('tabRoll')),
                hasStaff ? h('button', {
                  type: 'button', role: 'tab', id: `tab-staff-${piece.id}`,
                  'aria-selected': effectiveTab === 'staff' ? 'true' : 'false', 'aria-controls': `panel-staff-${piece.id}`,
                  className: `piano-tab${effectiveTab === 'staff' ? ' is-active' : ''}`,
                  onClick: () => setTab('staff'),
                }, t('tabStaff')) : null,
                effectiveTab === 'roll'
                  ? h('div', { className: 'piano-score-legend', 'aria-hidden': true },
                      h('span', null, t('legendLow')),
                      h('span', { className: 'piano-colorbar' }),
                      h('span', null, t('legendHigh')),
                    )
                  : null,
              ),
              effectiveTab === 'roll'
                ? h('div', {
                    id: `panel-roll-${piece.id}`, role: 'tabpanel', 'aria-labelledby': `tab-roll-${piece.id}`,
                  }, h(PianoRoll, { score: piece.notation, t, currentTime: current }))
                : h('div', {
                    id: `panel-staff-${piece.id}`, role: 'tabpanel', 'aria-labelledby': `tab-staff-${piece.id}`,
                    className: 'piano-staff-panel',
                  },
                    h('div', { className: 'piano-staff-stage' },
                      h('img', {
                        className: `piano-staff-img${staffError ? ' is-error' : ''}`,
                        src: withAssetVersion(piece.staffSvgUrl),
                        alt: t('staffAria', { title: piece.title || '' }),
                        onLoad: () => { setStaffError(false); setStaffLoaded(true); },
                        onError: () => { setStaffError(true); setStaffLoaded(true); },
                      }),
                      staffPlayhead
                        ? h('div', { className: 'piano-staff-playhead', style: staffPlayhead, 'aria-hidden': true }, h('span', { className: 'piano-staff-playhead-head' }))
                        : null,
                    ),
                    staffError
                      ? h('div', { className: 'piano-staff-error' }, t('staffFailed'))
                      : !staffLoaded
                        ? h('div', { className: 'piano-staff-loading' }, t('staffLoading'))
                        : null,
                  ),
            ),
            h('div', { className: 'piano-piece-actions' },
              h('a', {
                className: 'piano-btn piano-btn-secondary piano-btn-small',
                href: withAssetVersion(piece.downloadUrl), download: '', 'aria-label': t('downloadWav'),
              }, h(IconDownload, { size: 16 }), t('downloadWav')),
              h('button', {
                type: 'button', className: 'piano-btn piano-btn-secondary piano-btn-small',
                onClick: () => { void onPng(); }, 'aria-label': t('downloadPng'),
              }, h(IconDownload, { size: 16 }), t('downloadPng')),
              hasStaff ? h('a', {
                className: 'piano-btn piano-btn-secondary piano-btn-small',
                href: withAssetVersion(piece.staffPdfUrl), download: '', 'aria-label': t('downloadPdf'),
              }, h(IconDownload, { size: 16 }), t('downloadPdf')) : null,
            ),
            h('div', { className: 'piano-piece-foot' },
              h('span', { className: 'piano-token-help' },
                h('button', {
                  type: 'button', className: 'piano-token-trigger',
                  'aria-label': t('tokenAria'), 'aria-describedby': `token-tip-${piece.id}`,
                }, h(IconInfo, { size: 15 })),
                h('span', { className: 'piano-token-tooltip', role: 'tooltip', id: `token-tip-${piece.id}` }, tokenText),
              ),
              h('span', { className: 'piano-piece-date' }, formatDate(piece.createdAt)),
            ),
          ),
        ));
    }

    function UserMessage({ message, t, isZh }) {
      return h('div', { className: 'piano-user-row' },
        h('div', { className: 'piano-user-bubble' },
          h('div', { className: 'piano-user-text' }, message.text),
          h('div', { className: 'piano-user-meta' },
            h('span', null, styleLabel({ id: message.styleId || 'auto' }, t, isZh)),
            h('span', { className: 'piano-dot-sep', 'aria-hidden': true }, '·'),
            h('span', null, t('durationSeconds', { n: message.durationSec ?? 45 })),
          ),
        ));
    }

    function stageDetails(stage, base, t) {
      switch (stage) {
        case 'downloading': return { title: t('stageDownloading'), hint: t('hintDownloading'), step: 0, indeterminate: false };
        case 'planning': return { title: t('stagePlanning'), hint: t('hintPlanning'), step: 0, indeterminate: true };
        case 'refining': return { title: t('stageRefining'), hint: t('hintRefining'), step: 1, indeterminate: true };
        case 'composing': return { title: t('stageComposing'), hint: t('hintComposing'), step: 1, indeterminate: true };
        case 'rendering': return { title: t('stageRendering'), hint: t('hintRendering'), step: 2, indeterminate: false };
        case 'engraving': return { title: t('stageEngraving'), hint: t('hintEngraving'), step: 3, indeterminate: true };
        default: return { title: t('stageQueued'), hint: '', step: 0, indeterminate: true };
      }
    }

    function PendingCard({ pending, t }) {
      const info = stageDetails(pending.stage || 'queued', pending.request && pending.request.basePieceId, t);
      const percent = clamp(Math.round((pending.progress || 0) * 100), 0, 100);
      const elapsed = Math.max(0, Math.floor((pending.elapsedMs || 0) / 1000));
      const steps = [t('stepTheme'), t('stepScore'), t('stepAudio'), t('stepStaff')];
      const skipped = Boolean(pending.request && pending.request.basePieceId);
      return h('div', { className: 'piano-pending-row' },
        h('div', { className: 'piano-assistant-avatar', 'aria-hidden': true }, h(PianoMark, { size: 22 })),
        h('div', { className: 'piano-card piano-progress' },
          h('div', { className: 'piano-progress-main' },
            h('div', { className: 'piano-eq', 'aria-hidden': true },
              ...Array.from({ length: 5 }, (_, index) => h('span', { key: index, style: { animationDelay: `${index * 120}ms` } })),
            ),
            h('div', { className: 'piano-progress-copy' },
              h('div', { className: 'piano-progress-title' }, h('span', { className: 'piano-spinner', 'aria-hidden': true }), info.title),
              info.hint ? h('div', { className: 'piano-progress-sub' }, info.hint) : null,
              h('div', { className: 'piano-progress-meta' },
                h('span', null, t('elapsed', { seconds: elapsed })),
                h('span', { className: 'piano-dot-sep', 'aria-hidden': true }, '·'),
                h('span', null, t('elapsedHint')),
              ),
            ),
          ),
          h('div', {
            className: 'piano-progress-track', role: 'progressbar',
            'aria-label': t('progressAria'), 'aria-valuemin': '0', 'aria-valuemax': '100',
            ...(info.indeterminate ? {} : { 'aria-valuenow': String(percent) }),
          },
            h('div', {
              className: `piano-progress-fill${info.indeterminate ? ' is-indeterminate' : ''}`,
              style: info.indeterminate ? undefined : { width: `${percent}%` },
            }),
          ),
          h('div', { className: 'piano-steps', 'aria-hidden': true },
            ...steps.map((label, index) => {
              const skippedStep = skipped && index === 0;
              const done = index < info.step || skippedStep;
              return h('div', {
                key: label, className: `piano-step${done ? ' is-done' : index === info.step ? ' is-active' : ''}`,
              }, h('span', { className: 'piano-step-dot' }), h('span', null, label));
            }),
            info.indeterminate ? null : h('span', { className: 'piano-progress-percent' }, t('progressPercent', { n: percent })),
          ),
        ));
    }

    function PendingErrorCard({ pending, t, isZh, onRetry, onDismiss }) {
      const error = pending.error || { code: 'INTERNAL' };
      const view = localizeError(error, t);
      const usage = error.usage || null;
      const retry = h('button', {
        type: 'button', className: 'piano-btn piano-btn-secondary piano-btn-small',
        onClick: onRetry,
      }, t('errorRetry'));
      const dismiss = h('button', {
        type: 'button', className: 'piano-btn piano-btn-ghost piano-btn-small',
        onClick: onDismiss,
      }, t('errorDismiss'));
      return h('div', { className: 'piano-pending-row' },
        h('div', { className: 'piano-assistant-avatar', 'aria-hidden': true }, h(PianoMark, { size: 22 })),
        h('div', { className: 'piano-stack piano-error-stack' },
          h(Notice, {
            tone: 'error', title: t('errorTitle'), role: 'alert',
            actions: h('div', { className: 'piano-notice-actions' }, retry, dismiss),
          },
            h('div', null, view.message),
            view.detail
              ? h('details', { className: 'piano-error-details' },
                  h('summary', null, t('detailLabel')),
                  h('div', { className: 'piano-error-detail' }, view.detail))
              : null,
            usage ? h('div', { className: 'piano-error-usage' }, t('tokensError', { total: formatInt(usageTotal(usage), isZh) })) : null,
          )));
    }

    function CancelledCard({ pending, t, onRetry, onDismiss }) {
      return h('div', { className: 'piano-pending-row' },
        h('div', { className: 'piano-assistant-avatar', 'aria-hidden': true }, h(PianoMark, { size: 22 })),
        h('div', { className: 'piano-stack piano-error-stack' },
          h(Notice, {
            tone: 'info', title: t('cancelledTitle'), role: 'status',
            actions: h('div', { className: 'piano-notice-actions' },
              h('button', { type: 'button', className: 'piano-btn piano-btn-secondary piano-btn-small', onClick: onRetry }, t('retry')),
              h('button', { type: 'button', className: 'piano-btn piano-btn-ghost piano-btn-small', onClick: onDismiss }, t('errorDismiss')),
            ),
          }, t('cancelledBody'))));
    }

    // ---------------------------------------------------------------------
    // History drawer & info dialog
    // ---------------------------------------------------------------------
    function HistoryDrawer({ open, t, isZh, items, loading, error, loadingPieceId, busy, onClose, onRefresh, onOpen, onPlay }) {
      const closeRef = useRef(null);
      const onCloseRef = useRef(onClose);
      onCloseRef.current = onClose;
      useEffect(() => {
        if (!open) return undefined;
        const timer = setTimeout(() => { try { closeRef.current?.focus(); } catch { /* ignore */ } }, 0);
        const onKey = (event) => { if (event.key === 'Escape') onCloseRef.current(); };
        const previous = document.activeElement;
        document.addEventListener('keydown', onKey, true);
        return () => {
          clearTimeout(timer);
          document.removeEventListener('keydown', onKey, true);
          try { if (previous && previous.focus) previous.focus(); } catch { /* ignore */ }
        };
      }, [open]);
      if (!open) return null;
      return h('div', { className: 'piano-overlay', onClick: onClose },
        h('aside', {
          className: 'piano-drawer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'piano-history-title',
          onClick: (event) => event.stopPropagation(),
        },
          h('div', { className: 'piano-drawer-head' },
            h('div', null,
              h('h2', { id: 'piano-history-title' }, t('historyTitle')),
              h('p', null, t('historyHint')),
            ),
            h('div', { className: 'piano-drawer-actions' },
              h('button', {
                type: 'button', className: 'piano-icon-btn', disabled: loading, onClick: onRefresh,
                'aria-label': t('historyRefreshAria'), title: t('historyRefreshAria'),
              }, h(IconRefresh, { size: 17 })),
              h('button', {
                type: 'button', className: 'piano-icon-btn', ref: closeRef, onClick: onClose,
                'aria-label': t('historyClose'), title: t('historyClose'),
              }, h(IconClose, { size: 19 })),
            ),
          ),
          h('div', { className: 'piano-drawer-body' },
            error
              ? h(Notice, {
                  tone: 'error', title: t('historyError'), role: 'alert',
                  actions: h('button', { type: 'button', className: 'piano-btn piano-btn-secondary piano-btn-small', onClick: onRefresh }, t('historyRetry')),
                }, localizeError(error, t).message)
              : null,
            loading && (!items || items.length === 0)
              ? h('div', { className: 'piano-drawer-loading', 'aria-busy': 'true' },
                  ...Array.from({ length: 4 }, (_, index) => h('div', { key: index, className: 'piano-skeleton-card', 'aria-hidden': true },
                    h('span', { className: 'piano-skeleton-line piano-skeleton-line-title' }),
                    h('span', { className: 'piano-skeleton-line' }),
                    h('span', { className: 'piano-skeleton-line piano-skeleton-line-short' }),
                  )))
              : items && items.length > 0
                ? h('div', { className: 'piano-drawer-list' },
                    ...items.map((item) => {
                      const loadingItem = loadingPieceId === item.id;
                      return h('article', { key: item.id, className: 'piano-history-card' },
                        h('button', {
                          type: 'button', className: 'piano-history-body',
                          disabled: busy || loadingPieceId !== null,
                          onClick: () => { void onOpen(item, false); },
                        },
                          h('span', { className: 'piano-history-top' },
                            h('span', { className: 'piano-history-title' }, item.title || '—'),
                            item.style ? h('span', { className: 'piano-history-style' }, styleLabel(item.style, t, isZh)) : null,
                          ),
                          h('span', { className: 'piano-history-prompt' }, item.prompt || item.description || ''),
                          h('span', { className: 'piano-history-meta' },
                            h('span', null, t('metaDuration', { n: fmtDuration(item.durationSec) })),
                            h('span', { className: 'piano-dot-sep', 'aria-hidden': true }, '·'),
                            h('span', null, t('metaTempo', { n: item.tempo })),
                            h('span', { className: 'piano-dot-sep', 'aria-hidden': true }, '·'),
                            h('span', null, t('metaNotes', { n: item.noteCount })),
                          ),
                          h('span', { className: 'piano-history-date' }, formatDate(item.createdAt)),
                          h('span', { className: 'piano-history-loadhint' }, loadingItem ? t('historyLoadingPiece') : t('historyLoadHint')),
                        ),
                        h('div', { className: 'piano-history-actions' },
                          h('button', {
                            type: 'button', className: 'piano-icon-btn',
                            disabled: busy || loadingPieceId !== null,
                            'aria-label': t('historyPlayAria', { title: item.title || '' }),
                            title: t('historyPlayAria', { title: item.title || '' }),
                            onClick: () => { void onPlay(item); },
                          }, loadingItem ? h('span', { className: 'piano-spinner piano-spinner-small', 'aria-hidden': true }) : h(IconPlay, { size: 15 })),
                          h('a', {
                            className: 'piano-icon-btn', href: withAssetVersion(item.downloadUrl), download: '',
                            'aria-label': t('historyDownloadAria', { title: item.title || '' }),
                            title: t('historyDownloadAria', { title: item.title || '' }),
                          }, h(IconDownload, { size: 16 })),
                        ),
                      );
                    }))
                : h('div', { className: 'piano-empty' },
                    h('div', { className: 'piano-empty-mark', 'aria-hidden': true }, h(PianoMark, { size: 40 })),
                    h('div', { className: 'piano-empty-title' }, t('historyEmptyTitle')),
                    h('p', null, t('historyEmptyBody')),
                  ),
          ),
        ));
    }

    function InfoDialog({ open, t, isZh, status, onClose }) {
      const closeRef = useRef(null);
      const onCloseRef = useRef(onClose);
      onCloseRef.current = onClose;
      useEffect(() => {
        if (!open) return undefined;
        const timer = setTimeout(() => { try { closeRef.current?.focus(); } catch { /* ignore */ } }, 0);
        const onKey = (event) => { if (event.key === 'Escape') onCloseRef.current(); };
        const previous = document.activeElement;
        document.addEventListener('keydown', onKey, true);
        return () => {
          clearTimeout(timer);
          document.removeEventListener('keydown', onKey, true);
          try { if (previous && previous.focus) previous.focus(); } catch { /* ignore */ }
        };
      }, [open]);
      if (!open) return null;
      const model = status && status.model;
      const sourceLabel = model ? (model.source === 'config' ? t('infoSourceConfig') : model.source === 'fallback' ? t('infoSourceFallback') : t('infoSourceDefault')) : '';
      const lines = [
        t('infoPrivacy'),
        t('infoRaw'),
        t('infoCredits'),
        t('infoSamples'),
        t('infoTech'),
        status && status.outputDir ? t('infoOutput', { dir: status.outputDir }) : '',
        model ? t('infoModel', { name: model.name || model.model, provider: model.provider, model: model.model, source: sourceLabel }) : '',
        t('infoVersion', { version: (status && status.version) || '1.0.0' }),
      ].filter(Boolean);
      return h('div', { className: 'piano-overlay', onClick: onClose },
        h('div', {
          className: 'piano-info-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'piano-info-title',
          onClick: (event) => event.stopPropagation(),
        },
          h('div', { className: 'piano-info-head' },
            h('h2', { id: 'piano-info-title' }, t('infoTitle')),
            h('button', {
              type: 'button', className: 'piano-icon-btn', ref: closeRef, onClick: onClose,
              'aria-label': t('infoClose'), title: t('infoClose'),
            }, h(IconClose, { size: 19 })),
          ),
          h('ul', { className: 'piano-info-list' },
            ...lines.map((line, index) => h('li', { key: index }, line))),
        ));
    }

    // ---------------------------------------------------------------------
    // Custom pickers (style + duration)
    // ---------------------------------------------------------------------
    function Picker({ picker, value, options, onChange, disabled, ariaLabel, buttonContent, menuClass, renderOption, selectedText }) {
      const [open, setOpen] = useState(false);
      const [menuLeft, setMenuLeft] = useState(null);
      const rootRef = useRef(null);
      const triggerRef = useRef(null);
      const menuRef = useRef(null);
      const optionRefs = useRef(new Map());
      useEffect(() => {
        if (!open) return undefined;
        const onPointer = (event) => {
          if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
        };
        const onKey = (event) => {
          if (event.key === 'Escape') {
            event.stopPropagation();
            setOpen(false);
            try { triggerRef.current?.focus(); } catch { /* ignore */ }
          }
        };
        document.addEventListener('pointerdown', onPointer, true);
        document.addEventListener('keydown', onKey, true);
        return () => {
          document.removeEventListener('pointerdown', onPointer, true);
          document.removeEventListener('keydown', onKey, true);
        };
      }, [open]);
      // Clamp the popover inside the viewport regardless of which edge the
      // trigger sits near (important on narrow windows / mobile).
      useEffect(() => {
        if (!open) { setMenuLeft(null); return undefined; }
        const place = () => {
          const trigger = triggerRef.current;
          const menu = menuRef.current;
          if (!trigger || !menu) return;
          const tr = trigger.getBoundingClientRect();
          const mw = menu.getBoundingClientRect().width;
          const vw = window.innerWidth || document.documentElement.clientWidth || 1024;
          let left = tr.left;
          if (left + mw > vw - 12) left = vw - 12 - mw;
          left = Math.max(12, left);
          setMenuLeft(left - tr.left);
        };
        const raf = requestAnimationFrame(place);
        window.addEventListener('resize', place);
        return () => {
          cancelAnimationFrame(raf);
          window.removeEventListener('resize', place);
        };
      }, [open]);
      useEffect(() => {
        if (!open) return;
        const target = optionRefs.current.get(String(value));
        if (target) {
          try { target.focus(); } catch { /* ignore */ }
        }
      }, [open, value]);
      const onTriggerKey = (event) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          setOpen(true);
        }
      };
      return h('div', { className: `piano-picker${open ? ' is-open' : ''}`, ref: rootRef },
        h('button', {
          type: 'button', ref: triggerRef, className: 'piano-picker-btn', disabled,
          'data-picker': picker, 'aria-haspopup': 'listbox', 'aria-expanded': open ? 'true' : 'false',
          'aria-label': ariaLabel, onClick: () => setOpen((current) => !current), onKeyDown: onTriggerKey,
        }, buttonContent, h('span', { className: 'piano-picker-chevron', 'aria-hidden': true }, h(IconChevron, { size: 13 }))),
        open
          ? h('div', {
              ref: menuRef, className: `piano-picker-menu${menuClass ? ` ${menuClass}` : ''}`,
              role: 'listbox', 'aria-label': ariaLabel, 'data-picker-menu': picker,
              style: menuLeft === null ? undefined : { left: `${menuLeft}px`, right: 'auto' },
            },
              ...options.map((option) => {
                const selected = String(option.value) === String(value);
                return h('button', {
                  key: String(option.value), type: 'button', role: 'option',
                  ref: (node) => { if (node) optionRefs.current.set(String(option.value), node); else optionRefs.current.delete(String(option.value)); },
                  className: `piano-picker-option${selected ? ' is-selected' : ''}`,
                  'aria-selected': selected ? 'true' : 'false',
                  'data-value': String(option.value),
                  onClick: () => { setOpen(false); onChange(option.value); try { triggerRef.current?.focus(); } catch { /* ignore */ } },
                }, renderOption ? renderOption(option, selected) : option.label,
                  selected ? h('span', { className: 'piano-picker-check', 'aria-hidden': true }, h(IconCheck, { size: 13 })) : null);
              }))
          : null,
        selectedText ? h('span', { className: 'piano-visually-hidden' }, selectedText) : null,
      );
    }

    // ---------------------------------------------------------------------
    // Page
    // ---------------------------------------------------------------------
    function PianoStudioPage({ t }) {
      const isZh = isZhDocument();
      const [status, setStatus] = useState(null);
      const [statusLoading, setStatusLoading] = useState(true);
      const [statusError, setStatusError] = useState(null);
      const [thread, setThread] = useState([]);
      const [basePieceId, setBasePieceId] = useState(null);
      const [prompt, setPrompt] = useState('');
      const [styleId, setStyleId] = useState('auto');
      const [duration, setDuration] = useState(45);
      const [pending, setPending] = useState(null);
      const [starting, setStarting] = useState(false);
      const [cancelling, setCancelling] = useState(false);
      const [notice, setNotice] = useState(null);
      const [history, setHistory] = useState(null);
      const [historyLoading, setHistoryLoading] = useState(false);
      const [historyError, setHistoryError] = useState(null);
      const [historyOpen, setHistoryOpen] = useState(false);
      const [infoOpen, setInfoOpen] = useState(false);
      const [loadingPieceId, setLoadingPieceId] = useState(null);
      const [ideaOffset, setIdeaOffset] = useState(0);
      const [announcement, setAnnouncement] = useState('');
      const [autoplayId, setAutoplayId] = useState(null);

      const textareaRef = useRef(null);
      const scrollRef = useRef(null);
      const loadingPieceRef = useRef(null);
      const statusRef = useRef(status);
      statusRef.current = status;

      const busy = starting || Boolean(pending && pending.phase === 'running');
      const styles = (status && Array.isArray(status.styles) && status.styles.length > 0)
        ? status.styles
        : [{ id: 'auto', nameZh: '自动', nameEn: 'Auto', descriptionZh: '', descriptionEn: '' }];
      const durationOptions = (status && status.durations && Array.isArray(status.durations.options) && status.durations.options.length > 0)
        ? status.durations.options
        : [30, 45, 60, 90, 120, 180, 240, 300];
      const maxChars = (status && status.limits && status.limits.maxPromptChars) || 3000;
      const samplesReady = Boolean(status && status.ready);
      const modelWarning = status ? modelWarningText(status.model, t) : null;
      const modelBlocked = Boolean(status && status.model && (status.model.warningCode === 'SIGN_IN_REQUIRED' || status.model.warningCode === 'MODEL_EMPTY'));
      const canSend = samplesReady && !modelBlocked && prompt.trim().length > 0 && !busy && !starting;
      const canStop = Boolean(pending && pending.phase === 'running' && pending.jobId) && !cancelling;
      const basePiece = useMemo(() => {
        if (!basePieceId) return null;
        for (let index = thread.length - 1; index >= 0; index -= 1) {
          const message = thread[index];
          if (message.role === 'assistant' && message.piece && message.piece.id === basePieceId) return message.piece;
        }
        return null;
      }, [thread, basePieceId]);
      const historyCount = history ? history.length : ((status && status.history && status.history.count) || 0);
      const lastAssistantIndex = (() => {
        for (let index = thread.length - 1; index >= 0; index -= 1) if (thread[index].role === 'assistant') return index;
        return -1;
      })();

      // ----- effects -------------------------------------------------------
      useEffect(() => {
        let alive = true;
        const savedThread = readStorage(THREAD_KEY, null);
        if (savedThread && typeof savedThread === 'object' && Array.isArray(savedThread.thread)) {
          const restored = savedThread.thread.filter((message) => message && (message.role === 'user' || (message.role === 'assistant' && message.piece && message.piece.id))).slice(-30);
          setThread(restored);
          const lastAssistant = [...restored].reverse().find((message) => message.role === 'assistant');
          const restoredBase = typeof savedThread.basePieceId === 'string' ? savedThread.basePieceId : null;
          setBasePieceId(restoredBase || (lastAssistant ? lastAssistant.piece.id : null));
          if (typeof savedThread.styleId === 'string') setStyleId(savedThread.styleId);
          if (Number.isFinite(Number(savedThread.durationSec))) setDuration(Number(savedThread.durationSec));
        }
        const savedPending = readStorage(PENDING_KEY, null);
        if (savedPending && savedPending.jobId && savedPending.request) {
          setPending({
            phase: 'running', jobId: savedPending.jobId, request: savedPending.request,
            userMessageId: savedPending.userMessageId, stage: savedPending.stage || 'planning',
            progress: 0, elapsedMs: 0,
          });
        }
        (async () => {
          try {
            const data = await apiFetch('status');
            if (alive) {
              setStatus(data);
              if (data && data.durations && Array.isArray(data.durations.options) && data.durations.options.length > 0) {
                setDuration((current) => (data.durations.options.includes(current) ? current : (data.durations.default ?? data.durations.options[0])));
              }
            }
          } catch (err) {
            if (alive) setStatusError(err);
          } finally {
            if (alive) setStatusLoading(false);
          }
        })();
        (async () => {
          try {
            const data = await apiFetch('history');
            if (alive) setHistory(data && Array.isArray(data.items) ? data.items : []);
          } catch { /* the drawer retries */ }
        })();
        return () => { alive = false; };
      }, []);

      useEffect(() => {
        if (!styles.some((style) => style.id === styleId)) setStyleId('auto');
      }, [styles, styleId]);

      // First-run sample download: keep status fresh so the progress bar and the
      // "samples ready" state update without a manual refresh.
      useEffect(() => {
        if (!status || status.ready) return undefined;
        const download = status.samples && status.samples.download;
        if (!download) return undefined;
        if (!download.active && !(download.configured && !download.error)) return undefined;
        const timer = setInterval(async () => {
          try {
            const data = await apiFetch('status');
            setStatus(data);
            setStatusError(null);
          } catch { /* keep polling; a manual retry is always available */ }
        }, 1500);
        return () => clearInterval(timer);
      }, [status]);

      useEffect(() => {
        if (!durationOptions.includes(duration)) setDuration(durationOptions[0] ?? 45);
      }, [durationOptions, duration]);

      useEffect(() => {
        // Keep the persisted tail small: full 5-minute notation can be large, and
        // overflowing sessionStorage would silently lose the whole thread.
        writeStorage(THREAD_KEY, { thread: thread.slice(-12), basePieceId, styleId, durationSec: duration });
      }, [thread, basePieceId, styleId, duration]);

      const scrollToBottom = useCallback((immediate = false) => {
        requestAnimationFrame(() => {
          const el = scrollRef.current;
          if (!el) return;
          try { el.scrollTo({ top: el.scrollHeight, behavior: immediate || prefersReducedMotion() ? 'auto' : 'smooth' }); } catch { el.scrollTop = el.scrollHeight; }
        });
      }, []);

      useEffect(() => {
        scrollToBottom(false);
      }, [thread.length, pending && pending.phase, pending && pending.jobId, scrollToBottom]);

      useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.min(160, Math.max(46, el.scrollHeight))}px`;
      }, [prompt]);

      // Poll the active job until it settles.
      useEffect(() => {
        if (!pending || pending.phase !== 'running' || !pending.jobId) return undefined;
        const jobId = pending.jobId;
        let stopped = false;
        let timer = null;
        let failures = 0;
        const poll = async () => {
          try {
            const data = await apiFetch(`job?id=${encodeURIComponent(jobId)}`);
            if (stopped) return;
            failures = 0;
            setPending((current) => {
              if (!current || current.jobId !== jobId || current.phase !== 'running') return current;
              return { ...current, stage: data.stage || data.status || current.stage, progress: Number.isFinite(data.progress) ? data.progress : 0, elapsedMs: Number.isFinite(data.elapsedMs) ? data.elapsedMs : 0 };
            });
            if (data.status === 'done' && data.result) {
              const piece = data.result;
              removeStorage(PENDING_KEY);
              setPending(null);
              setStarting(false);
              setCancelling(false);
              setNotice(null);
              setAutoplayId(null);
              setAnnouncement(t('doneAnnounce', { title: piece.title || '' }));
              setThread((previous) => (previous[previous.length - 1] && previous[previous.length - 1].role === 'assistant' && previous[previous.length - 1].piece && previous[previous.length - 1].piece.id === piece.id
                ? previous
                : [...previous, { id: `a-${piece.id}`, role: 'assistant', piece }]));
              setBasePieceId(piece.id);
              if (piece.style && piece.style.id) setStyleId(piece.style.id);
              if (Number.isFinite(Number(piece.durationTargetSec))) setDuration(Number(piece.durationTargetSec));
              setHistory((previous) => {
                if (!Array.isArray(previous)) return previous;
                const summary = {
                  id: piece.id, title: piece.title, description: piece.description, prompt: piece.prompt,
                  createdAt: piece.createdAt, durationTargetSec: piece.durationTargetSec, durationSec: piece.durationSec,
                  audioDurationSec: piece.audioDurationSec, tempo: piece.tempo, timeSignature: piece.timeSignature,
                  key: piece.key, noteCount: piece.noteCount, style: piece.style || null, usage: piece.usage || null,
                  refined: piece.refined === true, parentId: piece.parentId ?? null, hasStaff: Boolean(piece.staffPdfUrl),
                  audioUrl: piece.audioUrl, downloadUrl: piece.downloadUrl,
                  ...(piece.staffSvgUrl ? { staffSvgUrl: piece.staffSvgUrl, staffPdfUrl: piece.staffPdfUrl } : {}),
                };
                return [summary, ...previous.filter((item) => item.id !== piece.id)].slice(0, (statusRef.current && statusRef.current.history && statusRef.current.history.limit) || 24);
              });
              void refreshHistorySilently();
              return;
            }
            if (data.status === 'error') {
              removeStorage(PENDING_KEY);
              setStarting(false);
              setCancelling(false);
              setAnnouncement('');
              setPending((current) => (current && current.jobId === jobId ? { ...current, phase: 'error', error: data.error || { code: 'INTERNAL', message: t('errGeneric') } } : current));
              return;
            }
            if (data.status === 'cancelled') {
              removeStorage(PENDING_KEY);
              setStarting(false);
              setCancelling(false);
              setAnnouncement('');
              setPending((current) => (current && current.jobId === jobId ? { ...current, phase: 'cancelled' } : current));
              return;
            }
          } catch (err) {
            if (stopped) return;
            if (err && err.status === 404) {
              removeStorage(PENDING_KEY);
              setStarting(false);
              setCancelling(false);
              setAnnouncement('');
              setPending((current) => (current && current.jobId === jobId ? { ...current, phase: 'error', error: { code: 'JOB_NOT_FOUND' } } : current));
              return;
            }
            failures += 1;
            if (failures >= 8) {
              setStarting(false);
              setCancelling(false);
              setAnnouncement('');
              setPending((current) => (current && current.jobId === jobId ? { ...current, phase: 'error', error: { code: 'POLL_FAILED', detail: err && err.message ? err.message : undefined } } : current));
              return;
            }
          }
          if (!stopped) timer = setTimeout(poll, Math.min(2500, 700 + failures * 350));
        };
        void poll();
        return () => { stopped = true; if (timer !== null) clearTimeout(timer); };
      }, [pending && pending.jobId, pending && pending.phase, t]);

      // ----- data helpers --------------------------------------------------
      const refreshHistorySilently = useCallback(async () => {
        try {
          const data = await apiFetch('history');
          setHistory(data && Array.isArray(data.items) ? data.items : []);
          setHistoryError(null);
        } catch { /* keep existing history */ }
      }, []);

      const loadHistory = useCallback(async () => {
        setHistoryLoading(true);
        setHistoryError(null);
        try {
          const data = await apiFetch('history');
          setHistory(data && Array.isArray(data.items) ? data.items : []);
        } catch (err) {
          setHistoryError(err);
        } finally {
          setHistoryLoading(false);
        }
      }, []);

      const retryStatus = useCallback(async () => {
        setStatusLoading(true);
        setStatusError(null);
        try {
          const data = await apiFetch('status');
          setStatus(data);
        } catch (err) {
          setStatusError(err);
        } finally {
          setStatusLoading(false);
        }
      }, []);

      const startJob = useCallback(async (request, userMessageId) => {
        setStarting(true);
        setCancelling(false);
        setNotice(null);
        setAnnouncement('');
        setPending({ phase: 'running', jobId: null, request, userMessageId, stage: request.basePieceId ? 'refining' : 'planning', progress: 0, elapsedMs: 0 });
        try {
          const data = await apiFetch('generate', { method: 'POST', body: request });
          if (!data || typeof data.jobId !== 'string') throw Object.assign(new Error('missing job id'), { code: 'INTERNAL' });
          setPending((current) => (current && current.request === request
            ? { ...current, jobId: data.jobId, stage: data.status || current.stage }
            : current));
          writeStorage(PENDING_KEY, { jobId: data.jobId, request, userMessageId, stage: data.status || (request.basePieceId ? 'refining' : 'planning') });
          setStarting(false);
        } catch (err) {
          setStarting(false);
          setPending({ phase: 'error', request, userMessageId, error: err });
        }
      }, []);

      const sendMessage = useCallback(async (override) => {
        if (busy || starting || !statusRef.current || !statusRef.current.ready) return;
        const text = String((override && override.text) !== undefined ? override.text : prompt).trim();
        if (text.length === 0) return;
        let targetStyle = (override && override.styleId) || styleId;
        let targetDuration = Number((override && override.durationSec) ?? duration);
        if (!Number.isFinite(targetDuration)) targetDuration = duration;
        const request = {
          prompt: text,
          style: targetStyle,
          durationSec: targetDuration,
          ...(basePieceId ? { basePieceId } : {}),
        };
        const userMessage = {
          id: uid(), role: 'user', text, styleId: targetStyle, durationSec: targetDuration,
          createdAt: new Date().toISOString(),
        };
        setThread((previous) => [...previous, userMessage]);
        setPrompt('');
        setNotice(null);
        await startJob(request, userMessage.id);
      }, [busy, starting, prompt, styleId, duration, basePieceId, startJob]);

      const retryPending = useCallback(() => {
        if (!pending || !pending.request || busy) return;
        void startJob(pending.request, pending.userMessageId);
      }, [pending, busy, startJob]);

      const dismissPending = useCallback(() => {
        if (busy) return;
        setPending(null);
        removeStorage(PENDING_KEY);
      }, [busy]);

      const cancelGeneration = useCallback(async () => {
        if (!pending || pending.phase !== 'running' || !pending.jobId || cancelling) return;
        setCancelling(true);
        try {
          await apiFetch('cancel', { method: 'POST', body: { jobId: pending.jobId } });
        } catch (err) {
          setCancelling(false);
          if (err && err.status === 404) {
            setPending((current) => (current ? { ...current, phase: 'error', error: { code: 'JOB_NOT_FOUND' } } : current));
            removeStorage(PENDING_KEY);
          } else {
            setNotice('errCancelFailed');
          }
        }
      }, [pending, cancelling]);

      const newPiece = useCallback(() => {
        if (busy) return;
        setThread([]);
        setBasePieceId(null);
        setPending(null);
        setNotice(null);
        setAutoplayId(null);
        setAnnouncement('');
        removeStorage(THREAD_KEY);
        removeStorage(PENDING_KEY);
        setHistoryOpen(false);
        setInfoOpen(false);
        requestAnimationFrame(() => { try { textareaRef.current?.focus(); } catch { /* ignore */ } });
      }, [busy]);

      const openDrawer = useCallback(() => {
        setInfoOpen(false);
        setHistoryOpen(true);
        void loadHistory();
      }, [loadHistory]);

      const openHistoryPiece = useCallback(async (item, autoplay) => {
        if (!item || !item.id || loadingPieceRef.current !== null) return;
        if (busy) { setNotice('errBusy'); return; }
        const existingIndex = thread.findIndex((message) => message.role === 'assistant' && message.piece && message.piece.id === item.id);
        if (existingIndex >= 0) {
          setBasePieceId(item.id);
          if (item.style && item.style.id) setStyleId(item.style.id);
          if (Number.isFinite(Number(item.durationTargetSec))) setDuration(Number(item.durationTargetSec));
          setHistoryOpen(false);
          if (autoplay) setAutoplayId(item.id);
          scrollToBottom(false);
          return;
        }
        loadingPieceRef.current = item.id;
        setLoadingPieceId(item.id);
        setHistoryError(null);
        try {
          const data = await apiFetch(`piece?id=${encodeURIComponent(item.id)}`);
          if (data && data.piece) {
            const piece = data.piece;
            setPending(null);
            setAnnouncement('');
            setThread((previous) => [...previous, { id: `a-${piece.id}`, role: 'assistant', piece }]);
            setBasePieceId(piece.id);
            if (piece.style && piece.style.id) setStyleId(piece.style.id);
            if (Number.isFinite(Number(piece.durationTargetSec))) setDuration(Number(piece.durationTargetSec));
            setHistoryOpen(false);
            if (autoplay) setAutoplayId(piece.id);
            else setAutoplayId(null);
            scrollToBottom(false);
          }
        } catch (err) {
          setHistoryError(err);
        } finally {
          loadingPieceRef.current = null;
          setLoadingPieceId(null);
        }
      }, [busy, thread, scrollToBottom]);

      // ----- derived display values ---------------------------------------
      const ideas = Array.from({ length: 8 }, (_, index) => t(`idea${index + 1}`));
      const visibleIdeas = [0, 1, 2, 3].map((offset) => ({ index: (ideaOffset + offset) % 8, text: ideas[(ideaOffset + offset) % 8] }));
      const activeStyle = styles.find((style) => style.id === styleId) || styles[0];
      const stageInfo = pending && pending.phase === 'running' ? stageDetails(pending.stage || 'queued', pending.request && pending.request.basePieceId, t) : null;
      const liveMessage = busy && stageInfo ? stageInfo.title : announcement;
      const currentErrorView = pending && pending.phase === 'error' ? localizeError(pending.error || {}, t) : null;

      const onPromptKeyDown = (event) => {
        if (event.key !== 'Enter') return;
        if (event.isComposing || (event.nativeEvent && event.nativeEvent.isComposing)) return;
        if (event.shiftKey && !event.metaKey && !event.ctrlKey) return;
        event.preventDefault();
        if (!busy && canSend) void sendMessage();
      };

      return h('div', { className: 'piano-page' },
        h('style', null, CSS),
        // Header
        h('header', { className: 'piano-topbar' },
          h('div', { className: 'piano-brand-row' },
            h('div', { className: 'piano-brand', 'aria-hidden': true }, h(PianoMark, { size: 24 })),
            h('div', { className: 'piano-brand-copy' },
              h('h1', null, t('title')),
              h('p', null, t('subtitle', { version: (status && status.version) || '1.0.0' })),
            ),
          ),
          h('div', { className: 'piano-top-actions' },
            thread.length > 0 || basePieceId
              ? h('button', {
                  type: 'button', className: 'piano-top-btn', disabled: busy,
                  onClick: newPiece, title: t('newPiece'), 'aria-label': t('newPiece'),
                }, h(IconPlus, { size: 16 }), h('span', { className: 'piano-top-btn-label' }, t('newPiece')))
              : null,
            h('button', {
              type: 'button', className: 'piano-top-btn', onClick: openDrawer,
              'aria-haspopup': 'dialog', 'aria-expanded': historyOpen ? 'true' : 'false',
              title: t('recent'), 'aria-label': t('recent'),
            }, h(IconList, { size: 16 }), h('span', { className: 'piano-top-btn-label' }, t('recent')),
              historyCount > 0 ? h('span', { className: 'piano-count-badge' }, historyCount > 99 ? '99+' : String(historyCount)) : null),
            h('button', {
              type: 'button', className: 'piano-icon-btn piano-info-btn', onClick: () => { setHistoryOpen(false); setInfoOpen(true); },
              'aria-haspopup': 'dialog', 'aria-expanded': infoOpen ? 'true' : 'false',
              'aria-label': t('info'), title: t('info'),
            }, h(IconInfo, { size: 18 })),
          ),
        ),
        h('div', { className: 'piano-visually-hidden', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' }, liveMessage),

        // Chat scroll area
        h('div', { className: 'piano-chat-scroll', ref: scrollRef },
          h('div', { className: 'piano-chat-content' },
            statusError
              ? h('div', { className: 'piano-stack' },
                  h(Notice, {
                    tone: 'error', title: t('statusErrorTitle'), role: 'alert',
                    actions: h('button', { type: 'button', className: 'piano-btn piano-btn-secondary piano-btn-small', onClick: () => { void retryStatus(); } }, t('statusRetry')),
                  }, localizeError(statusError, t).message))
              : null,
            status && !status.ready
              ? (() => {
                  const download = (status.samples && status.samples.download) || null;
                  const active = Boolean(download && download.active);
                  const received = Number(download && download.receivedBytes) || 0;
                  const total = Number(download && download.totalBytes) || 0;
                  const percent = download && Number.isFinite(download.percent)
                    ? Math.round(download.percent * 100)
                    : (total > 0 ? Math.min(100, Math.round((received / total) * 100)) : null);
                  const toMb = (bytes) => (Math.max(0, Number(bytes) || 0) / (1024 * 1024)).toFixed(1);
                  const progressText = percent === null
                    ? t('samplesDownloadProgressUnknown', { done: toMb(received) })
                    : t('samplesDownloadProgress', { done: toMb(received), total: toMb(total), percent });
                  return h('div', { className: 'piano-stack' },
                    h(Notice, {
                      tone: active ? 'info' : 'warn',
                      title: active ? t('samplesDownloadingTitle') : t('samplesWarningTitle'),
                      role: 'status',
                      actions: active ? null : h('button', { type: 'button', className: 'piano-btn piano-btn-secondary piano-btn-small', onClick: () => { void retryStatus(); } }, t('statusRetry')),
                    },
                      active
                        ? h('div', null,
                            h('div', null, t('samplesDownloadingBody')),
                            h('div', { className: 'piano-muted' }, progressText),
                            h('div', { className: 'piano-download-track', role: 'progressbar', 'aria-label': t('samplesDownloadingTitle'), 'aria-valuemin': '0', 'aria-valuemax': '100', ...(percent === null ? {} : { 'aria-valuenow': String(percent) }) },
                              h('div', { className: `piano-download-fill${percent === null ? ' is-indeterminate' : ''}`, style: percent === null ? undefined : { width: `${percent}%` } }),
                            ),
                          )
                        : h('div', null,
                            download && download.error
                              ? h('div', null, t('samplesDownloadError', { error: download.error }), h('div', { className: 'piano-muted' }, t('samplesDownloadHint')))
                              : h('div', null, t('samplesWarningBody')),
                            status.samples && Number.isFinite(status.samples.found)
                              ? h('div', { className: 'piano-muted' }, t('samplesCount', { found: status.samples.found, expected: status.samples.expected ?? 352, missing: status.samples.missingCount ?? 0 }))
                              : null,
                            h('div', { className: 'piano-path' }, t('samplesPathLabel'), h('code', null, status.samples && status.samples.dir ? status.samples.dir : '—')),
                          ),
                    ));
                })()
              : null,
            modelWarning
              ? h('div', { className: 'piano-stack' },
                  h(Notice, {
                    tone: 'warn', title: t('modelWarningTitle'), role: 'status',
                    actions: h('button', { type: 'button', className: 'piano-btn piano-btn-secondary piano-btn-small', onClick: () => { void retryStatus(); } }, t('statusRetry')),
                  },
                    h('div', null, modelWarning),
                    h('div', { className: 'piano-muted' }, status && status.model ? `${status.model.provider} / ${status.model.model}` : '')))
              : null,
            // Welcome / empty state
            thread.length === 0 && !pending
              ? h('div', { className: 'piano-welcome' },
                  h('div', { className: 'piano-welcome-mark', 'aria-hidden': true }, h(PianoMark, { size: 44 })),
                  h('h2', null, t('welcomeTitle')),
                  h('div', { className: 'piano-welcome-section' },
                    h('div', { className: 'piano-welcome-label' }, t('welcomeStyleLabel')),
                    h('div', { className: 'piano-style-grid', role: 'group', 'aria-label': t('welcomeStyleLabel') },
                      ...styles.map((style) => h('button', {
                        key: style.id, type: 'button', disabled: busy,
                        className: `piano-style-card${styleId === style.id ? ' is-selected' : ''}`,
                        'aria-pressed': styleId === style.id ? 'true' : 'false',
                        onClick: () => { setStyleId(style.id); requestAnimationFrame(() => { try { textareaRef.current?.focus(); } catch { /* ignore */ } }); },
                      },
                        h('span', { className: 'piano-style-top' },
                          h('span', { className: 'piano-style-glyph', 'aria-hidden': true }, h(StyleGlyph, { id: style.id, size: 16 })),
                          h('span', { className: 'piano-style-name' }, styleLabel(style, t, isZh)),
                          styleId === style.id ? h('span', { className: 'piano-style-check', 'aria-hidden': true }, h(IconCheck, { size: 12 })) : null,
                        ),
                        h('span', { className: 'piano-style-desc' }, styleDescription(style, isZh)),
                      )),
                    ),
                  ),
                  h('div', { className: 'piano-welcome-section' },
                    h('div', { className: 'piano-welcome-label' }, t('welcomeIdeasLabel')),
                    h('div', { className: 'piano-ideas' },
                      ...visibleIdeas.map((idea) => h('button', {
                        key: idea.index, type: 'button', className: 'piano-idea-chip', disabled: busy,
                        onClick: () => {
                          setPrompt(idea.text);
                          requestAnimationFrame(() => { try { textareaRef.current?.focus(); } catch { /* ignore */ } });
                        },
                      }, idea.text)),
                      h('button', {
                        type: 'button', className: 'piano-idea-shuffle', disabled: busy,
                        onClick: () => setIdeaOffset((offset) => (offset + 4) % 8),
                      }, h(IconShuffle, { size: 14 }), t('shuffleIdeas')),
                    ),
                  ),
                  h('div', { className: 'piano-welcome-hint' }, h(IconInfo, { size: 14 }), t('welcomeHistoryHint')),
                )
              : null,

            // Messages
            ...thread.map((message, index) => {
              if (message.role === 'user') return h(UserMessage, { key: message.id, message, t, isZh });
              return h(AssistantMessage, {
                key: message.id, piece: message.piece, t, isZh,
                autoplay: Boolean(autoplayId && message.piece && autoplayId === message.piece.id),
                onAutoplayDone: () => setAutoplayId(null),
                onNotice: (key) => setNotice(key),
              });
            }),

            // Pending generation / error / cancelled
            pending && pending.phase === 'running' ? h(PendingCard, { key: 'pending', pending, t }) : null,
            pending && pending.phase === 'error' ? h(PendingErrorCard, {
              key: 'pending-error', pending, t, isZh,
              onRetry: retryPending, onDismiss: dismissPending,
            }) : null,
            pending && pending.phase === 'cancelled' ? h(CancelledCard, {
              key: 'pending-cancelled', pending, t,
              onRetry: retryPending, onDismiss: dismissPending,
            }) : null,
            h('div', { className: 'piano-scroll-anchor' }),
          ),
        ),

        // Composer dock (bottom)
        h('div', { className: 'piano-composer-dock' },
          h('div', { className: 'piano-composer-inner' },
            notice
              ? h('div', { className: 'piano-composer-notice' },
                  h(Notice, {
                    tone: 'warn', role: 'status',
                    actions: h('button', { type: 'button', className: 'piano-btn piano-btn-ghost piano-btn-small', onClick: () => setNotice(null) }, t('noticeDismiss')),
                  }, t(notice)))
              : null,
            basePiece
              ? h('div', { className: 'piano-refine-bar' },
                  h('span', { className: 'piano-refine-context' }, h(IconMusic, { size: 15 }),
                    h('span', null, t('refineNotice', { title: basePiece.title || '—' }))),
                )
              : null,
            h('div', { className: `piano-composer${busy ? ' is-busy' : ''}` },
              h('label', { className: 'piano-visually-hidden', htmlFor: 'piano-prompt' }, basePiece ? t('placeholderRefine', { title: basePiece.title || '' }) : t('placeholderNew')),
              h('textarea', {
                id: 'piano-prompt', ref: textareaRef, className: 'piano-textarea',
                value: prompt, maxLength: maxChars, rows: 1, spellCheck: false,
                placeholder: basePiece ? t('placeholderRefine', { title: basePiece.title || '' }) : t('placeholderNew'),
                onChange: (event) => setPrompt(event.target.value),
                onKeyDown: onPromptKeyDown,
              }),
              h('div', { className: 'piano-composer-row' },
                h('div', { className: 'piano-composer-selects' },
                  h('div', { className: 'piano-field' },
                    h('span', { className: 'piano-field-label' }, t('styleLabel')),
                    h(Picker, {
                      picker: 'style', value: styleId, options: styles.map((style) => ({ value: style.id, style })), disabled: busy,
                      ariaLabel: t('stylePickerAria'),
                      onChange: (next) => setStyleId(next),
                      buttonContent: h('span', { className: 'piano-picker-value' },
                        h('span', { className: 'piano-picker-glyph', 'aria-hidden': true }, h(StyleGlyph, { id: styleId, size: 14 })),
                        h('span', null, styleLabel(activeStyle, t, isZh)),
                      ),
                      menuClass: 'piano-picker-menu-style',
                      renderOption: (option, selected) => h('span', { className: 'piano-picker-option-main' },
                        h('span', { className: 'piano-picker-option-icon', 'aria-hidden': true }, h(StyleGlyph, { id: option.style.id, size: 16 })),
                        h('span', { className: 'piano-picker-option-copy' },
                          h('span', { className: 'piano-picker-option-title' }, styleLabel(option.style, t, isZh)),
                          h('span', { className: 'piano-picker-option-desc' }, styleDescription(option.style, isZh)),
                        ),
                      ),
                    }),
                  ),
                  h('div', { className: 'piano-field' },
                    h('span', { className: 'piano-field-label' }, t('durationLabel'),
                      h('span', { className: 'piano-help-wrap' },
                        h('button', {
                          type: 'button', className: 'piano-help', 'aria-label': t('durationHelpAria'),
                          'aria-describedby': 'piano-duration-help',
                        }, '?'),
                        h('span', { className: 'piano-tooltip', role: 'tooltip', id: 'piano-duration-help' }, t('durationHelp')),
                      ),
                    ),
                    h(Picker, {
                      picker: 'duration', value: duration, options: durationOptions.map((option) => ({ value: option })), disabled: busy,
                      ariaLabel: t('durationPickerAria'),
                      onChange: (next) => setDuration(Number(next)),
                      buttonContent: h('span', { className: 'piano-picker-value' },
                        h('span', { className: 'piano-picker-glyph', 'aria-hidden': true }, h(IconClock, { size: 14 })),
                        h('span', null, t('durationSeconds', { n: duration })),
                      ),
                      menuClass: 'piano-picker-menu-duration',
                      renderOption: (option, selected) => h('span', { className: 'piano-duration-option' },
                        h('span', { className: 'piano-duration-option-value' }, String(option.value)),
                        h('span', { className: 'piano-duration-option-unit' }, isZh ? '秒' : 's'),
                      ),
                    }),
                  ),
                ),
                h('button', {
                  type: 'button',
                  className: `piano-send${busy ? ' is-stop' : ''}`,
                  disabled: busy ? !canStop : !canSend,
                  onClick: () => { if (busy) { void cancelGeneration(); } else { void sendMessage(); } },
                  'aria-label': busy ? (cancelling ? t('stopping') : t('stop')) : t('send'),
                  title: busy ? (cancelling ? t('stopping') : t('stop')) : t('send'),
                }, busy
                  ? (cancelling ? h('span', { className: 'piano-spinner piano-spinner-light', 'aria-hidden': true }) : h(IconStop, { size: 17 }))
                  : h(IconSend, { size: 19 })),
              ),
            ),
            h('div', { className: 'piano-composer-foot' },
              h('span', { className: 'piano-hint' }, busy ? t('composerBusyHint') : t('composerHint')),
              busy && pending && pending.jobId ? h('span', { className: 'piano-hint piano-hint-right' }, t('elapsed', { seconds: Math.max(0, Math.floor((pending.elapsedMs || 0) / 1000)) })) : null,
            ),
          ),
        ),

        // Overlays
        h(HistoryDrawer, {
          open: historyOpen, t, isZh, items: history, loading: historyLoading, error: historyError,
          loadingPieceId, busy, onClose: () => setHistoryOpen(false),
          onRefresh: () => { void loadHistory(); },
          onOpen: (item, autoplay) => openHistoryPiece(item, autoplay),
          onPlay: (item) => openHistoryPiece(item, true),
        }),
        h(InfoDialog, { open: infoOpen, t, isZh, status, onClose: () => setInfoOpen(false) }),
      );
    }

    // ---------------------------------------------------------------------
    // CSS (theme tokens; literal colours only for the score artwork/palette)
    // ---------------------------------------------------------------------
    const CSS = `
.piano-page { position: relative; display: flex; flex-direction: column; width: 100%; height: 100%; min-width: 0; min-height: 0; overflow: hidden; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); font-family: var(--dsw-font-family, inherit); font-size: 14px; line-height: 1.6; }
.piano-topbar { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 12px 20px; padding: 14px clamp(18px, 4vw, 36px) 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); background: color-mix(in srgb, var(--dsw-alias-bg-base) 88%, transparent); }
[data-platform='darwin'] .piano-topbar { padding-top: calc(14px + var(--dsh-frame-top-clearance, 0px)); }
.piano-brand-row { display: flex; align-items: center; gap: 10px; min-width: 0; }
.piano-brand { display: flex; align-items: center; justify-content: center; flex: none; width: 38px; height: 38px; border-radius: 12px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-card-fill); color: var(--dsw-alias-label-primary); }
.piano-brand-copy { min-width: 0; }
.piano-brand-copy h1 { margin: 0; font-size: 17px; line-height: 24px; font-weight: 600; letter-spacing: -0.01em; }
.piano-brand-copy p { margin: 1px 0 0; font-size: 11.5px; line-height: 17px; color: var(--dsw-alias-label-tertiary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.piano-top-actions { display: flex; align-items: center; gap: 6px; flex: none; }
.piano-top-btn { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 10px; border: 1px solid transparent; border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12.5px; cursor: pointer; white-space: nowrap; transition: background .15s ease, color .15s ease; }
.piano-top-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.piano-top-btn:disabled { opacity: .45; cursor: not-allowed; }
.piano-top-btn:focus-visible, .piano-icon-btn:focus-visible, .piano-send:focus-visible, .piano-btn:focus-visible, .piano-tab:focus-visible, .piano-style-card:focus-visible, .piano-idea-chip:focus-visible, .piano-idea-shuffle:focus-visible, .piano-help:focus-visible, .piano-history-body:focus-visible, .piano-token-trigger:focus-visible, .piano-play-btn:focus-visible, .piano-picker-btn:focus-visible, .piano-error-details summary:focus-visible {
  outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px;
}
.piano-count-badge { display: inline-flex; align-items: center; justify-content: center; min-width: 18px; height: 18px; padding: 0 5px; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); font-size: 10.5px; line-height: 16px; font-variant-numeric: tabular-nums; }
.piano-info-btn { width: 32px; height: 32px; }
.piano-chat-scroll { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; scrollbar-gutter: stable; }
.piano-chat-content { width: 100%; max-width: 900px; margin: 0 auto; padding: 20px clamp(18px, 4vw, 32px) 28px; display: flex; flex-direction: column; gap: 16px; }
.piano-stack { display: flex; flex-direction: column; gap: 10px; }
.piano-visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.piano-dot-sep { color: var(--dsw-alias-label-tertiary); opacity: .7; }
.piano-muted { color: var(--dsw-alias-label-tertiary); }
.piano-path { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 3px; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.piano-path code { font-family: var(--ds-font-family-code, monospace); font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }

.piano-card { box-sizing: border-box; width: 100%; background: var(--dsw-alias-card-fill); border: 1px solid var(--dsw-alias-border-l2); border-radius: var(--dsw-radius-xl, 20px); }
.piano-notice { display: flex; align-items: flex-start; gap: 10px; padding: 11px 12px; border-radius: var(--dsw-radius-md, 12px); border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-card-fill); font-size: 13px; line-height: 1.55; }
.piano-notice-icon { display: flex; align-items: center; justify-content: center; flex: none; width: 20px; height: 22px; }
.piano-notice-body { min-width: 0; flex: 1; }
.piano-notice-title { font-weight: 600; margin-bottom: 1px; }
.piano-notice-text { color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.piano-notice-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
.piano-notice-error { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 28%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 7%, var(--dsw-alias-card-fill)); }
.piano-notice-error .piano-notice-icon { color: var(--dsw-alias-state-error-primary); }
.piano-notice-warn { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 34%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 7%, var(--dsw-alias-card-fill)); }
.piano-notice-warn .piano-notice-icon { color: var(--dsw-alias-state-warn-label); }
.piano-notice-info { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 26%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 6%, var(--dsw-alias-card-fill)); }
.piano-notice-info .piano-notice-icon { color: var(--dsw-alias-state-business-primary); }
.piano-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; box-sizing: border-box; height: 34px; padding: 0 12px; border-radius: 999px; border: 1px solid transparent; font: inherit; font-size: 12.5px; font-weight: 500; line-height: 1; text-decoration: none; cursor: pointer; white-space: nowrap; transition: background .15s ease, border-color .15s ease, color .15s ease, opacity .15s ease; }
.piano-btn-primary { background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.piano-btn-primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.piano-btn-primary:disabled { opacity: .45; cursor: not-allowed; }
.piano-btn-secondary { background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); }
.piano-btn-secondary:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); border-color: var(--dsw-alias-border-l3); }
.piano-btn-secondary:disabled { opacity: .5; cursor: not-allowed; }
.piano-btn-ghost { background: transparent; color: var(--dsw-alias-label-secondary); border-color: transparent; }
.piano-btn-ghost:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.piano-btn-ghost:disabled { opacity: .5; cursor: not-allowed; }
.piano-btn-small { height: 30px; padding: 0 10px; font-size: 12px; }
.piano-icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 999px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; text-decoration: none; transition: background .15s ease, color .15s ease; }
.piano-icon-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.piano-icon-btn:disabled { opacity: .5; cursor: progress; }
.piano-error-details { margin-top: 4px; font-size: 11.5px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.piano-error-details summary { cursor: pointer; color: var(--dsw-alias-label-secondary); width: fit-content; }
.piano-error-detail { margin-top: 4px; overflow-wrap: anywhere; }
.piano-error-usage { margin-top: 5px; font-size: 11.5px; color: var(--dsw-alias-label-tertiary); }
.piano-error-stack { flex: 1; min-width: 0; }

/* Welcome */
.piano-welcome { padding: 14px 2px 8px; }
.piano-welcome-mark { display: inline-flex; align-items: center; justify-content: center; width: 62px; height: 62px; border-radius: 20px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-card-fill); color: var(--dsw-alias-label-primary); margin-bottom: 12px; }
.piano-welcome h2 { margin: 0; font-size: 25px; line-height: 34px; font-weight: 600; letter-spacing: -0.02em; }
.piano-welcome-section { margin-top: 20px; }
.piano-welcome-label { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary); margin-bottom: 8px; }
.piano-style-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 9px; }
.piano-style-card { display: flex; flex-direction: column; align-items: stretch; gap: 4px; text-align: left; padding: 10px 10px 11px; border-radius: 14px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-card-fill); color: var(--dsw-alias-label-primary); font: inherit; cursor: pointer; min-height: 72px; transition: border-color .15s ease, background .15s ease, box-shadow .15s ease, transform .15s ease; }
.piano-style-card:hover:not(:disabled) { border-color: var(--dsw-alias-border-l3); background: var(--dsw-alias-card-fill-hover); transform: translateY(-1px); }
.piano-style-card.is-selected { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 62%, var(--dsw-alias-border-l2)); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 8%, var(--dsw-alias-card-fill)); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent); }
.piano-style-card:disabled { opacity: .55; cursor: not-allowed; }
.piano-style-top { display: flex; align-items: center; gap: 6px; min-width: 0; }
.piano-style-glyph { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 25px; height: 25px; border-radius: 8px; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
.piano-style-card.is-selected .piano-style-glyph { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, transparent); color: var(--dsw-alias-label-primary); }
.piano-style-name { font-size: 13px; font-weight: 600; line-height: 19px; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.piano-style-check { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 17px; height: 17px; margin-left: auto; border-radius: 50%; background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-primary-foreground); }
.piano-style-desc { font-size: 10.8px; line-height: 15.5px; color: var(--dsw-alias-label-tertiary); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; padding-left: 1px; }
.piano-ideas { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.piano-idea-chip { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; height: 29px; padding: 0 10px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-secondary); font: inherit; font-size: 12px; line-height: 27px; cursor: pointer; transition: background .15s ease, color .15s ease, border-color .15s ease; }
.piano-idea-shuffle { display: inline-flex; align-items: center; gap: 5px; height: 29px; padding: 0 8px; border: 0; border-radius: 999px; background: transparent; color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 12px; cursor: pointer; }
.piano-idea-shuffle:hover:not(:disabled), .piano-idea-chip:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.piano-idea-chip:disabled, .piano-idea-shuffle:disabled { opacity: .5; cursor: not-allowed; }
.piano-welcome-hint { display: flex; align-items: center; gap: 6px; margin-top: 20px; font-size: 11.5px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }

/* Thread */
.piano-user-row { display: flex; justify-content: flex-end; }
.piano-user-bubble { max-width: min(82%, 620px); padding: 9px 13px 8px; border-radius: 16px 16px 5px 16px; background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 11%, var(--dsw-alias-card-fill)); border: 1px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 18%, transparent); }
.piano-user-text { font-size: 14px; line-height: 22px; white-space: pre-wrap; overflow-wrap: anywhere; }
.piano-user-meta { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; margin-top: 3px; font-size: 10.5px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.piano-assistant { display: flex; align-items: flex-start; gap: 9px; min-width: 0; }
.piano-assistant-avatar { flex: none; display: flex; align-items: center; justify-content: center; width: 30px; height: 30px; margin-top: 8px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-card-fill); color: var(--dsw-alias-label-primary); }
.piano-assistant-body { flex: 1; min-width: 0; }
.piano-piece { padding: 16px 16px 12px; scroll-margin-top: 16px; }
.piano-piece-head { display: flex; flex-wrap: wrap; align-items: flex-start; justify-content: space-between; gap: 8px; }
.piano-piece-copy { min-width: 0; flex: 1 1 320px; }
.piano-piece-title { margin: 0; font-size: 19px; line-height: 27px; font-weight: 600; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.piano-piece-title:focus { outline: none; }
.piano-piece-title:focus-visible { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 4px; border-radius: 4px; }
.piano-piece-desc { margin: 5px 0 0; font-size: 13px; line-height: 21px; color: var(--dsw-alias-label-secondary); max-width: 66ch; overflow-wrap: anywhere; }
.piano-meta-row { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 9px; }
.piano-meta-chip { display: inline-flex; align-items: center; height: 23px; padding: 0 7px; border-radius: 7px; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); font-size: 11px; line-height: 23px; white-space: nowrap; }
.piano-meta-style { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 11%, transparent); color: var(--dsw-alias-label-primary); font-weight: 500; }
.piano-meta-chip-soft { background: transparent; border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-tertiary); }
.piano-player { display: flex; align-items: center; gap: 10px; margin-top: 12px; padding: 9px 11px; border-radius: 14px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); }
.piano-player audio { display: none; }
.piano-play-btn { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); cursor: pointer; transition: background .15s ease, transform .15s ease; }
.piano-play-btn:hover { background: var(--dsw-alias-button-primary-hover); }
.piano-play-btn:active { transform: scale(.96); }
.piano-player-main { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 3px; }
.piano-player-times { display: flex; align-items: baseline; gap: 4px; font-size: 11px; line-height: 15px; font-variant-numeric: tabular-nums; }
.piano-time-current { color: var(--dsw-alias-label-primary); font-weight: 600; }
.piano-time-sep { color: var(--dsw-alias-label-tertiary); }
.piano-time-total { color: var(--dsw-alias-label-tertiary); }
.piano-seek { -webkit-appearance: none; appearance: none; display: block; width: 100%; height: 18px; margin: 0; padding: 0; border: 0; outline: none; background: transparent; cursor: pointer; }
.piano-seek:disabled { cursor: default; opacity: .55; }
.piano-seek::-webkit-slider-runnable-track { height: 5px; border-radius: 999px; background: linear-gradient(90deg, var(--dsw-alias-state-business-primary) 0%, var(--dsw-alias-state-business-primary) var(--piano-progress, 0%), var(--dsw-alias-interactive-bg-hover) var(--piano-progress, 0%), var(--dsw-alias-interactive-bg-hover) 100%); }
.piano-seek::-webkit-slider-thumb { -webkit-appearance: none; appearance: none; width: 13px; height: 13px; margin-top: -4px; border-radius: 50%; background: var(--dsw-alias-button-primary-fill); border: 2px solid var(--dsw-alias-card-fill); box-shadow: 0 1px 4px color-mix(in srgb, var(--dsw-alias-label-primary) 30%, transparent); }
.piano-seek::-moz-range-track { height: 5px; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover); }
.piano-seek::-moz-range-progress { height: 5px; border-radius: 999px; background: var(--dsw-alias-state-business-primary); }
.piano-seek::-moz-range-thumb { width: 11px; height: 11px; border-radius: 50%; background: var(--dsw-alias-button-primary-fill); border: 2px solid var(--dsw-alias-card-fill); }
.piano-seek:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); outline-offset: 2px; }
.piano-score-block { margin-top: 13px; }
.piano-score-tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-bottom: 8px; }
.piano-tab { height: 28px; padding: 0 10px; border: 0; border-radius: 999px; background: transparent; color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 12px; cursor: pointer; }
.piano-tab:hover { color: var(--dsw-alias-label-primary); background: var(--dsw-alias-interactive-bg-hover); }
.piano-tab.is-active { background: var(--dsw-alias-interactive-bg-active); color: var(--dsw-alias-label-primary); font-weight: 500; }
.piano-score-legend { display: inline-flex; align-items: center; gap: 5px; margin-left: auto; font-size: 10.5px; color: var(--dsw-alias-label-tertiary); }
.piano-colorbar { display: inline-block; width: 84px; height: 6px; border-radius: 999px; background: linear-gradient(90deg, #3B82F6, #0D9488, #7C3AED, #D97706, #DB2777, #0891B2); }
.piano-roll-scroll { width: 100%; overflow-x: auto; overflow-y: hidden; border-radius: 13px; -webkit-overflow-scrolling: touch; }
.piano-roll-svg { display: block; width: 100%; height: auto; border-radius: 13px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); }
.piano-roll-empty { display: flex; align-items: center; justify-content: center; min-height: 110px; border-radius: 12px; border: 1px dashed var(--dsw-alias-border-l2); color: var(--dsw-alias-label-tertiary); font-size: 12.5px; }
.piano-staff-panel { position: relative; min-height: 160px; border-radius: 13px; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l1); overflow: hidden; }
.piano-staff-stage { position: relative; background: #FFFFFF; }
.piano-staff-img { position: relative; z-index: 1; display: block; width: 100%; height: auto; background: #FFFFFF; }
.piano-staff-img.is-error { display: none; }
.piano-staff-playhead { position: absolute; z-index: 2; width: 2px; margin-left: -1px; border-radius: 2px; background: #E11D48; box-shadow: 0 0 0 1px rgba(255, 255, 255, .86), 0 0 8px rgba(225, 29, 72, .5); pointer-events: none; transition: left .08s linear; }
.piano-staff-playhead-head { position: absolute; top: -4px; left: 50%; width: 9px; height: 9px; margin-left: -4.5px; border-radius: 50%; background: #E11D48; border: 2px solid #FFFFFF; box-shadow: 0 1px 4px rgba(225, 29, 72, .45); }
.piano-staff-loading { position: absolute; inset: 0; z-index: 3; display: flex; align-items: center; justify-content: center; color: #6B7280; font-size: 12px; background: #FFFFFF; }
.piano-staff-error { position: relative; z-index: 3; padding: 16px; color: #6B7280; font-size: 12.5px; text-align: center; background: #FFFFFF; }
.piano-piece-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 12px; }
.piano-piece-foot { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px 10px; margin-top: 9px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l1); font-size: 11px; line-height: 17px; color: var(--dsw-alias-label-tertiary); }
.piano-token-help { position: relative; display: inline-flex; align-items: center; }
.piano-token-trigger { display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--dsw-alias-label-tertiary); cursor: help; transition: background .15s ease, color .15s ease; }
.piano-token-trigger:hover, .piano-token-trigger:focus-visible { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.piano-token-tooltip { position: absolute; left: 0; bottom: calc(100% + 8px); width: 318px; max-width: calc(100vw - 48px); padding: 9px 11px; border-radius: 11px; background: var(--dsw-alias-tooltip-bg); color: var(--dsw-alias-tooltip-label); font-size: 11.5px; font-weight: 400; line-height: 18px; text-align: left; opacity: 0; visibility: hidden; pointer-events: none; transform: translateY(3px); transition: opacity .15s ease, transform .15s ease, visibility .15s ease; z-index: 25; box-shadow: 0 10px 28px color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent); }
.piano-token-help:hover .piano-token-tooltip, .piano-token-help:focus-within .piano-token-tooltip { opacity: 1; visibility: visible; transform: translateY(0); }
.piano-piece-date { flex: none; }

/* Pending / error */
.piano-pending-row { display: flex; align-items: flex-start; gap: 9px; min-width: 0; }
.piano-progress { flex: 1; min-width: 0; padding: 14px 15px 11px; }
.piano-progress-main { display: flex; align-items: center; gap: 12px; }
.piano-eq { display: flex; align-items: flex-end; justify-content: center; gap: 3px; width: 36px; height: 32px; flex: none; padding: 5px 6px; box-sizing: border-box; border-radius: 10px; background: color-mix(in srgb, var(--dsw-alias-chart-messages) 10%, transparent); }
.piano-eq span { display: block; width: 3px; height: 30%; border-radius: 2px; background: var(--dsw-alias-chart-messages); animation: piano-eq 1.05s ease-in-out infinite; }
.piano-eq span:nth-child(2) { animation-delay: 90ms; } .piano-eq span:nth-child(3) { animation-delay: 180ms; } .piano-eq span:nth-child(4) { animation-delay: 270ms; } .piano-eq span:nth-child(5) { animation-delay: 360ms; }
.piano-progress-copy { flex: 1; min-width: 0; }
.piano-progress-title { display: flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 600; }
.piano-progress-sub { color: var(--dsw-alias-label-secondary); font-size: 12px; margin-top: 1px; }
.piano-progress-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 5px; margin-top: 3px; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.piano-spinner { display: inline-block; width: 13px; height: 13px; box-sizing: border-box; flex: none; border: 2px solid color-mix(in srgb, var(--dsw-alias-state-business-primary) 24%, transparent); border-top-color: var(--dsw-alias-state-business-primary); border-radius: 50%; animation: piano-spin .8s linear infinite; }
.piano-spinner-small { width: 12px; height: 12px; }
.piano-spinner-light { border-color: color-mix(in srgb, var(--dsw-alias-label-primary-foreground) 30%, transparent); border-top-color: var(--dsw-alias-label-primary-foreground); }
.piano-download-track { position: relative; height: 6px; margin-top: 7px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover); }
.piano-download-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--dsw-alias-state-business-primary), var(--dsw-alias-chart-tools)); transition: width .4s ease; }
.piano-download-fill.is-indeterminate { position: absolute; width: 38%; animation: piano-indeterminate 1.35s ease-in-out infinite; }
.piano-progress-track { position: relative; height: 6px; margin-top: 11px; overflow: hidden; border-radius: 999px; background: var(--dsw-alias-interactive-bg-hover); }
.piano-progress-fill { height: 100%; border-radius: 999px; background: linear-gradient(90deg, var(--dsw-alias-chart-messages), var(--dsw-alias-chart-tools)); transition: width .45s ease; }
.piano-progress-fill.is-indeterminate { position: absolute; width: 38%; animation: piano-indeterminate 1.35s ease-in-out infinite; }
.piano-steps { display: flex; flex-wrap: wrap; align-items: center; gap: 7px 13px; margin-top: 9px; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.piano-step { display: inline-flex; align-items: center; gap: 5px; }
.piano-step-dot { width: 6px; height: 6px; border-radius: 50%; background: var(--dsw-alias-border-l4); }
.piano-step.is-active { color: var(--dsw-alias-label-primary); }
.piano-step.is-active .piano-step-dot { background: var(--dsw-alias-state-business-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 16%, transparent); }
.piano-step.is-done { color: var(--dsw-alias-label-secondary); }
.piano-step.is-done .piano-step-dot { background: var(--dsw-alias-state-success-primary); }
.piano-progress-percent { margin-left: auto; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-secondary); }

/* Composer dock */
.piano-composer-dock { flex: none; padding: 8px clamp(18px, 4vw, 32px) 14px; background: linear-gradient(180deg, transparent, var(--dsw-alias-bg-base) 32%); }
.piano-composer-inner { max-width: 900px; margin: 0 auto; }
.piano-composer-notice { margin-bottom: 6px; }
.piano-refine-bar { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 10px; padding: 0 4px 6px; font-size: 11.5px; line-height: 18px; color: var(--dsw-alias-label-tertiary); }
.piano-refine-context { display: inline-flex; align-items: flex-start; gap: 5px; color: var(--dsw-alias-label-secondary); font-weight: 500; overflow-wrap: anywhere; }
.piano-refine-context svg { margin-top: 2px; }
.piano-composer { box-sizing: border-box; border: 1px solid var(--dsw-alias-border-l2); border-radius: 18px; background: var(--dsw-alias-card-fill); padding: 9px 9px 8px 12px; transition: border-color .15s ease, box-shadow .15s ease; }
.piano-composer:focus-within { border-color: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 14%, transparent); }
.piano-composer.is-busy { background: color-mix(in srgb, var(--dsw-alias-card-fill) 86%, var(--dsw-alias-bg-base)); }
.piano-textarea { display: block; box-sizing: border-box; width: 100%; min-height: 46px; max-height: 160px; resize: none; border: 0; outline: none; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 14.5px; line-height: 1.6; padding: 5px 4px 6px; overflow-y: auto; }
.piano-textarea::placeholder { color: var(--dsw-alias-label-tertiary); }
.piano-textarea:focus-visible { outline: none; }
.piano-composer-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 8px; }
.piano-composer-selects { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 4px 10px; min-width: 0; }
.piano-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.piano-field-label { display: inline-flex; align-items: center; gap: 3px; font-size: 10px; line-height: 14px; color: var(--dsw-alias-label-tertiary); padding-left: 3px; }
.piano-picker { position: relative; min-width: 0; }
.piano-picker-btn { display: inline-flex; align-items: center; gap: 6px; box-sizing: border-box; height: 33px; max-width: 190px; padding: 0 9px 0 8px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 11px; background: var(--dsw-alias-bg-base); color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; font-weight: 500; cursor: pointer; transition: border-color .15s ease, background .15s ease, box-shadow .15s ease; }
.piano-picker-btn:hover:not(:disabled) { border-color: var(--dsw-alias-border-l3); background: var(--dsw-alias-card-fill); }
.piano-picker-btn:focus-visible, .piano-picker.is-open .piano-picker-btn { outline: none; border-color: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); box-shadow: 0 0 0 3px color-mix(in srgb, var(--dsw-alias-state-business-primary) 13%, transparent); }
.piano-picker-btn:disabled { opacity: .55; cursor: not-allowed; }
.piano-picker-value { display: inline-flex; align-items: center; gap: 6px; min-width: 0; }
.piano-picker-value > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.piano-picker-glyph { display: inline-flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); flex: none; }
.piano-picker-chevron { display: inline-flex; align-items: center; color: var(--dsw-alias-label-tertiary); flex: none; transition: transform .16s ease; }
.piano-picker.is-open .piano-picker-chevron { transform: rotate(180deg); }
.piano-picker-menu { position: absolute; left: 0; bottom: calc(100% + 8px); z-index: 45; box-sizing: border-box; padding: 6px; border-radius: 15px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-base); box-shadow: 0 16px 40px color-mix(in srgb, var(--dsw-alias-label-primary) 20%, transparent); animation: piano-pop-in .15s ease-out; }
.piano-picker-menu-style { width: 292px; max-width: calc(100vw - 32px); max-height: 330px; overflow-y: auto; }
.piano-picker-menu-duration { left: auto; right: 0; width: 286px; max-width: calc(100vw - 32px); display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 5px; padding: 8px; }
.piano-picker-option { position: relative; box-sizing: border-box; display: flex; align-items: center; gap: 8px; width: 100%; padding: 8px 9px; border: 0; border-radius: 10px; background: transparent; color: var(--dsw-alias-label-primary); font: inherit; font-size: 12px; text-align: left; cursor: pointer; transition: background .12s ease; }
.piano-picker-option:hover, .piano-picker-option:focus-visible { background: var(--dsw-alias-interactive-bg-hover); outline: none; }
.piano-picker-option.is-selected { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 9%, transparent); }
.piano-picker-option-main { display: flex; align-items: flex-start; gap: 8px; min-width: 0; flex: 1; }
.piano-picker-option-icon { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 27px; height: 27px; border-radius: 8px; background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-secondary); }
.piano-picker-option.is-selected .piano-picker-option-icon { background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 13%, transparent); color: var(--dsw-alias-label-primary); }
.piano-picker-option-copy { display: flex; flex-direction: column; gap: 1px; min-width: 0; padding-top: 2px; }
.piano-picker-option-title { font-size: 12.5px; font-weight: 600; line-height: 18px; }
.piano-picker-option-desc { font-size: 10.5px; line-height: 15px; color: var(--dsw-alias-label-tertiary); display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.piano-picker-check { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 19px; height: 19px; margin-left: auto; border-radius: 50%; background: var(--dsw-alias-state-business-primary); color: var(--dsw-alias-label-primary-foreground); }
.piano-picker-menu-duration .piano-picker-option { justify-content: center; padding: 0; height: 42px; border-radius: 10px; border: 1px solid transparent; }
.piano-picker-menu-duration .piano-picker-option.is-selected { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary) 45%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 10%, transparent); }
.piano-picker-menu-duration .piano-picker-check { position: absolute; top: 2px; right: 2px; width: 14px; height: 14px; }
.piano-duration-option { display: inline-flex; align-items: baseline; gap: 2px; }
.piano-duration-option-value { font-size: 13.5px; font-weight: 600; font-variant-numeric: tabular-nums; }
.piano-duration-option-unit { font-size: 10px; color: var(--dsw-alias-label-tertiary); }
.piano-picker-menu-duration .piano-picker-option.is-selected .piano-duration-option-unit { color: var(--dsw-alias-label-secondary); }
.piano-help-wrap { position: relative; display: inline-flex; align-items: center; }
.piano-help { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; padding: 0; border: 1px solid var(--dsw-alias-border-l3); border-radius: 50%; background: transparent; color: var(--dsw-alias-label-tertiary); font: inherit; font-size: 10px; line-height: 1; cursor: help; }
.piano-help:hover, .piano-help:focus-visible { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-selected); }
.piano-tooltip { position: absolute; bottom: calc(100% + 8px); left: -8px; transform: translateY(3px); width: 272px; max-width: calc(100vw - 48px); padding: 8px 10px; border-radius: 10px; background: var(--dsw-alias-tooltip-bg); color: var(--dsw-alias-tooltip-label); font-size: 11.5px; font-weight: 400; line-height: 17px; text-align: left; opacity: 0; visibility: hidden; pointer-events: none; transition: opacity .15s ease, transform .15s ease, visibility .15s ease; z-index: 30; box-shadow: 0 8px 24px color-mix(in srgb, var(--dsw-alias-label-primary) 18%, transparent); }
.piano-help-wrap:hover .piano-tooltip, .piano-help-wrap:focus-within .piano-tooltip { opacity: 1; visibility: visible; transform: translateY(0); }
.piano-send { display: inline-flex; align-items: center; justify-content: center; flex: none; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); cursor: pointer; transition: background .15s ease, opacity .15s ease; }
.piano-send:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover); }
.piano-send:disabled { opacity: .38; cursor: not-allowed; }
.piano-send.is-stop { background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 88%, var(--dsw-alias-card-fill)); color: var(--dsw-alias-label-primary-foreground); }
.piano-composer-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 6px 5px 0; }
.piano-hint { font-size: 10.5px; line-height: 16px; color: var(--dsw-alias-label-tertiary); }
.piano-hint-right { text-align: right; flex: none; }

/* Overlays */
.piano-overlay { position: absolute; inset: 0; z-index: 60; background: var(--dsw-alias-bg-mask-1); display: flex; justify-content: flex-end; }
.piano-drawer { display: flex; flex-direction: column; width: min(392px, 94%); height: 100%; background: var(--dsw-alias-bg-base); border-left: 1px solid var(--dsw-alias-border-l2); box-shadow: -16px 0 40px color-mix(in srgb, var(--dsw-alias-label-primary) 16%, transparent); animation: piano-drawer-in .2s ease-out; }
.piano-drawer-head { flex: none; display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; padding: 16px 14px 10px 18px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.piano-drawer-head h2 { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; }
.piano-drawer-head p { margin: 3px 0 0; font-size: 11px; line-height: 17px; color: var(--dsw-alias-label-tertiary); max-width: 30ch; }
.piano-drawer-actions { display: flex; align-items: center; gap: 2px; flex: none; }
.piano-drawer-body { flex: 1; min-height: 0; overflow-y: auto; padding: 12px 12px 18px; display: flex; flex-direction: column; gap: 8px; }
.piano-drawer-list { display: flex; flex-direction: column; gap: 8px; }
.piano-drawer-loading { display: flex; flex-direction: column; gap: 8px; }
.piano-history-card { display: flex; align-items: stretch; border: 1px solid var(--dsw-alias-border-l2); border-radius: 13px; background: var(--dsw-alias-card-fill); transition: border-color .15s ease, background .15s ease; }
.piano-history-card:hover { border-color: var(--dsw-alias-border-l3); background: var(--dsw-alias-card-fill-hover); }
.piano-history-body { display: flex; flex: 1; flex-direction: column; align-items: flex-start; gap: 2px; min-width: 0; padding: 10px 4px 10px 12px; border: 0; background: transparent; color: inherit; text-align: left; font: inherit; cursor: pointer; border-radius: 12px 0 0 12px; }
.piano-history-body:disabled { opacity: .55; cursor: progress; }
.piano-history-top { display: flex; align-items: center; gap: 6px; min-width: 0; max-width: 100%; }
.piano-history-title { font-size: 13.5px; line-height: 20px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.piano-history-style { flex: none; padding: 0 6px; border-radius: 999px; background: color-mix(in srgb, var(--dsw-alias-state-business-primary) 11%, transparent); color: var(--dsw-alias-label-secondary); font-size: 10px; line-height: 17px; }
.piano-history-prompt { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-secondary); overflow-wrap: anywhere; }
.piano-history-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin-top: 1px; font-size: 10.5px; line-height: 16px; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.piano-history-tokens { color: var(--dsw-alias-label-tertiary); }
.piano-history-date { font-size: 10px; line-height: 15px; color: var(--dsw-alias-label-tertiary); }
.piano-history-loadhint { font-size: 10px; line-height: 15px; color: var(--dsw-alias-link); margin-top: 1px; }
.piano-history-actions { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; padding: 4px 5px 4px 0; }
.piano-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 34px 20px 30px; border: 1px dashed var(--dsw-alias-border-l2); border-radius: 15px; text-align: center; }
.piano-empty-mark { margin-bottom: 4px; opacity: .8; }
.piano-empty-title { font-size: 14px; font-weight: 600; }
.piano-empty p { margin: 0; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.piano-skeleton-card { display: flex; flex-direction: column; gap: 8px; padding: 13px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 13px; background: var(--dsw-alias-card-fill); }
.piano-skeleton-line { display: block; height: 10px; width: 88%; border-radius: 5px; background: var(--dsw-alias-bg-skeleton); animation: piano-pulse 1.4s ease-in-out infinite; }
.piano-skeleton-line-title { width: 52%; height: 13px; }
.piano-skeleton-line-short { width: 38%; }
.piano-info-dialog { align-self: flex-start; margin: 66px clamp(14px, 4vw, 32px) 0 auto; width: min(460px, calc(100% - 28px)); max-height: calc(100% - 96px); overflow-y: auto; background: var(--dsw-alias-bg-base); border: 1px solid var(--dsw-alias-border-l2); border-radius: 18px; box-shadow: 0 20px 60px color-mix(in srgb, var(--dsw-alias-label-primary) 22%, transparent); padding: 14px 16px 16px; animation: piano-pop-in .16s ease-out; }
.piano-info-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-bottom: 8px; }
.piano-info-head h2 { margin: 0; font-size: 15px; line-height: 23px; font-weight: 600; }
.piano-info-list { margin: 0; padding: 0 0 0 17px; display: flex; flex-direction: column; gap: 6px; color: var(--dsw-alias-label-secondary); font-size: 12.5px; line-height: 19px; overflow-wrap: anywhere; }
.piano-info-list li::marker { color: var(--dsw-alias-label-tertiary); }

@keyframes piano-spin { to { transform: rotate(360deg); } }
@keyframes piano-pulse { 0%, 100% { opacity: .55; } 50% { opacity: 1; } }
@keyframes piano-eq { 0%, 100% { height: 24%; } 35% { height: 86%; } 65% { height: 48%; } }
@keyframes piano-indeterminate { 0% { left: -42%; } 55% { left: 48%; } 100% { left: 102%; } }
@keyframes piano-drawer-in { from { transform: translateX(18px); opacity: .6; } to { transform: translateX(0); opacity: 1; } }
@keyframes piano-pop-in { from { transform: translateY(-4px); opacity: 0; } to { transform: translateY(0); opacity: 1; } }

@media (max-width: 860px) {
  .piano-style-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
@media (max-width: 640px) {
  .piano-topbar { padding: 10px 16px 9px; gap: 8px; }
  .piano-brand-copy p { display: none; }
  .piano-top-btn { padding: 0 8px; }
  .piano-top-btn-label { font-size: 11.5px; }
  .piano-chat-content { padding: 14px 14px 20px; gap: 12px; }
  .piano-composer-dock { padding: 6px 12px 10px; }
  .piano-welcome h2 { font-size: 21px; line-height: 29px; }
  .piano-welcome-mark { width: 52px; height: 52px; border-radius: 17px; margin-bottom: 10px; }
  .piano-user-bubble { max-width: 90%; }
  .piano-assistant-avatar { width: 26px; height: 26px; border-radius: 9px; }
  .piano-assistant { gap: 7px; }
  .piano-piece { padding: 13px 12px 10px; }
  .piano-piece-title { font-size: 17px; line-height: 25px; }
  .piano-score-legend { margin-left: 0; }
  .piano-roll-svg { min-width: 680px; }
  .piano-staff-panel { min-height: 120px; }
  .piano-history-body { padding-left: 10px; }
  .piano-info-dialog { margin-top: 54px; }
}
@media (max-width: 480px) {
  .piano-top-btn-label { display: none; }
  .piano-style-grid { grid-template-columns: minmax(0, 1fr); }
  .piano-style-card { min-height: 0; }
  .piano-style-desc { -webkit-line-clamp: 1; }
  .piano-field-label { padding-left: 2px; }
  .piano-picker-btn { max-width: 142px; }
  .piano-picker-menu-style { width: min(292px, calc(100vw - 24px)); }
  .piano-picker-menu-duration { width: min(286px, calc(100vw - 24px)); }
  .piano-composer { padding: 7px 7px 6px 10px; border-radius: 16px; }
  .piano-composer-foot { padding-top: 4px; }
  .piano-hint-right { display: none; }
  .piano-drawer { width: 100%; border-left: 0; }
  .piano-info-dialog { width: calc(100% - 20px); margin: 48px 10px 0 auto; }
  .piano-player { padding: 8px 9px; gap: 8px; }
  .piano-play-btn { width: 34px; height: 34px; }
}
@media (pointer: coarse) {
  .piano-textarea { font-size: 16px; }
  .piano-icon-btn { width: 38px; height: 38px; }
  .piano-top-btn { height: 38px; }
  .piano-send { width: 42px; height: 42px; }
  .piano-idea-chip, .piano-idea-shuffle { height: 36px; line-height: 34px; }
  .piano-picker-btn { height: 40px; }
  .piano-play-btn { width: 42px; height: 42px; }
  .piano-token-trigger { width: 34px; height: 34px; }
}
@media (prefers-reduced-motion: reduce) {
  .piano-page *, .piano-page *::before, .piano-page *::after { animation-duration: .001ms !important; animation-iteration-count: 1 !important; transition-duration: .001ms !important; }
  .piano-eq span { height: 55%; }
  .piano-progress-fill.is-indeterminate { left: 31%; }
}
`;

    // ---------------------------------------------------------------------
    // Client plugin registration
    // ---------------------------------------------------------------------
    function PianoStudioIcon({ size = 18 }) {
      return h(PianoMark, { size });
    }

    const inject = ['slots', 'locale'];

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'piano-studio: dictionaries');
      const t = ctx.locale.bind(NS);
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: PANEL_ID,
        locale: NS,
      }, PianoStudioPage));
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: PANEL_ID,
        order: 15,
        locale: NS,
        label: () => t('panel'),
      }, PianoStudioIcon));
    }

    return { inject, apply };
  },
});
