import type { DevtoolsMessages } from './en.ts';

/**
 * Simplified Chinese dictionary for the `devtools` i18n namespace.
 *
 * Compile-time parity with `devtoolsEn` is enforced via `satisfies DevtoolsMessages`.
 */
export const devtoolsZhCN = {
  title: '开发者工具箱',
  subtitle: '纯本地运行 · 零网络请求 · 锁定时自动清空',
  close: '关闭开发者工具箱',
  tablistLabel: '开发者工具切换',
  offlineBadge: '仅本地',
  tabs: {
    format: '代码片段格式化',
    tokens: 'Token 估算器',
    json: 'JSON 校验器',
  },
  actions: {
    copy: '复制',
    copied: '已复制',
    copyFailed: '剪贴板不可用，请手动选中并复制。',
    clear: '清空',
  },
  formatter: {
    inputLabel: '原始代码片段',
    inputPlaceholder: '粘贴代码或文本以规范缩进、换行符并包裹 Markdown 代码块…',
    outputLabel: '格式化结果',
    outputEmpty: '格式化结果将显示在此处。',
    tabSizeLabel: '缩进空格',
    tabSizeOption: '{count} 空格',
    wrapFenceLabel: 'Markdown 代码块',
    languageLabel: '语言标签',
    languagePlaceholder: '例如 ts、json、bash',
    prettyJsonLabel: '美化 JSON',
    jsonFallbackWarning:
      'JSON 格式无效（第 {line} 行，第 {column} 列），已显示清理后的文本。',
    fenceInfo: '围栏：{count} 个反引号',
  },
  tokens: {
    inputLabel: '提示词文本',
    inputPlaceholder: '粘贴或输入提示词以在本地估算 Token 用量…',
    estimateBadge: '估算值',
    estimateDisclaimer:
      '仅为启发式估算值，不同模型的实际分词结果可能略有差异。',
    metrics: {
      tokens: '估算 Token',
      characters: '字符数',
      words: '词数',
      lines: '行数',
    },
  },
  json: {
    inputLabel: 'JSON 输入',
    inputPlaceholder: '粘贴 JSON 以在本地校验并美化（最大 1 MB）…',
    indentLabel: '缩进',
    outputLabel: '美化后的 JSON',
    outputEmpty: '在上方输入 JSON 以进行校验与格式化。',
    statusValid: 'JSON 有效',
    statusInvalid: 'JSON 无效',
    errorLocation: '第 {line} 行，第 {column} 列',
    sizeLimitHint: '上限 1 MB',
  },
} as const satisfies DevtoolsMessages;
