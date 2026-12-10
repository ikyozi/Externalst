// 搜索引擎：连通性检测（“ping”）、按优先级选择、搜索联想、网址识别。
import { xfetch } from './platform.js';
import { t, isEn } from './i18n.js';

const enc = encodeURIComponent;

const fav = (origin) => `${origin}/favicon.ico`;

/**
 * 内置引擎。图标是各自官网的图标（assets/engines/<id>.png）；color / mark 是图标加载失败时的字母徽标。
 * 只有谷歌、必应、百度提供搜索联想；其他引擎的联想借用排在前面、支持联想的引擎。
 */
const BUILTIN = {
  // 浏览器设置里的默认搜索引擎，通过 chrome.search 搜索。Chrome 应用商店要求新标签页的搜索默认用它，所以排在第一。
  // 扩展无从得知它具体是哪个引擎：无法检测连通性（总是视为可用），也没有自己的搜索联想。
  browser: {
    name: '浏览器默认',
    native: true,
  },
  google: {
    name: '谷歌',
    home: 'https://www.google.com/',
    color: '#4285f4',
    mark: 'G',
    pingUrl: 'https://www.google.com/generate_204',
    searchUrl: (q) => `https://www.google.com/search?q=${enc(q)}`,
    suggestUrl: (q) => `https://suggestqueries.google.com/complete/search?client=firefox&hl=${isEn() ? 'en' : 'zh-CN'}&q=${enc(q)}`,
    parseSuggest: (j) => (Array.isArray(j?.[1]) ? j[1] : []),
  },
  bing: {
    name: '必应',
    home: 'https://www.bing.com/',
    color: '#0c8484',
    mark: 'b',
    pingUrl: fav('https://www.bing.com'),
    searchUrl: (q) => `https://www.bing.com/search?q=${enc(q)}`,
    suggestUrl: (q) => `https://api.bing.com/qsonhs.aspx?type=cb&q=${enc(q)}`,
    parseSuggest: (j) => (j?.AS?.Results || []).flatMap((r) => (r.Suggests || []).map((s) => s.Txt)),
  },
  baidu: {
    name: '百度',
    home: 'https://www.baidu.com/',
    color: '#2932e1',
    mark: '百', // i18n-ignore（图标加载失败时的字母徽标，沿用品牌用字）
    pingUrl: fav('https://www.baidu.com'),
    searchUrl: (q) => `https://www.baidu.com/s?wd=${enc(q)}`,
    suggestUrl: (q) => `https://www.baidu.com/sugrec?prod=pc&wd=${enc(q)}`,
    parseSuggest: (j) => (j?.g || []).map((x) => x.q),
  },
  duckduckgo: {
    name: 'DuckDuckGo',
    home: 'https://duckduckgo.com/',
    color: '#de5833',
    mark: 'D',
    pingUrl: fav('https://duckduckgo.com'),
    searchUrl: (q) => `https://duckduckgo.com/?q=${enc(q)}`,
  },
  sogou: {
    name: '搜狗',
    home: 'https://www.sogou.com/',
    color: '#fd6853',
    mark: '搜', // i18n-ignore
    pingUrl: fav('https://www.sogou.com'),
    searchUrl: (q) => `https://www.sogou.com/web?query=${enc(q)}`,
  },
  so360: {
    name: '360 搜索',
    home: 'https://www.so.com/',
    color: '#19b955',
    mark: '3',
    pingUrl: fav('https://www.so.com'),
    searchUrl: (q) => `https://www.so.com/s?q=${enc(q)}`,
  },
  yandex: {
    name: 'Yandex',
    home: 'https://yandex.com/',
    color: '#fc3f1d',
    mark: 'Y',
    pingUrl: fav('https://yandex.com'),
    searchUrl: (q) => `https://yandex.com/search/?text=${enc(q)}`,
  },
  brave: {
    name: 'Brave',
    home: 'https://search.brave.com/',
    color: '#fb542b',
    mark: 'B',
    pingUrl: fav('https://search.brave.com'),
    searchUrl: (q) => `https://search.brave.com/search?q=${enc(q)}`,
  },
  ecosia: {
    name: 'Ecosia',
    home: 'https://www.ecosia.org/',
    color: '#36a35a',
    mark: 'E',
    pingUrl: fav('https://www.ecosia.org'),
    searchUrl: (q) => `https://www.ecosia.org/search?q=${enc(q)}`,
  },
  startpage: {
    name: 'Startpage',
    home: 'https://www.startpage.com/',
    color: '#6573ff',
    mark: 'S',
    pingUrl: fav('https://www.startpage.com'),
    searchUrl: (q) => `https://www.startpage.com/do/search?q=${enc(q)}`,
  },
  yahoo: {
    name: 'Yahoo',
    home: 'https://search.yahoo.com/',
    color: '#6001d2',
    mark: 'Y!',
    pingUrl: fav('https://search.yahoo.com'),
    searchUrl: (q) => `https://search.yahoo.com/search?p=${enc(q)}`,
  },
};

