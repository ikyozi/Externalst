// 书签索引：自动读取浏览器书签，为每条书签生成关键词与“相近的近义词”，供搜索框联想。
import { GROUPS, SITES } from './lexicon.js';
import { t } from './i18n.js';

export const norm = (s) => String(s ?? '').normalize('NFKC').toLowerCase().trim();

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh-CN', { granularity: 'word' }) : null;
const CJK = /[㐀-鿿]/;

const STOP = new Set(
  (
    'the a an of and or to in on for with at by is are be your my our you we it its this that from as how what why ' +
    'www com cn net org io html htm php asp aspx index default http https en zh us ' +
    '的 了 和 与 及 或 是 在 我 你 他 她 它 们 有 就 会 都 也 这 那 一 个 之 为 让 把 被 给 吧 呢 啊 首页 官网 官方网站 主页 登录' // i18n-ignore（检索用的停用词，不是界面文案）
  ).split(' '),
);
const QUERY_STOP = new Set('the a an of 的 了 app apps site website online 网站 在线 官网 网页版'.split(' ')); // i18n-ignore
const DROP_LABELS = new Set(
  'www m mobile wap web com cn net org io co me ai app dev so tv cc im md us uk jp hk tw edu gov info xyz top to ly gg sh fm'.split(
    ' ',
  ),
);

function words(text) {
  const nt = norm(text);
  if (!nt) return [];
  const out = [];
  if (segmenter) {
    for (const s of segmenter.segment(nt)) if (s.isWordLike) out.push(s.segment);
  } else {
    out.push(...t.split(/[^\p{L}\p{N}]+/u));
  }
  return out.filter((w) => w && w.length <= 32 && !STOP.has(w) && !/^\d+$/.test(w));
}

// “LeetCode” → leet、code；“OneDrive” → one、drive
function camelParts(text) {
  const out = [];
  for (const w of String(text || '').match(/[A-Za-z]{5,}/g) || []) {
    const parts = w.match(/[A-Z]?[a-z]+|[A-Z]+(?![a-z])/g) || [];
    if (parts.length > 1) for (const p of parts) if (p.length >= 3) out.push(p.toLowerCase());
  }
  return out.filter((w) => !STOP.has(w));
}

function hostParts(host) {
  const labels = host.split('.');
  labels.pop();
  return labels.filter((l) => l.length > 1 && !DROP_LABELS.has(l) && !/^\d+$/.test(l));
}

function pathParts(path) {
  return path
    .split('/')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => norm(decodeURIComponentSafe(s)))
    .filter((s) => /^[a-z][a-z-]{2,23}$/.test(s) && !STOP.has(s));
}

function decodeURIComponentSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function siteTags(host, path) {
  const h = host.replace(/^www\d?\./, '');
  const first = (path.split('/').filter(Boolean)[0] || '').toLowerCase();
  const labels = h.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const suffix = labels.slice(i).join('.');
    if (first && SITES[`${suffix}/${first}`]) return SITES[`${suffix}/${first}`];
    if (SITES[suffix]) return SITES[suffix];
  }
  return [];
}

export function parseCustomSynonyms(text) {
  return String(text || '')
    .split(/\n+/)
    .map((line) => [...new Set(line.split(/[,，、;；|\s]+/).map(norm).filter(Boolean))])
    .filter((g) => g.length >= 2);
}

const BUILTIN = GROUPS.map((g) => g.map(norm));

function makeContext(customText) {
  const groups = [...BUILTIN, ...parseCustomSynonyms(customText)];
  const termGroups = new Map();
  groups.forEach((g, gi) =>
    g.forEach((w) => {
      if (!termGroups.has(w)) termGroups.set(w, []);
      termGroups.get(w).push(gi);
    }),
  );
  const cjkWords = [...termGroups.keys()].filter((w) => CJK.test(w) && w.length >= 2);
  return { groups, termGroups, cjkWords };
}

