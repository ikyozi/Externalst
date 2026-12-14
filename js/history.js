// 搜索记录：只记录在起始页搜过的词，保存在本机，用来在搜索建议里把搜过的词排在前面。
// 常用网站用的是浏览器自己的「最常访问」列表（见 platform.js 的 browserTopSites），这里只记下「不再推荐」的网站。
// 1.3.0 之前还记录从起始页打开的网站（sites）；现在不再记录，读到旧数据时顺手删掉。
// 排序用“频率 × 新近度”：每次搜索加分，分数每 14 天衰减一半。
import { storage } from './platform.js';
import { t } from './i18n.js';

const KEY = 'history';
const HALF_LIFE = 14 * 864e5;
const MAX_QUERIES = 600;

let data = empty();

function empty() {
  return { queries: {}, hidden: {} };
}

function normalize(raw) {
  const d = empty();
  for (const k of Object.keys(d)) if (raw?.[k] && typeof raw[k] === 'object' && !Array.isArray(raw[k])) d[k] = raw[k];
  return d;
}

export async function loadHistory() {
  const raw = await storage.get('local', KEY);
  data = normalize(raw);
  if (raw && 'sites' in raw) await mutate(() => {}); // 写回时就没有旧版的访问记录了
  return data;
}

export function onHistoryChanged(cb) {
  storage.onChanged((area, key, value) => {
    if (area === 'local' && key === KEY) {
      data = normalize(value);
      cb?.();
    }
  });
}

/**
 * 读-改-写：多个新标签页同时打开时，以存储里的最新数据为准。
 * 同一页面里的写入排队依次执行：并发的两次写入会各自读到旧数据，后写的会把先写的覆盖掉。
 */
let queue = Promise.resolve();
function mutate(fn) {
  const run = queue.then(async () => {
    data = normalize(await storage.get('local', KEY));
    fn(data);
    await storage.set('local', KEY, data);
  });
  queue = run.catch(() => {});
  return run;
}

const decay = (score, last, now = Date.now()) => score * 0.5 ** ((now - last) / HALF_LIFE);
const qkey = (q) => String(q).normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();

/** 网站按主机名归并（去掉 www.）。 */
export function siteKey(url) {
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return '';
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return '';
  }
}

function prune(map, max) {
  const keys = Object.keys(map);
  if (keys.length <= max) return;
  const now = Date.now();
  keys
    .sort((a, b) => decay(map[a].s, map[a].last, now) - decay(map[b].s, map[b].last, now))
    .slice(0, keys.length - max)
    .forEach((k) => delete map[k]);
}

export function recordQuery(q) {
  const key = qkey(q);
  if (!key || key.length > 200) return Promise.resolve();
  return mutate((d) => {
    const now = Date.now();
    const prev = d.queries[key];
    d.queries[key] = { q: q.trim(), n: (prev?.n || 0) + 1, s: (prev ? decay(prev.s, prev.last, now) : 0) + 1, last: now };
    prune(d.queries, MAX_QUERIES);
  });
}

export function removeQuery(q) {
  const key = qkey(q);
  return mutate((d) => delete d.queries[key]);
}

/** 清除搜过的词（「不再推荐」的网站是你的选择，不算记录，保留）。 */
export function clearQueries() {
  return mutate((d) => {
    d.queries = {};
  });
}

// ------------------------------------------------------------------ 不再推荐的网站
export const isHiddenSite = (key) => !!data.hidden[key];

export function hideSite(key) {
  return mutate((d) => {
    d.hidden[key] = Date.now();
  });
}

export function unhideSite(key) {
  return mutate((d) => delete d.hidden[key]);
}

export function unhideAllSites() {
  return mutate((d) => {
    d.hidden = {};
  });
}

export function historyStats() {
  return { queries: Object.keys(data.queries).length, hidden: Object.keys(data.hidden).length };
}

/**
 * 搜过的词：前缀匹配优先，其次包含；与输入完全相同的不重复显示。
 * 返回 [{ q, n }]，已按“频率 × 新近度”排好。
 */
export function searchQueries(input, limit = 2) {
  const nq = qkey(input);
  if (!nq) return [];
  const now = Date.now();
  const out = [];
  for (const [k, v] of Object.entries(data.queries)) {
    if (k === nq) continue;
    let w = 0;
    if (k.startsWith(nq)) w = 2;
    else if (nq.length >= 2 && k.includes(nq)) w = 1;
    if (!w) continue;
    out.push({ q: v.q, n: v.n, rank: w * 10 + decay(v.s, v.last, now) });
  }
  return out.sort((a, b) => b.rank - a.rank).slice(0, limit);
}

/** 某个词是否搜过（用于把引擎建议里搜过的词提前）。 */
export const wasSearched = (q) => !!data.queries[qkey(q)];

// ------------------------------------------------------------------ 网站名称
const NAMES = {
  'bilibili.com': '哔哩哔哩',
  'zhihu.com': '知乎',
  'weibo.com': '微博',
  'douban.com': '豆瓣',
  'baidu.com': '百度',
  'taobao.com': '淘宝',
  'jd.com': '京东',
  'qq.com': 'QQ',
  'mail.qq.com': 'QQ 邮箱',
  'docs.qq.com': '腾讯文档',
  'feishu.cn': '飞书',
  'xiaohongshu.com': '小红书',
  'douyin.com': '抖音',
  'github.com': 'GitHub',
  'gitee.com': 'Gitee',
  'stackoverflow.com': 'Stack Overflow',
  'google.com': 'Google',
  'mail.google.com': 'Gmail',
  'drive.google.com': 'Google 云端硬盘',
  'docs.google.com': 'Google 文档',
  'youtube.com': 'YouTube',
  'bing.com': '必应',
  'twitter.com': 'Twitter',
  'x.com': 'X',
  'reddit.com': 'Reddit',
  'wikipedia.org': '维基百科',
  'zh.wikipedia.org': '维基百科',
  'chatgpt.com': 'ChatGPT',
  'claude.ai': 'Claude',
  'figma.com': 'Figma',
  'notion.so': 'Notion',
  'developer.mozilla.org': 'MDN',
};

/** 网站标题尽量短：去掉括号与“ - 副标题”，太长时取第一段；没有标题时按域名命名。 */
export function siteName(url, title = '') {
  const key = siteKey(url);
  // 常见网站直接用简短的通用名，不受网页标题里的口号、表情影响
  if (NAMES[key]) return t(NAMES[key]);
  let s = String(title || '')
    .replace(/[（(【[].*?[)）】\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s) {
    const parts = s.split(/\s[-|–—·:：]\s|[|｜–—_：]/).map((x) => x.trim()).filter(Boolean);
    if (parts[0]?.length >= 2) s = parts[0];
    // 只有很长、又没有分隔符的标题才退而取第一个词（图标下方的名字超出部分会显示省略号）
    if (s.length > 24) {
      const first = s.split(/[-\s]/).find((x) => x.length >= 2);
      if (first) s = first;
    }
    if (s) return s;
  }
  const parent = key.split('.').slice(-2).join('.');
  if (NAMES[parent] && !key.startsWith('mail.') && !key.startsWith('docs.')) return t(NAMES[parent]);
  const label = key.split('.').slice(-2, -1)[0] || key;
  return label.charAt(0).toUpperCase() + label.slice(1);
}