export const BUILTIN_IDS = Object.keys(BUILTIN);
export const DEFAULT_ENGINES = ['browser', 'google', 'bing', 'baidu'];

/** 当前可用的全部引擎（内置 + 自定义），按 id 查找。 */
export const ENGINES = {};
for (const [id, e] of Object.entries(BUILTIN)) {
  ENGINES[id] = { id, icon: e.native ? null : `assets/engines/${id}.png`, ...e };
  // 名称随界面语言变化（谷歌 / Google）
  Object.defineProperty(ENGINES[id], 'name', { get: () => t(e.name), enumerable: true });
}

const CUSTOM_COLORS = ['#5b7db1', '#8a5cb8', '#b0603c', '#3d8a6e', '#a8507a', '#5f6f2a'];

/** 自定义引擎的网址必须是 http(s)，并且包含 %s 代表搜索词。返回规范化后的网址，不合法返回空串。 */
export function cleanEngineUrl(raw) {
  const s = String(raw || '').trim();
  if (!s.includes('%s')) return '';
  try {
    const u = new URL(s.replaceAll('%s', 'QUERY'));
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? s : '';
  } catch {
    return '';
  }
}

/** 用设置里的 customEngines 刷新引擎表：[{ id, name, url }]，url 中的 %s 会替换为搜索词。 */
export function setCustomEngines(list = []) {
  for (const id of Object.keys(ENGINES)) if (!BUILTIN[id]) delete ENGINES[id];
  list.forEach((c, i) => {
    const url = cleanEngineUrl(c.url);
    if (!c.id || !url) return;
    const origin = new URL(url.replaceAll('%s', 'q')).origin;
    const name = String(c.name || '').trim() || new URL(origin).hostname;
    ENGINES[c.id] = {
      id: c.id,
      custom: true,
      name,
      url,
      home: `${origin}/`,
      color: CUSTOM_COLORS[i % CUSTOM_COLORS.length],
      mark: [...name][0].toUpperCase(),
      pingUrl: fav(origin),
      searchUrl: (q) => url.replaceAll('%s', enc(q)),
    };
  });
}

// ------------------------------------------------------------------ 连通性检测
// 浏览器里无法发 ICMP，这里向每个引擎请求一个极小的资源（204 / favicon），
// 不带 Cookie、不走缓存；能在超时前拿到响应即视为“通”。
// 结果只用于界面提示；真正搜索时会在按下回车的那一刻重新检测（见 pickEngine），
// 这样打开标签页之后才切换网络 / IP，也会按新的线路选择引擎。
const PING_TTL = 45_000;
const PING_HARD_LIMIT = 10_000;
const FRESH_WINDOW = 1500; // 搜索时，1.5 秒内刚开始或刚完成的检测可以直接沿用
export const GOOD_MS = 500; // 低于这个延迟为「流畅」（绿色）
const results = new Map(); // id -> { status, reason, ms, late, at, started, promise }
export const pingEvents = new EventTarget();

/**
 * 检测一个引擎能否连通。超过 timeout 即判定为「超时」并立即给出结果，
 * 但请求本身不中断（最多等 10 秒）：冷启动时建连较慢的引擎会在稍后被更正为「通」（标记为 late），
 * 连接也随之建好，下一次搜索就能正常用上。
 */
export function pingEngine(id, timeout = 1500, { force = false } = {}) {
  if (ENGINES[id]?.native) return Promise.resolve(nativeStatus(id));
  const prev = results.get(id);
  if (!force && prev && (prev.status === 'pending' || Date.now() - prev.at < PING_TTL)) return prev.promise;
  const engine = ENGINES[id];
  if (!engine) return Promise.resolve({ id, status: 'fail', reason: 'error', ms: null, at: Date.now() });
  const now = Date.now();
  const entry = { id, status: 'pending', reason: null, ms: null, late: false, at: now, started: now, promise: null };
  results.set(id, entry);
  const notify = () => {
    if (results.get(id) === entry) pingEvents.dispatchEvent(new CustomEvent('update', { detail: entry }));
  };
  const settle = (status, reason, ms = null) => {
    Object.assign(entry, { status, reason, ms, at: Date.now() });
    notify();
  };
  const t0 = performance.now();
  const request = fetch(`${engine.pingUrl}?_=${Date.now().toString(36)}`, {
    mode: 'no-cors',
    cache: 'no-store',
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(PING_HARD_LIMIT),
  });
  entry.promise = new Promise((resolve) => {
    const timer = setTimeout(() => {
      settle('fail', 'timeout');
      resolve(entry);
    }, timeout);
    request.then(
      () => {
        clearTimeout(timer);
        entry.late = entry.status === 'fail'; // 超时之后才成功：更正为「通」，但算作较慢
        settle('ok', null, Math.round(performance.now() - t0));
        resolve(entry);
      },
      () => {
        clearTimeout(timer);
        if (entry.status === 'pending') settle('fail', 'error');
        resolve(entry);
      },
    );
  });
  notify();
  return entry.promise;
}

