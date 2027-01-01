const MESSAGES: Record<string, string> = {
  "translation.sameLanguage": "源语言与目标语言相同",
  "noAPIKeyConfig.warning": "请先在设置中填写 API Key",
  "options.selectionToolbar.errors.providerDisabled": "翻译服务未启用",
  "options.selectionToolbar.errors.providerUnavailable": "翻译服务不可用",
  "configReference.reselectProvider": "请在设置中重新选择翻译引擎",
  "translation.mode.bilingual": "已切换为双语对照",
  "translation.mode.translationOnly": "已切换为仅译文",
}

export const i18n = {
  t(key: string, values?: Array<string | number>): string {
    let text = MESSAGES[key] ?? key
    if (values) {
      values.forEach((value, idx) => {
        text = text.replace(`$${idx + 1}`, String(value))
      })
    }
    return text
  },
}

export function initI18n(): Promise<void> {
  return Promise.resolve()
}