function makeItem(node, folders, ctx) {
  let u;
  try {
    u = new URL(node.url);
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase().replace(/^www\d?\./, '');
  const title = (node.title || '').trim() || host;
  const tTitle = norm(title);
  const tFolder = norm(folders.join(' '));
  const direct = new Set([
    ...words(title),
    ...camelParts(title),
    ...hostParts(host),
    ...pathParts(u.pathname),
    ...folders.flatMap((f) => [norm(f), ...words(f)]),
  ]);
  const hay = `${tTitle} ${tFolder}`;
  for (const w of ctx.cjkWords) if (hay.includes(w)) direct.add(w);

  const tags = new Set(siteTags(host, u.pathname).map(norm));
  const syn = new Map();
  for (const term of [...direct, ...tags]) {
    const gis = ctx.termGroups.get(term);
    if (!gis) continue;
    for (const gi of gis) {
      for (const w of ctx.groups[gi]) {
        if (!direct.has(w) && !tags.has(w) && !syn.has(w)) syn.set(w, term);
      }
    }
  }
  return {
    id: node.id,
    title,
    url: node.url,
    host,
    labels: host.split('.').slice(0, -1).filter((l) => l && !DROP_LABELS.has(l)),
    folder: folders.join(' / '),
    tTitle,
    tFolder,
    tUrl: norm(host + u.pathname + u.search),
    direct,
    tags,
    syn,
  };
}

/** 由 chrome.bookmarks.getTree() 的结果建立索引。 */
export function buildIndex(tree, customText = '') {
  const ctx = makeContext(customText);
  const items = [];
  const seen = new Set();
  const walk = (node, folders, depth) => {
    if (node.url) {
      if (!/^(https?|ftp|file):/i.test(node.url) || seen.has(node.url)) return;
      const item = makeItem(node, folders, ctx);
      if (item) {
        seen.add(node.url);
        items.push(item);
      }
      return;
    }
    // 根节点和“书签栏 / 其他书签 / 移动设备书签”这一层的名字没有含义，不计入
    const next = depth >= 2 && node.title ? [...folders, node.title] : folders;
    for (const child of node.children || []) walk(child, next, depth + 1);
  };
  for (const root of tree || []) walk(root, [], 0);
  const synonyms = items.reduce((n, it) => n + it.syn.size + it.tags.size, 0);
  const { vocab, vocabMax } = buildVocab(ctx, items);
  return { items, vocab, vocabMax, stats: { count: items.length, synonyms }, builtAt: Date.now() };
}

// 中文词表（近义词库 + 站点标签 + 书签自身的词），用来把“前端文档”切成“前端 / 文档”。
// 浏览器自带的分词会把不少词切成单字（文档 → 文 / 档），所以先按词表做最长匹配。
function buildVocab(ctx, items) {
  const vocab = new Set(ctx.cjkWords);
  const add = (w) => {
    if (CJK.test(w) && w.length >= 2 && w.length <= 8) vocab.add(w);
  };
  for (const tags of Object.values(SITES)) for (const tag of tags) add(norm(tag));
  for (const it of items) for (const w of [...it.direct, ...it.tags]) add(w);
  let vocabMax = 2;
  for (const w of vocab) vocabMax = Math.max(vocabMax, Math.min(w.length, 8));
  return { vocab, vocabMax };
}

// ------------------------------------------------------------------ 检索
function variants(w) {
  if (!/^[a-z]{4,}$/.test(w)) return [];
  const v = [];
  if (w.endsWith('ies')) v.push(`${w.slice(0, -3)}y`);
  if (w.endsWith('es')) v.push(w.slice(0, -2));
  if (w.endsWith('s')) v.push(w.slice(0, -1));
  if (w.endsWith('ing')) v.push(w.slice(0, -3));
  v.push(`${w}s`);
  return v;
}

// 编辑距离 ≤ 1（含相邻字母互换）
function within1(a, b) {
  if (a === b) return true;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  let i = 0;
  while (i < la && i < lb && a[i] === b[i]) i++;
  if (la === lb) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

const ASCII = /^[\x20-\x7e]+$/;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// 英文按词首匹配（避免 “ai” 命中 “gmail”），中文按子串匹配
function textHas(text, term) {
  if (!ASCII.test(term)) return text.includes(term);
  return new RegExp(`(^|[^a-z0-9])${escapeRe(term)}`).test(text);
}

function hostHas(b, term) {
  if (term.length < 2) return false;
  return b.labels.some((l) => l.startsWith(term));
}

function matchTerm(b, term, isLast) {
  if (textHas(b.tTitle, term)) return { score: 60 };
  if (hostHas(b, term)) return { score: 50 };
  if (textHas(b.tFolder, term)) return { score: 40, reason: { kind: 'folder' } };
  if (term.length < 2) return null;
  if (b.tags.has(term)) return { score: 45, reason: { kind: 'tag', term: term } };
  if (b.syn.has(term)) return { score: 38, reason: { kind: 'syn', term: term, via: b.syn.get(term) } };
  for (const v of variants(term)) {
    if (b.direct.has(v)) return { score: 42 };
    if (b.tags.has(v)) return { score: 40, reason: { kind: 'tag', term: v } };
    if (b.syn.has(v)) return { score: 34, reason: { kind: 'syn', term: v, via: b.syn.get(v) } };
  }
  if (isLast) {
    for (const w of b.direct) if (w.startsWith(term)) return { score: 32 };
    for (const w of b.tags) if (w.startsWith(term)) return { score: 28, reason: { kind: 'tag', term: w } };
    for (const [w, via] of b.syn) if (w.startsWith(term)) return { score: 24, reason: { kind: 'syn', term: w, via } };
  }
  if (term.length >= 4 && /^[a-z]+$/.test(term)) {
    for (const w of b.direct) {
      if (w.length >= 4 && within1(w, term)) return { score: 20, reason: { kind: 'fuzzy', term: w } };
    }
  }
  return null;
}

// 按空格切成若干“块”；每块先整体匹配（“人工智能”“番剧”这类词典外的词不会被切碎），不行再分词匹配
const CJK_RUN = /[\u3400-\u9fff\uf900-\ufaff]+|[^\s\u3400-\u9fff\uf900-\ufaff]+/g;
const icuWords = (text) =>
  segmenter ? [...segmenter.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment) : [text];

// 组合词里的泛称：“设计工具”“免费视频”里真正有区分度的是“设计”“视频”
const SOFT = new Set('工具 软件 平台 网站 官网 在线 免费 入口 网址 链接 主页 首页 官方 推荐 大全 客户端 网页版 app'.split(' ')); // i18n-ignore

/**
 * 把一个不含空格的块切成若干词，例如“前端文档”→ 前端 / 文档、“b站视频”→ b站 / 视频。
 * 先按词表做正向最长匹配，词表里没有的部分再交给浏览器分词；
 * 只剩泛称或单字时才保留它们，避免“写代码”“看视频”因为一个“写”“看”而匹配不到。
 */
function splitChunk(text, index) {
  if (ASCII.test(text)) return [];
  const vocab = index?.vocab;
  const max = index?.vocabMax || 8;
  const segs = [];
  const pushRest = (rest) => {
    for (const run of rest.match(CJK_RUN) || []) {
      if (CJK.test(run)) segs.push(...(run.length > 1 ? icuWords(run) : [run]));
      else if (/[\p{L}\p{N}]/u.test(run)) segs.push(run);
    }
  };
  let rest = '';
  for (let i = 0; i < text.length; ) {
    let hit = '';
    // 以字母开头的词（如“b站”）只在词首匹配，避免从“club站”里切出“b站”
    const boundary = i === 0 || !/[a-z0-9]/.test(text[i - 1]);
    for (let len = Math.min(max, text.length - i); vocab && len >= 2 && !hit; len--) {
      const w = text.slice(i, i + len);
      if (vocab.has(w) && (boundary || !/^[a-z0-9]/.test(w))) hit = w;
    }
    if (hit) {
      pushRest(rest);
      rest = '';
      segs.push(hit);
      i += hit.length;
    } else {
      rest += text[i++];
    }
  }
  pushRest(rest);
  let clean = segs.filter((w) => w && !QUERY_STOP.has(w) && !STOP.has(w));
  const strong = clean.filter((w) => !SOFT.has(w) && !(CJK.test(w) && w.length === 1));
  if (strong.length) clean = strong;
  return clean.length === 1 && clean[0] === text ? [] : clean;
}

function queryChunks(q, index) {
  const chunks = [...new Set(q.split(/\s+/).filter((w) => w && !QUERY_STOP.has(w)))];
  return (chunks.length ? chunks : [q]).map((text) => ({ text, segs: splitChunk(text, index) }));
}

function matchChunk(b, chunk, isLast) {
  const m = matchTerm(b, chunk.text, isLast);
  if (m || !chunk.segs.length) return m;
  let total = 0;
  let reason = null;
  for (let i = 0; i < chunk.segs.length; i++) {
    const mm = matchTerm(b, chunk.segs[i], isLast && i === chunk.segs.length - 1);
    if (!mm) return null;
    total += mm.score;
    reason ||= mm.reason || null;
  }
  return { score: (total / chunk.segs.length) * 0.9, reason };
}

function scoreItem(b, q, chunks) {
  const ascii = ASCII.test(q);
  let score = 0;
  if (b.tTitle === q) score = 100;
  else if (b.tTitle.startsWith(q)) score = 88;
  else if (textHas(b.tTitle, q)) score = 72;
  if (b.host.startsWith(q)) score = Math.max(score, 80);
  else if (hostHas(b, q)) score = Math.max(score, 66);
  else if ((!ascii || q.length >= 4) && b.tUrl.includes(q)) score = Math.max(score, 46);
  if (score) return { item: b, score, reason: null, terms: [q] };

  let total = 0;
  let reason = null;
  for (let i = 0; i < chunks.length; i++) {
    const m = matchChunk(b, chunks[i], i === chunks.length - 1);
    if (!m) return null;
    total += m.score;
    reason ||= m.reason || null;
  }
  return { item: b, score: total / chunks.length, reason, terms: chunks.flatMap((c) => [c.text, ...c.segs]) };
}

export function searchBookmarks(index, query, limit = 4) {
  const q = norm(query);
  if (!q || !index?.items?.length) return [];
  const terms = queryChunks(q, index);
  const hits = [];
  for (const b of index.items) {
    const r = scoreItem(b, q, terms);
    if (r) hits.push(r);
  }
  hits.sort((a, b) => b.score - a.score || a.item.title.length - b.item.title.length);
  return hits.slice(0, limit);
}

/** 匹配原因的简短说明，例如“近义 · 视频”。 */
export function reasonText(reason) {
  if (!reason) return '';
  if (reason.kind === 'syn') return t('近义 · {word}', { word: reason.via });
  if (reason.kind === 'tag') return t('相关 · {word}', { word: reason.term });
  if (reason.kind === 'fuzzy') return t('相似 · {word}', { word: reason.term });
  return '';
}
