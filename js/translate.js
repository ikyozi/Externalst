// 英文输入自动翻译：谷歌翻译（公开的免费接口，无需密钥），
// 或必应翻译（微软官方 Translator API，需要用户自己的密钥）。
import { xfetch } from './platform.js';
import { t } from './i18n.js';

const CODE_LIKE = /[{}[\]<>=;$\\|`~^]|::|=>|\/\//;

/** 输入是否“都是英语”：只含 ASCII 可见字符，且以字母为主，不像网址或代码。 */
export function isEnglish(q) {
  const s = q.trim();
  if (s.length < 2 || s.length > 300) return false;
  if (/[^\x20-\x7E‘’“”–—]/.test(s)) return false;
  const letters = s.match(/[A-Za-z]/g)?.length || 0;
  if (letters < 2) return false;
  if (letters / s.replace(/\s/g, '').length < 0.6) return false;
  if (CODE_LIKE.test(s)) return false;
  return true;
}

export const TARGETS = [
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁體中文'],
  ['ja', '日本語'],
  ['ko', '한국어'],
];
const SHORT = { 'zh-CN': '中', 'zh-TW': '繁', ja: '日', ko: '韩' };
/** 目标语言的名称（下拉菜单里显示）。 */
export const targetName = (code) => t(Object.fromEntries(TARGETS)[code] || code);
const MS_CODE = { 'zh-CN': 'zh-Hans', 'zh-TW': 'zh-Hant', ja: 'ja', ko: 'ko' };

async function viaGoogle(text, target, signal) {
  const url =
    'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en' +
    `&tl=${encodeURIComponent(target)}&dt=t&q=${encodeURIComponent(text)}`;
  const r = await xfetch(url, { signal });
  if (!r.ok) throw new Error(`google ${r.status}`);
  const j = await r.json();
  const out = (j?.[0] || []).map((seg) => seg?.[0] || '').join('').trim();
  if (!out) throw new Error('google empty');
  return out;
}

async function viaBing(text, target, { key, region }, signal) {
  if (!key) throw new Error('missing key');
  const url =
    'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&from=en' +
    `&to=${MS_CODE[target] || 'zh-Hans'}`;
  const headers = { 'Content-Type': 'application/json', 'Ocp-Apim-Subscription-Key': key };
  if (region) headers['Ocp-Apim-Subscription-Region'] = region;
  const r = await xfetch(url, { method: 'POST', headers, body: JSON.stringify([{ Text: text }]), signal });
  if (!r.ok) {
    let msg = `bing ${r.status}`;
    try {
      msg = (await r.json())?.error?.message || msg;
    } catch {
      /* 忽略 */
    }
    throw new Error(msg);
  }
  const j = await r.json();
  const out = j?.[0]?.translations?.[0]?.text?.trim();
  if (!out) throw new Error('bing empty');
  return out;
}

const memo = new Map();

/**
 * provider: auto | google | bing
 * googleReachable: 连通性检测的结果（true/false/null），auto 模式下谷歌不通时先用必应。
 */
export async function translate(
  text,
  { provider = 'auto', target = 'zh-CN', key = '', region = '', googleReachable = null, signal } = {},
) {
  const q = text.trim();
  const memoKey = `${target}\u0000${q.toLowerCase()}`;
  if (memo.has(memoKey)) return memo.get(memoKey);

  let order;
  if (provider === 'google') order = ['google'];
  else if (provider === 'bing') order = ['bing'];
  else order = googleReachable === false ? ['bing', 'google'] : ['google', 'bing'];
  if (!key) order = order.filter((p) => p !== 'bing');
  if (!order.length) throw new Error('no provider');

  let lastErr = null;
  for (const p of order) {
    const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(4500)]) : AbortSignal.timeout(4500);
    try {
      const out = p === 'google' ? await viaGoogle(q, target, sig) : await viaBing(q, target, { key, region }, sig);
      const res = {
        text: out,
        provider: p,
        label: p === 'google' ? t('谷歌翻译') : t('必应翻译'),
        pair: t('英 → {to}', { to: SHORT[target] ? t(SHORT[target]) : target }),
      };
      memo.set(memoKey, res);
      if (memo.size > 200) memo.delete(memo.keys().next().value);
      return res;
    } catch (e) {
      if (signal?.aborted) throw e;
      lastErr = e;
    }
  }
  throw lastErr;
}

/** 设置页“测试”用：直接调用指定服务。 */
export async function testProvider(provider, { key, region, target = 'zh-CN' } = {}) {
  const sample = 'Hello, world';
  const sig = AbortSignal.timeout(6000);
  return provider === 'google' ? viaGoogle(sample, target, sig) : viaBing(sample, target, { key, region }, sig);
}