/** 浏览器默认引擎本身不检测（见 nativeState）。 */
const nativeStatus = (id) => ({ id, status: 'ok', native: true, reason: null, ms: null, late: false, at: Date.now(), started: Date.now() });

/**
 * 浏览器默认的引擎无法直接检测：扩展无从得知它是哪个引擎。开启 ConConnect 时据其余引擎推断——
 * 检测的引擎全都能连通，说明网络没有受限，就用浏览器默认；有引擎连不上，就跳过它，按顺序改用下一个能连通的引擎。
 * 返回 ok 可用 | skip 跳过 | pending 检测中 | unknown 未检测
 */
export function nativeState(order) {
  let state = 'ok';
  for (const id of order) {
    if (!ENGINES[id] || ENGINES[id].native) continue;
    const st = results.get(id);
    if (st?.status === 'fail') return 'skip';
    if (st?.status === 'pending') state = 'pending';
    else if (!st && state === 'ok') state = 'unknown';
  }
  return state;
}

const NATIVE_TEXT = { ok: '可用', skip: '已跳过', pending: '检测中', unknown: '未检测' };
export const nativeStateText = (state) => t(NATIVE_TEXT[state] || '未检测');

/** 开启 ConConnect 时：浏览器默认排第一，推荐的几个引擎（保持原来的先后）紧随其后，并全部启用。 */
export function conConnectEngines(s) {
  const recommended = s.engineOrder.filter((id) => DEFAULT_ENGINES.includes(id) && !BUILTIN[id]?.native);
  const lead = ['browser', ...recommended];
  return {
    engineOrder: [...lead, ...s.engineOrder.filter((id) => !lead.includes(id))],
    engineEnabled: { ...s.engineEnabled, ...Object.fromEntries(lead.map((id) => [id, true])) },
  };
}

export function pingStatus(id) {
  if (ENGINES[id]?.native) return nativeStatus(id);
  return results.get(id) || null;
}

/** 绿黄红三级：good 流畅 / fair 较慢 / bad 不通；另有 pending 检测中、unknown 未检测、none 不检测（浏览器默认）。 */
export function pingLevel(st) {
  if (!st) return 'unknown';
  if (st.native) return 'none';
  if (st.status === 'pending') return 'pending';
  if (st.status === 'ok') return st.ms <= GOOD_MS && !st.late ? 'good' : 'fair';
  return 'bad';
}

const LEVEL_TEXT = { good: '流畅', fair: '较慢', bad: '无法连接', pending: '检测中', unknown: '未检测', none: '不检测' };

export function levelText(st) {
  const level = pingLevel(st);
  if (level === 'bad' && st.reason === 'timeout') return t('超时');
  return t(LEVEL_TEXT[level]);
}

/** 具体延迟，只在鼠标悬停时显示。 */
export function latencyText(st) {
  if (!st) return t('未检测');
  if (st.native) return '';
  if (st.status === 'pending') return t('检测中…');
  if (st.status === 'ok') return `${st.ms} ms`;
  return st.reason === 'timeout' ? t('超时') : t('无法连接');
}

export function pingAll(ids, timeout, opts) {
  return Promise.all(ids.map((id) => pingEngine(id, timeout, opts)));
}

/** 网络变化（切换 Wi-Fi、代理、VPN）后，之前的检测结果作废。 */
export function invalidatePings() {
  results.clear();
  pingEvents.dispatchEvent(new CustomEvent('update', { detail: null }));
  pingEvents.dispatchEvent(new CustomEvent('invalidate'));
}
if (typeof addEventListener === 'function') {
  addEventListener('online', invalidatePings);
  addEventListener('offline', invalidatePings);
  globalThis.navigator?.connection?.addEventListener?.('change', invalidatePings);
}

