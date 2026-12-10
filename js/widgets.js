// 一言：来自 hitokoto.cn，或用户自己写的句子（每行一句），也可以两者混合。默认关闭。
import { cache } from './store.js';
import { storage } from './platform.js';

export const HITOKOTO_TYPES = [
  ['a', '动画'],
  ['b', '漫画'],
  ['c', '游戏'],
  ['d', '文学'],
  ['e', '原创'],
  ['f', '网络'],
  ['g', '其他'],
  ['h', '影视'],
  ['i', '诗词'],
  ['j', '网易云'],
  ['k', '哲学'],
  ['l', '抖机灵'],
];

export const HITOKOTO_SOURCES = [
  ['api', '一言网'],
  ['custom', '我的句子'],
  ['mix', '混合'],
];

export async function fetchHitokoto(types) {
  const u = new URL('https://v1.hitokoto.cn/');
  for (const t of types?.length ? types : ['d']) u.searchParams.append('c', t);
  u.searchParams.set('encode', 'json');
  u.searchParams.set('max_length', '42');
  const r = await fetch(u, { credentials: 'omit', signal: AbortSignal.timeout(6000) });
  if (!r.ok) throw new Error(`hitokoto ${r.status}`);
  const j = await r.json();
  if (!j?.hitokoto) throw new Error('hitokoto empty');
  return { text: j.hitokoto, from: j.from || '', who: j.from_who || '', uuid: j.uuid };
}

// ------------------------------------------------------------------ 自定义句子（只存本机，不受同步配额限制）
export const loadCustomQuotes = async () => (await storage.get('local', 'quotes')) || '';
export const saveCustomQuotes = (text) => storage.set('local', 'quotes', String(text || ''));

/** 每行一句；行尾用“——”或“--”接作者/出处，例如：“知行合一。——王阳明”。 */
export function parseCustomQuotes(text) {
  return String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((line) => {
      const m = line.match(/^(.+?)\s*(?:——|—|--)\s*(.+)$/);
      if (m) {
        const tail = m[2].trim();
        const book = tail.match(/^(.*?)《(.+)》$/);
        return book ? { text: m[1].trim(), who: book[1].trim(), from: book[2].trim() } : { text: m[1].trim(), who: tail, from: '' };
      }
      return { text: line, who: '', from: '' };
    });
}

let lastPick = '';
function pickCustom(list) {
  if (!list.length) return null;
  const pool = list.length > 1 ? list.filter((q) => q.text !== lastPick) : list;
  const q = pool[Math.floor(Math.random() * pool.length)];
  lastPick = q.text;
  return q;
}

const typesKey = (types) => [...(types || [])].sort().join('');

/** 一言网：先显示预取好的一句，再在后台预取下一句，打开新标签页时无需等待网络。 */
async function apiQuote(types, { fresh = false } = {}) {
  const key = typesKey(types);
  const refill = () =>
    fetchHitokoto(types)
      .then((quote) => cache.set('hitokoto', { key, quote }))
      .catch(() => {});
  if (!fresh) {
    const saved = await cache.get('hitokoto');
    if (saved?.key === key && saved.quote) {
      refill();
      return saved.quote;
    }
  }
  const quote = await fetchHitokoto(types);
  refill();
  return quote;
}

/**
 * 取一句。source：api / custom / mix。fresh 为 true 时（点击换一句）不用预取的那句。
 * 自定义为空时，“我的句子”模式返回 null，“混合”模式只用一言网。
 */
export async function nextQuote(s, customText, { fresh = false } = {}) {
  const source = s.hitokotoSource || 'api';
  const custom = source === 'api' ? [] : parseCustomQuotes(customText);
  if (source === 'custom') return pickCustom(custom);
  if (source === 'mix' && custom.length && Math.random() < custom.length / (custom.length + 6)) {
    return pickCustom(custom);
  }
  try {
    return await apiQuote(s.hitokotoTypes, { fresh });
  } catch (err) {
    if (custom.length) return pickCustom(custom);
    throw err;
  }
}
