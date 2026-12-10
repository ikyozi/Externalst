// 界面语言：简体中文或英文。文案以中文原文作键：t('已删除 {n} 条便签', { n })；
// 英文译文在 i18n-en.js，值可以是字符串，也可以是 (vars) => 字符串（处理单复数）。
// 没有译文的条目原样显示中文；tools/check-i18n.mjs 会找出漏译和多余的条目。
import EN from './i18n-en.js';

export const LANGUAGES = ['auto', 'zh-CN', 'en'];

/** 浏览器界面语言是中文（含繁体）时用中文，其他语言一律用英文。 */
function browserLang() {
  let ui = '';
  try {
    ui = globalThis.chrome?.i18n?.getUILanguage?.() || '';
  } catch {
    /* 预览环境没有 chrome.i18n */
  }
  ui = (ui || globalThis.navigator?.language || 'zh-CN').toLowerCase();
  return ui.startsWith('zh') ? 'zh-CN' : 'en';
}

export function resolveLang(pref) {
  return pref === 'zh-CN' || pref === 'en' ? pref : browserLang();
}

// 设置是异步读取的；首帧先用上次缓存的语言，读到设置后再由 setLang 校正
let current = 'zh-CN';
try {
  current = resolveLang(globalThis.localStorage?.getItem('ext:lang'));
} catch {
  current = resolveLang('auto');
}

/** 按设置（auto | zh-CN | en）切换界面语言；返回语言是否变了。 */
export function setLang(pref) {
  const next = resolveLang(pref);
  const changed = next !== current;
  current = next;
  try {
    globalThis.localStorage?.setItem('ext:lang', next);
  } catch {
    /* 忽略 */
  }
  if (globalThis.document) document.documentElement.lang = next;
  return changed;
}

export const lang = () => current;
export const isEn = () => current === 'en';

export function t(zh, vars) {
  let s = zh;
  if (current === 'en') {
    const en = EN[zh];
    if (typeof en === 'function') return en(vars || {});
    if (en != null) s = en;
  }
  return vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m)) : s;
}

/** 同一个中文词在不同场合译法不同时（天气“小雪”Light snow / 节气“小雪”Minor Snow），用“场合|词”作英文键。 */
export function tc(ctx, zh, vars) {
  return current === 'en' && EN[`${ctx}|${zh}`] != null ? t(`${ctx}|${zh}`, vars) : t(zh, vars);
}

/** 给用户看的错误：message 已按界面语言写好，界面可以直接显示。 */
export function uiError(message) {
  return Object.assign(new Error(message), { ui: true });
}
/** 错误是给用户看的就显示它，否则显示 fallback（网络错误、HTTP 状态码之类不直接给用户看）。 */
export const uiMessage = (err, fallback) => (err?.ui && err.message ? err.message : fallback);

/**
 * 翻译静态 HTML：带 data-i18n 的元素翻译文字；data-i18n-attrs="placeholder aria-label"
 * 列出的属性逐个翻译。原文保存在元素上，切换语言后可以再次调用。
 */
export function translateDom(root = document) {
  for (const el of root.querySelectorAll('[data-i18n]')) {
    el.dataset.i18n ||= el.textContent.trim();
    el.textContent = t(el.dataset.i18n);
  }
  for (const el of root.querySelectorAll('[data-i18n-attrs]')) {
    for (const name of el.dataset.i18nAttrs.split(/\s+/).filter(Boolean)) {
      const key = `i18n${name.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase())}`;
      el.dataset[key] ||= el.getAttribute(name) || '';
      el.setAttribute(name, t(el.dataset[key]));
    }
  }
  if (globalThis.document && root === document) document.documentElement.lang = current;
}