/**
 * 按优先级返回第一个“通”的引擎；全部不通返回 null。
 * 高优先级引擎的结果出来之前不会越级选择，保证优先级语义。
 * fresh：按下回车时使用——所有引擎当场重新检测（1.5 秒内刚测过的除外），不用缓存的旧结果。
 * 轮到浏览器默认时，要等其余引擎都有结果，再按 nativeState 决定用它还是跳过。
 */
export async function pickEngine(order, timeout, { fresh = false } = {}) {
  const now = Date.now();
  const pending = order.map((id) => {
    const st = results.get(id);
    let force;
    if (fresh) {
      const recent = st && (st.status === 'pending' ? now - st.started < FRESH_WINDOW : now - st.at < FRESH_WINDOW);
      force = !recent;
    } else {
      force = !!st && st.status === 'fail' && now - st.at > 3000;
    }
    return pingEngine(id, timeout, { force });
  });
  for (let i = 0; i < order.length; i++) {
    if (ENGINES[order[i]]?.native) {
      await Promise.all(pending);
      if (nativeState(order) === 'ok') return order[i];
      continue;
    }
    const r = await pending[i];
    if (r.status === 'ok') return order[i];
  }
  return null;
}

/** 根据当前已知结果推测会用哪个引擎：{ id, state: 'ok'|'pending'|'fail'|'unknown', st } */
export function predictEngine(order) {
  for (const id of order) {
    if (ENGINES[id]?.native) {
      const ns = nativeState(order);
      if (ns === 'skip') continue;
      return ns === 'ok' ? { id, state: 'ok', ms: null, st: nativeStatus(id) } : { id, state: ns, st: null };
    }
    const st = results.get(id);
    if (!st) return { id, state: 'unknown', st: null };
    if (st.status === 'pending') return { id, state: 'pending', st };
    if (st.status === 'ok') return { id, state: 'ok', ms: st.ms, st };
  }
  return { id: order[0], state: order.length ? 'fail' : 'unknown', st: null };
}

/** 距离上一次检测完成过了多久（毫秒）；没有结果返回 Infinity。 */
export function pingAge(ids) {
  let newest = 0;
  for (const id of ids) {
    const st = results.get(id);
    if (st && st.status !== 'pending') newest = Math.max(newest, st.at);
  }
  return newest ? Date.now() - newest : Infinity;
}

// ------------------------------------------------------------------ 搜索联想
const suggestCache = new Map();

export const hasSuggest = (id) => !!ENGINES[id]?.suggestUrl;

export async function fetchSuggestions(id, q, signal) {
  const key = `${id}\u0000${q}`;
  if (suggestCache.has(key)) return suggestCache.get(key);
  const e = ENGINES[id];
  if (!e?.suggestUrl) return [];
  const sig = signal ? AbortSignal.any([signal, AbortSignal.timeout(3500)]) : AbortSignal.timeout(3500);
  const r = await xfetch(e.suggestUrl(q), { signal: sig });
  if (!r.ok) throw new Error(`suggest ${r.status}`);
  const text = await r.text();
  const list = text ? e.parseSuggest(JSON.parse(text)) : [];
  const clean = [...new Set(list.filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim()))];
  suggestCache.set(key, clean);
  if (suggestCache.size > 300) suggestCache.delete(suggestCache.keys().next().value);
  return clean;
}

// ------------------------------------------------------------------ 网址识别
const TLDS = new Set(
  (
    'com net org edu gov mil int io dev app ai co me cn hk tw mo jp kr uk us ca au de fr it es nl ru br in sg ' +
    'info biz xyz top site online tech store blog cloud live pro tv cc so ly gg sh to fm im is be ch se no fi ' +
    'dk at pl cz pt gr tr ua vn th my id ph nz za mx ar cl wiki link page work fun icu club vip shop art design ' +
    'news run ink red moe asia one world today space website email games game social network media studio'
  ).split(' '),
);

/** 输入像网址时返回可直接打开的 URL，否则返回 null。 */
export function toUrl(input) {
  const s = input.trim();
  if (!s || /\s/.test(s)) return null;
  if (/^(https?|ftp|file):\/\//i.test(s)) return s;
  if (/^(localhost|\d{1,3}(\.\d{1,3}){3}|\[[0-9a-f:]+\])(:\d{1,5})?([/?#].*)?$/i.test(s)) return `http://${s}`;
  const m = s.match(/^((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+([a-z]{2,24}))(:\d{1,5})?([/?#].*)?$/i);
  if (m && TLDS.has(m[2].toLowerCase())) return `https://${s}`;
  return null;
}
