// 起始页主逻辑
import { icon } from './icons.js';
import { $, esc, debounce, snackbar, initRipple, initContextMenu, openMenu, isMenuOpen, copyText, sleep } from './ui.js';
import { loadSettings, onSettingsChanged, getSecret, updateSettings, CLOCK_THEMES, NEWS } from './store.js';
import { applyTheme, watchSystemTheme } from './theme.js';
import {
  ENGINES,
  pingEngine,
  pingStatus,
  pickEngine,
  predictEngine,
  pingEvents,
  pingLevel,
  levelText,
  latencyText,
  pingAge,
  fetchSuggestions,
  hasSuggest,
  toUrl,
  nativeState,
  nativeStateText,
} from './engines.js';
import { engineIconHtml, hydrateEngineIcons } from './favicon.js';
import { evaluate, parseCurrency, ratesNow, getRates, convert } from './calc.js';
import { isEnglish, translate } from './translate.js';
import { buildIndex, searchBookmarks, reasonText, norm } from './bookmarks.js';
import {
  getBookmarkTree,
  onBookmarksChanged,
  faviconUrl,
  openUrl,
  searchDefault,
  settingsUrl,
  storage,
  canFocusOnOpen,
  onTopSitesAccessChanged,
} from './platform.js';
import { createClock } from './clock.js';
import { setLang, translateDom, isEn, t, uiMessage } from './i18n.js';
import { nextQuote, loadCustomQuotes } from './widgets.js';
import { getWeather, formatTemp } from './weather.js';
import { loadWallpaper, onWallpaperChanged, mountWallpaper, refreshWallpaper, themeSeed } from './wallpaper.js';
import { loadHistory, onHistoryChanged, recordQuery, removeQuery, searchQueries, wasSearched, siteKey, siteName, isHiddenSite } from './history.js';
import { loadNotes, onNotesChanged } from './notes.js';
import { createPanels } from './panels.js';

const stage = $('#stage');
const hero = $('#hero');
const clockEl = $('#clock');
const dateline = $('#dateline');
const dateEl = $('#date');
const weatherEl = $('#weather');
const quoteEl = $('#quote');
const box = $('#searchbox');
const form = $('#searchForm');
const input = $('#q');
const clearBtn = $('#clearBtn');
const chip = $('#engineChip');
const list = $('#suggest');
const progress = $('#progress');
const panelsEl = $('#panels');
const tip = $('#pingTip');
const welcomeDialog = $('#welcome');

clearBtn.innerHTML = icon('close');

// boot.js 正在把这一页换成 newtab.html?focus（打开新标签页时聚焦搜索框）：这一页马上被替换，不再初始化
if (globalThis.__extHop) await new Promise(() => {});

let [S, , , , quotes] = await Promise.all([loadSettings(), loadWallpaper(), loadHistory(), loadNotes(), loadCustomQuotes()]);
// 界面语言：在渲染任何动态内容之前确定
setLang(S.language);
translateDom();
const theme = () => ({ ...S, seedColor: themeSeed(S) });
applyTheme(theme());
watchSystemTheme(theme);
mountWallpaper();
initRipple();

const enabledOrder = () => S.engineOrder.filter((id) => S.engineEnabled[id] !== false);
const welcomeOpen = () => welcomeDialog.open;
const dialogOpen = () => !!document.querySelector('dialog[open]');
const withTimeout = (p, ms) => Promise.race([Promise.resolve(p).catch(() => {}), sleep(ms)]);

// ================================================================== 时钟与布局
stage.classList.add('no-anim');
// 农历、英文自动翻译默认跟随界面语言：中文界面开启，英文界面关闭
const lunarOn = () => S.showLunar ?? !isEn();
const translateOn = () => S.translateEnabled ?? !isEn();
const clock = createClock({ timeEl: clockEl, dateEl, lunarEl: $('#lunar'), getOpts: () => ({ ...S, showLunar: lunarOn() }) });

function layout() {
  const vh = innerHeight;
  const clockH = clockEl.offsetHeight;
  const dateH = dateline.offsetHeight + parseFloat(getComputedStyle(dateline).marginTop);
  const quoteH = quoteEl.hidden ? 0 : quoteEl.offsetHeight + parseFloat(getComputedStyle(quoteEl).marginTop);
  const sbH = 56;
  const bottomGap = Math.max(32, Math.min(120, vh * 0.11));
  const sbIdle = vh - bottomGap - sbH;
  const heroIdle = Math.max(16, (sbIdle - clockH - dateH - quoteH) * 0.46);
  // 日期（一言）和搜索框之间放得下「新功能」提示（英文两行时约 60px，上下各留空隙）才显示；窗口很矮时不显示
  stage.classList.toggle('roomy', sbIdle - heroIdle - clockH - dateH - quoteH >= 96);
  const scale = vh < 640 ? 0.42 : 0.5;
  const activeTop = Math.max(16, Math.min(64, vh * 0.055));
  const sbActive = activeTop + clockH * scale + dateH + Math.max(18, vh * 0.03);
  const panelsY = sbActive + sbH + 16;
  const st = stage.style;
  st.setProperty('--hero-y-idle', `${heroIdle}px`);
  st.setProperty('--hero-y-active', `${activeTop}px`);
  st.setProperty('--clock-scale', String(scale));
  st.setProperty('--date-shift', `${clockH * (scale - 1)}px`);
  st.setProperty('--sb-y-idle', `${sbIdle}px`);
  st.setProperty('--sb-y-active', `${sbActive}px`);
  st.setProperty('--suggest-max', `${Math.max(140, vh - sbActive - sbH - 24)}px`);
  st.setProperty('--panels-y', `${panelsY}px`);
  st.setProperty('--panels-max', `${Math.max(160, vh - panelsY - 20)}px`);
}
layout();
new ResizeObserver(layout).observe(hero);
addEventListener('resize', layout);
requestAnimationFrame(() => requestAnimationFrame(() => stage.classList.remove('no-anim')));

// ================================================================== 空闲 / 搜索 两种状态
let active = false;

// 卡片等搜索框移动到位之后才出现：监听搜索框位移过渡的结束，再给 .stage 加上 .reveal。
// 过渡没有发生时（首帧、窗口很矮搜索框不需要移动等）按动画时长兜底。
let revealTimer = 0;
let revealDone = null;
function scheduleReveal() {
  cancelReveal();
  const finish = () => {
    cancelReveal();
    if (active) stage.classList.add('reveal');
  };
  const onEnd = (e) => {
    if (e.target === box && e.propertyName === 'transform') finish();
  };
  box.addEventListener('transitionend', onEnd);
  revealDone = () => box.removeEventListener('transitionend', onEnd);
  const dur = parseFloat(getComputedStyle(stage).getPropertyValue('--dur')) || 560;
  revealTimer = setTimeout(finish, dur + 120);
}
function cancelReveal() {
  clearTimeout(revealTimer);
  revealDone?.();
  revealDone = null;
}

function setActive(on) {
  if (active === on) return;
  active = on;
  stage.dataset.state = on ? 'active' : 'idle';
  stage.classList.remove('reveal');
  if (on) scheduleReveal();
  else cancelReveal();
  if (on) {
    warmUp();
    panels.renderAll();
  } else {
    hideSuggest();
    hideTip();
  }
}

// 进入搜索状态时先检测一遍连通性（超过 10 秒的结果视为过期），并建立书签索引。
// 真正决定用哪个引擎，是在按下回车的那一刻重新检测的结果。
function warmUp() {
  if (S.pingEnabled) {
    const order = enabledOrder();
    const stale = pingAge(order) > 10_000;
    for (const id of order) pingEngine(id, S.pingTimeout, { force: stale && pingStatus(id)?.status !== 'pending' });
  }
  ensureIndex();
  updateChip();
}

const inActiveArea = (el) => !!el && el instanceof Node && (box.contains(el) || panelsEl.contains(el));

/** outside：确实点在了搜索框和面板之外。 */
function maybeDeactivate(outside = false) {
  if (isMenuOpen() || welcomeOpen() || dialogOpen()) return;
  const ae = document.activeElement;
  if (inActiveArea(ae)) return;
  // 焦点落回 body 多半是面板重绘移除了获得焦点的元素（例如勾选待办），这时保持搜索状态
  if (!outside && (!ae || ae === document.body)) return;
  hideSuggest();
  if (!query()) setActive(false);
}

// ================================================================== 引擎状态：绿 / 黄 / 红，悬停才显示延迟
let override = null; // 手动指定的引擎（菜单或 Tab 键；仅本页有效）

/** 当前会使用的引擎：{ id, st, manual, level } */
function currentEngine() {
  const order = enabledOrder();
  if (!order.length) return null;
  if (override && order.includes(override)) {
    return { id: override, st: pingStatus(override), manual: true, level: S.pingEnabled ? pingLevel(pingStatus(override)) : 'off' };
  }
  override = null;
  if (!S.pingEnabled) return { id: order[0], st: null, level: 'off' };
  const p = predictEngine(order);
  const level = p.state === 'fail' ? 'bad' : p.state === 'ok' ? pingLevel(p.st) : 'pending';
  return { id: p.id, st: p.st, level, fail: p.state === 'fail' };
}

function updateChip() {
  const cur = currentEngine();
  if (!cur) {
    chip.dataset.eng = '';
    chip.innerHTML = `<span class="eng-ic none">${icon('search')}</span><span class="dot bad"></span><span class="eng-name">${t('未启用引擎')}</span>`;
    chip.setAttribute('aria-label', t('没有启用的搜索引擎'));
    return;
  }
  const e = ENGINES[cur.id];
  if (chip.dataset.eng !== cur.id) {
    // 换引擎时只替换图标，保留名称元素：新插入的元素没有过渡起点，展开名称时就不会有动画
    const icon0 = chip.dataset.eng && chip.querySelector('.eng-ic');
    if (icon0 && chip.querySelector('.eng-name')) icon0.outerHTML = engineIconHtml(cur.id);
    else chip.innerHTML = `${engineIconHtml(cur.id)}<span class="dot"></span><span class="eng-name"></span>`;
    chip.dataset.eng = cur.id;
    hydrateEngineIcons(chip);
  }
  chip.querySelector('.dot').className = `dot ${cur.level}`;
  const nameEl = chip.querySelector('.eng-name');
  nameEl.textContent = cur.fail ? t('均无法连接') : e.name;
  // 名称的实际宽度：展开 / 收起都按真实宽度过渡，两个方向的节奏一致
  nameEl.style.setProperty('--w', `${nameEl.scrollWidth}px`);
  chip.classList.toggle('manual', !!cur.manual);
  const state = S.pingEnabled && !e.native ? (cur.fail ? t('均无法连接') : levelText(cur.st)) : '';
  chip.setAttribute(
    'aria-label',
    t(state ? '搜索引擎：{name}{manual}，{state}' : '搜索引擎：{name}{manual}', { name: e.name, manual: cur.manual ? t('（手动）') : '', state }),
  );
  if (!tip.hidden) renderTip();
}

/** 切换引擎后短暂显示引擎名称 */
let nameTimer = 0;
function revealName() {
  chip.classList.add('reveal');
  clearTimeout(nameTimer);
  nameTimer = setTimeout(() => chip.classList.remove('reveal'), 1400);
}

function cycleEngine(dir) {
  const order = enabledOrder();
  if (order.length < 2) return;
  const cur = currentEngine()?.id;
  const i = Math.max(0, order.indexOf(cur));
  override = order[(i + dir + order.length) % order.length];
  hideTip();
  updateChip();
  revealName();
  refreshSuggestEngine(true);
}

function renderTip() {
  const order = enabledOrder();
  const age = pingAge(order);
  const cur = currentEngine()?.id;
  const when = !S.pingEnabled
    ? t('未开启检测')
    : !Number.isFinite(age)
      ? t('检测中')
      : age < 5000
        ? t('刚刚')
        : t('{n} 秒前', { n: Math.round(age / 1000) });
  tip.innerHTML =
    `<div class="tip-head"><span>${t('连通性')}</span><span class="when">${when}</span></div>` +
    order
      .map((id) => {
        const st = pingStatus(id);
        const lv = S.pingEnabled ? pingLevel(st) : 'unknown';
        if (ENGINES[id].native)
          return `<div class="tip-row${id === cur ? ' current' : ''}">${engineIconHtml(id, 'sm')}<span class="name">${esc(ENGINES[id].name)}</span><span class="dot none"></span><span class="ms">${
            S.pingEnabled ? esc(nativeStateText(nativeState(order))) : t('不检测')
          }</span></div>`;
        return `<div class="tip-row${id === cur ? ' current' : ''}">${engineIconHtml(id, 'sm')}<span class="name">${esc(ENGINES[id].name)}</span><span class="dot ${lv}"></span><span class="ms">${
          S.pingEnabled ? esc(latencyText(st)) : ''
        }</span></div>`;
      })
      .join('') +
    `<div class="tip-foot">${ENGINES[cur]?.native ? t('使用浏览器设置里的搜索引擎') : t('回车时重新检测')}${S.tabSwitchEngine && order.length > 1 ? t(' · Tab 切换引擎') : ''}</div>`;
  hydrateEngineIcons(tip);
  const r = chip.getBoundingClientRect();
  const tw = tip.offsetWidth;
  const th = tip.offsetHeight;
  let top = r.top - th - 12;
  if (top < 8) top = box.getBoundingClientRect().bottom + 8;
  tip.style.top = `${top}px`;
  tip.style.left = `${Math.min(Math.max(8, r.right - tw), innerWidth - tw - 8)}px`;
}

let tipTimer = 0;
function showTipSoon() {
  clearTimeout(tipTimer);
  tipTimer = setTimeout(() => {
    if (!active || isMenuOpen() || !enabledOrder().length) return;
    tip.hidden = false;
    renderTip();
    tip.classList.add('show');
  }, 260);
}
function hideTip() {
  clearTimeout(tipTimer);
  tip.classList.remove('show');
  tip.hidden = true;
}
chip.addEventListener('mouseenter', showTipSoon);
chip.addEventListener('mouseleave', hideTip);
chip.addEventListener('focus', showTipSoon);
chip.addEventListener('blur', hideTip);

pingEvents.addEventListener('update', () => {
  updateChip();
  refreshSuggestEngine();
});
// 网络变化（切换 Wi-Fi、代理、VPN）后，旧结果作废；正在搜索状态时立即重新检测
pingEvents.addEventListener('invalidate', () => {
  if (active && S.pingEnabled) for (const id of enabledOrder()) pingEngine(id, S.pingTimeout);
});

const menuTrail = (id) => {
  if (ENGINES[id]?.native)
    return `<span class="menu-trail" title="${esc(t('浏览器默认的引擎无法直接检测，其余引擎都能连通时才使用'))}"><span class="lvl">${esc(
      nativeStateText(nativeState(enabledOrder())),
    )}</span></span>`;
  const st = pingStatus(id);
  return `<span class="menu-trail"><span class="dot ${pingLevel(st)}"></span><span class="lvl">${levelText(st)}</span><span class="ms">${esc(
    latencyText(st),
  )}</span></span>`;
};

chip.addEventListener('mousedown', (e) => e.preventDefault());
chip.addEventListener('click', () => {
  hideTip();
  const order = enabledOrder();
  const after = () => {
    updateChip();
    refreshSuggestEngine(true);
    input.focus();
  };
  const m = openMenu(
    chip,
    [
      {
        label: t('自动选择'),
        icon: 'speed',
        checked: !override,
        onSelect: () => {
          override = null;
          after();
        },
      },
      '-',
      ...order.map((id) => ({
        label: ENGINES[id].name,
        lead: engineIconHtml(id, 'sm'),
        trail: S.pingEnabled ? menuTrail(id) : '',
        checked: override === id,
        onSelect: () => {
          override = id;
          after();
          revealName();
        },
      })),
      '-',
      {
        label: t('重新检测'),
        icon: 'refresh',
        onSelect: () => {
          for (const id of order) pingEngine(id, S.pingTimeout, { force: true });
          after();
        },
      },
      { label: t('管理搜索引擎'), icon: 'tune', onSelect: () => (location.href = settingsUrl('search')) },
    ],
    { under: box, className: 'engine-menu' },
  );
  hydrateEngineIcons(m);
});

// ================================================================== 书签索引
let indexPromise = null;
let indexReady = null;

function ensureIndex() {
  if (!S.bookmarksEnabled) return Promise.resolve(null);
  if (indexPromise) return indexPromise;
  const request = getBookmarkTree().then((tree) => buildIndex(tree, S.customSynonyms)).catch(() => null);
  indexPromise = request;
  request.then((idx) => {
    if (request !== indexPromise) return; // 读取期间书签或设置已变
    indexReady = idx;
    retryCompletion();
  });
  return indexPromise;
}
function refreshBookmarkIndex() {
  indexPromise = null;
  indexReady = null;
  if (model.site?.fromBookmark) {
    dropCompletion();
    onInput();
  } else if (active && query()) {
    updateBookmarks(query());
    if (!S.bookmarksEnabled) render();
  }
  if (S.bookmarksEnabled) ensureIndex();
  else if (panels.sitesAccess !== null) pendingCompletion = null;
}
onBookmarksChanged(refreshBookmarkIndex);

// ================================================================== 面板
// 面板区域可以滚动。被滚动区域截断的卡片也保持圆角：按可见部分给卡片加圆角裁切。
let clipQueued = false;
function clipPanels() {
  clipQueued = false;
  const top = panelsEl.scrollTop;
  const bottom = top + panelsEl.clientHeight;
  for (const el of panelsEl.querySelectorAll('.panel')) {
    const y = el.offsetTop;
    const cutTop = Math.max(0, Math.round(top - y));
    const cutBottom = Math.max(0, Math.round(y + el.offsetHeight - bottom));
    const r = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 28;
    el.style.clipPath = cutTop || cutBottom ? `inset(${cutTop}px 0 ${cutBottom}px 0 round ${r}px)` : '';
  }
  clipInner();
}
// 卡片里的可滚动列表（便签、待办）也一样：被列表上下边缘截断的便签、待办保持圆角
const INNER_LISTS = [
  ['.note-grid', '.note'],
  ['.todo-list', '.todo'],
];
function clipInner() {
  for (const [listSel, itemSel] of INNER_LISTS) {
    for (const list of panelsEl.querySelectorAll(listSel)) {
      const scrolls = list.scrollHeight > list.clientHeight + 1;
      const box = list.getBoundingClientRect();
      const top = box.top + list.clientTop;
      const bottom = top + list.clientHeight;
      for (const el of list.querySelectorAll(`:scope > ${itemSel}`)) {
        const r = el.getBoundingClientRect();
        const cutTop = scrolls ? Math.max(0, Math.round(top - r.top)) : 0;
        const cutBottom = scrolls ? Math.max(0, Math.round(r.bottom - bottom)) : 0;
        const partly = (cutTop || cutBottom) && cutTop < r.height && cutBottom < r.height;
        const rad = partly ? parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0 : 0;
        el.style.clipPath = partly ? `inset(${cutTop}px 0 ${cutBottom}px 0 round ${rad}px)` : '';
      }
    }
  }
}
function queueClip() {
  if (clipQueued) return;
  clipQueued = true;
  requestAnimationFrame(clipPanels);
}
// 捕获阶段也能收到卡片内列表的滚动（scroll 事件不冒泡）
panelsEl.addEventListener('scroll', queueClip, { passive: true, capture: true });
const clipRO = new ResizeObserver(queueClip);
clipRO.observe(panelsEl);
new MutationObserver(() => {
  for (const el of panelsEl.querySelectorAll('.panel, .note-grid, .note, .todo-list')) clipRO.observe(el);
  queueClip();
}).observe(panelsEl, { childList: true, subtree: true });

const panels = createPanels(panelsEl, {
  settings: () => S,
  navigate: (url, mods) => go(url, mods),
  openSettings: (section) => (location.href = settingsUrl(section)),
  refreshWeather: (force) => renderWeather(force),
  focusSearch: () => input.focus(),
  onLayout: () => {},
  onSitesReady: retryCompletion,
});

// 点面板里的按钮、图标时，焦点留在搜索框；只有输入框、便签能拿到焦点
panelsEl.addEventListener('mousedown', (e) => {
  if (e.target.closest('input, textarea, select, label, [contenteditable="true"]')) return;
  e.preventDefault();
});
panelsEl.addEventListener('focusout', () => setTimeout(() => maybeDeactivate(), 160));

// ================================================================== 建议列表
const model = { site: null, translation: null, calc: null, fx: null, history: [], bookmarks: [], queries: [], queriesEngine: null };

// ================================================================== 行内补全（像浏览器的地址栏）
// 输入网址开头的几个字母（如「b」），按常去的程度找第一个匹配的网站（「bilibili.com」），把剩下的部分补进搜索框并选中；
// 回车直接打开这个网站。继续输入会接着补全；退格、Delete、Esc 撤销补全；方向键、End 或点一下文字就接受补全。
// 要先允许读取最常访问列表。常用网站和固定网站都没匹配时，再从已启用的书签索引里找。
let completion = null; // { typed: 输入的部分, text: 补全后的整段, site }
let pendingCompletion = null; // 只记住仍在等候选的打字输入，删除、粘贴、移开光标等操作会取消
/** 输入的内容：有补全时只算用户自己打的那部分。 */
const query = () => (completion ? completion.typed : input.value).trim();
const HOST_LIKE = /^[a-z0-9][a-z0-9.-]*$/i;
// 只用于显示简写，不用它构造跳转地址。常见的两段后缀（如 co.uk、com.cn）不能单独补出来。
const COUNTRY_SUFFIX = /\.(?:ac|co|com|edu|gov|net|org)\.[a-z]{2}$/;
function matchHost(sites, prefix, bookmarks = false) {
  let shortened = null;
  const www = prefix.startsWith('www.');
  for (const site of sites) {
    const { host } = site; // 常用网站和书签索引都已去掉 www.
    if (bookmarks && (!/^https?:/i.test(site.url) || isHiddenSite(host))) continue;
    if (host.startsWith(prefix)) return { site, host };
    // 只有明确打出 www. 才匹配这个前缀，避免 w 被第一个 www 网站抢走。
    if (www && host.startsWith(prefix.slice(4)) && new URL(site.url).hostname.startsWith('www.')) return { site, host: `www.${host}` };
    if (www || shortened || !host.includes(`.${prefix}`) || /\.\d+$/.test(host)) continue;
    const root = host.split('.').slice(COUNTRY_SUFFIX.test(host) ? -3 : -2).join('.');
    // 直接匹配优先。用户自己打完整的 deepseek.com 时，不要转到 chat.deepseek.com。
    if (root.startsWith(prefix) && root !== prefix) shortened = { site, host: root };
  }
  return shortened;
}
// 中文输入法：组字时不能改搜索框里的字（会打断输入法），先在建议里列出会补全的网站；字母上屏之后（如按回车）再补进去
let composing = false;
/** 只在末尾打字时补进搜索框。组字时仅列出建议，删除、粘贴时只认完整主机名。 */
function completeSite(q, inline) {
  pendingCompletion = null;
  if (S.siteComplete === false || panels.sitesAccess === false || !HOST_LIKE.test(q)) return null;
  const canFill = inline && !composing && input.value === q && input.selectionStart === q.length && input.selectionEnd === q.length;
  const prefix = q.toLowerCase();
  let m = matchHost(panels.completionSites(), prefix);
  if (!m && panels.sitesAccess && S.bookmarksEnabled && indexReady) {
    m = matchHost(indexReady.items, prefix, true);
    if (m) m.site = { url: m.site.url, title: m.site.title, fromBookmark: true };
  }
  if (!m) {
    if (canFill && (panels.sitesAccess === null || (S.bookmarksEnabled && !indexReady))) pendingCompletion = q;
    return null;
  }
  if (composing || m.host === prefix) return m.site;
  if (!canFill) return null;
  const text = q + m.host.slice(q.length); // 保留已输入的大小写
  completion = { typed: q, text, site: m.site };
  input.value = text;
  input.setSelectionRange(q.length, text.length);
  return m.site;
}
function retryCompletion() {
  if (S.siteComplete === false || panels.sitesAccess === false) {
    pendingCompletion = null;
    if (dropCompletion() || model.site) onInput();
    return;
  }
  if (!pendingCompletion || pendingCompletion !== input.value || document.activeElement !== input || composing || completion || sel >= 0) return;
  const site = completeSite(pendingCompletion, true);
  if (!site) return;
  model.site = site;
  cancelTranslation();
  render(); // 输入的搜索词没变，不重新请求联想或检索书签
}
/** 撤销补全，回到自己打的内容。 */
function dropCompletion() {
  if (!completion) return false;
  input.value = completion.typed;
  completion = null;
  return true;
}
let items = [];
let sel = -1;
let translateCtrl = null;
let suggestCtrl = null;

function cancelTranslation() {
  runTranslate.cancel();
  translateCtrl?.abort();
  model.translation = null;
}

function onInput(inline = false) {
  pendingCompletion = null;
  const q = query();
  clearBtn.hidden = !input.value;
  stage.classList.toggle('typing', !!q);
  if (!active) setActive(true);
  sel = -1;
  if (!q) {
    cancelTranslation();
    runSuggest.cancel();
    suggestCtrl?.abort();
    Object.assign(model, { site: null, calc: null, fx: null, history: [], bookmarks: [], queries: [] });
    hideSuggest();
    return;
  }
  model.site = completion?.site || completeSite(q, inline);
  model.history = S.recordHistory ? searchQueries(q, 2) : [];
  updateBookmarks(q);
  updateCalc(q);

  // 算式和金额不再翻译
  if (translateOn() && isEnglish(q) && !toUrl(q) && !model.calc && !model.fx && !model.site) {
    const prev = model.translation;
    model.translation = { ...(prev || { text: '' }), q, state: 'loading' };
    runTranslate(q);
  } else cancelTranslation();

  if (S.suggestEnabled) runSuggest(q);
  else model.queries = [];
  render();
}

/** 计算与货币换算：算式当场算出；换算需要汇率，内存里没有时先显示“正在获取汇率”。 */
let fxWant = null;
function updateCalc(q) {
  model.calc = null;
  model.fx = null;
  fxWant = null;
  if (S.calcEnabled === false || toUrl(q)) return;
  const c = evaluate(q);
  if (c) {
    model.calc = { kind: 'math', title: `= ${c.display}`, sub: c.expr, plain: c.plain };
    return;
  }
  const req = parseCurrency(q, { target: S.currencyTarget });
  if (!req) return;
  const now = ratesNow();
  const res = now && convert(req, now);
  if (res) {
    model.fx = { ...res, state: 'done' };
    return;
  }
  model.fx = { ...req, state: 'loading' };
  fxWant = req.key;
  getRates()
    .then((fx) => {
      if (fxWant !== req.key) return;
      const r = convert(req, fx);
      model.fx = r ? { ...r, state: 'done' } : null;
    })
    .catch(() => {
      if (fxWant === req.key) model.fx = { ...req, state: 'error' };
    })
    .finally(() => {
      if (fxWant === req.key) render();
    });
}

function copyResult(v) {
  copyText(v).then((ok) => snackbar(ok ? t('已复制 {v}', { v }) : t('复制失败')));
}

async function updateBookmarks(q) {
  if (!S.bookmarksEnabled) {
    model.bookmarks = [];
    return;
  }
  const idx = await ensureIndex();
  if (query() !== q || idx !== indexReady) return;
  model.bookmarks = idx ? searchBookmarks(idx, q, 4) : [];
  render();
}

const runTranslate = debounce(async (q) => {
  translateCtrl?.abort();
  const ctrl = (translateCtrl = new AbortController());
  try {
    // 自动模式：先看谷歌通不通，通则用谷歌翻译，不通则改用必应翻译
    let googleReachable = null;
    if (S.translateProvider === 'auto') {
      googleReachable = (await pingEngine('google', S.pingTimeout)).status === 'ok';
    }
    const [key, region] = await Promise.all([getSecret('msKey'), getSecret('msRegion')]);
    const res = await translate(q, {
      provider: S.translateProvider,
      target: S.translateTarget,
      key,
      region,
      googleReachable,
      signal: ctrl.signal,
    });
    if (ctrl.signal.aborted || query() !== q || model.site) return;
    model.translation = norm(res.text) === norm(q) ? null : { q, state: 'done', ...res };
  } catch {
    if (ctrl.signal.aborted || query() !== q) return;
    model.translation = null;
  }
  render();
}, 260);

/** 联想来源：当前引擎；它不提供联想时，借用排在前面、提供联想且能连通的引擎。 */
function suggestEngine() {
  const cur = currentEngine();
  if (!cur || cur.fail) return null;
  if (hasSuggest(cur.id)) return cur.id;
  const usable = (id) => hasSuggest(id) && (!S.pingEnabled || pingStatus(id)?.status !== 'fail');
  return enabledOrder().find(usable) || ['google', 'bing', 'baidu'].find(usable) || null;
}

const runSuggest = debounce(async (q) => {
  suggestCtrl?.abort();
  const ctrl = (suggestCtrl = new AbortController());
  const engine = suggestEngine();
  if (!engine) {
    model.queries = [];
    render();
    return;
  }
  try {
    const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(3500)]);
    const all = await fetchSuggestions(engine, q, signal);
    if (query() !== q) return;
    const nq = norm(q);
    model.queries = all.filter((s) => norm(s) !== nq).slice(0, 8);
    model.queriesEngine = engine;
  } catch {
    if (ctrl.signal.aborted) return;
    model.queries = [];
  }
  render();
}, 120);

function refreshSuggestEngine(force = false) {
  const q = query();
  if (!q || !S.suggestEnabled || !active) return;
  const e = suggestEngine();
  if (force || e !== model.queriesEngine) runSuggest(q);
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function highlight(text, terms) {
  const ts = [...new Set((terms || []).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!ts.length) return esc(text);
  const re = new RegExp(ts.map(escapeRe).join('|'), 'gi');
  let out = '';
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (!m[0]) continue;
    out += `${esc(text.slice(last, m.index))}<b>${esc(m[0])}</b>`;
    last = m.index + m[0].length;
  }
  return out + esc(text.slice(last));
}

// 与常见搜索引擎一致：已输入的部分正常显示，补全的部分加粗
function highlightCompletion(s, q) {
  if (s.toLowerCase().startsWith(q.toLowerCase())) return `${esc(s.slice(0, q.length))}<b>${esc(s.slice(q.length))}</b>`;
  return esc(s);
}

const firstChar = (s) => ([...String(s).trim()][0] || '·').toUpperCase();
// 搜索“xxx 翻译”时用目标语言的说法（不随界面语言变化）
const TRANSLATE_WORD = { 'zh-CN': '翻译', 'zh-TW': '翻譯', ja: '翻訳', ko: '번역' }; // i18n-ignore
const translateQuery = (q) => `${q} ${TRANSLATE_WORD[S.translateTarget] || TRANSLATE_WORD['zh-CN']}`;

function queryRow(i, text, q, searched) {
  return (
    `<div class="s-item s-query${searched ? ' s-history' : ''}" role="option" id="s-${i}" data-i="${i}">` +
    `<span class="s-lead">${icon(searched ? 'restore' : 'search')}</span>` +
    `<span class="s-text"><span class="s-title">${highlightCompletion(text, q)}</span></span>` +
    (searched
      ? `<button type="button" class="icon-btn sm state s-trail" data-act="forget" aria-label="${t('删除这条搜索记录')}" title="${t('删除这条搜索记录')}">${icon('close')}</button>`
      : `<button type="button" class="icon-btn sm state s-trail" data-act="fill" aria-label="${t('填入搜索框')}" title="${t('填入搜索框')}">${icon('fill')}</button>`) +
    '</div>'
  );
}

function render() {
  const q = query();
  if (!q || document.activeElement !== input) {
    if (!q) hideSuggest();
    return;
  }
  items = [];
  const html = [];

  // 补全的网站排在最前：回车打开的就是它
  if (model.site) {
    const s = model.site;
    const i = items.push({ type: 'site', url: s.url, text: s.title }) - 1;
    const fav = s.icon || faviconUrl(s.url, 32);
    const lead = fav ? `<img class="s-fav" src="${esc(fav)}" alt="">` : `<span class="s-letter">${esc(firstChar(s.title || siteKey(s.url)))}</span>`;
    html.push(
      `<div class="s-item s-site" role="option" id="s-${i}" data-i="${i}">` +
        `<span class="s-lead">${lead}</span>` +
        `<span class="s-text"><span class="s-title">${esc(s.title || siteName(s.url))}</span>` +
        `<span class="s-sub"><span class="url">${esc(siteKey(s.url))}</span>${
          composing ? '' : `<span class="s-hint">${icon('open', 'xs')}${esc(t('回车打开'))}</span>` // 组字时回车是上屏
        }</span></span>` +
        `<span class="s-lead s-trail">${icon('open', 'sm')}</span>` +
        '</div>',
    );
  }

  // 计算结果、换算结果排在最前；回车或点击都是复制结果
  const c = model.calc || (model.fx?.state === 'done' ? model.fx : null);
  if (c) {
    const i = items.push({ type: 'calc', copy: c.plain }) - 1;
    html.push(
      `<div class="s-item s-calc" role="option" id="s-${i}" data-i="${i}">` +
        `<span class="s-lead">${icon(c.kind === 'math' ? 'calculate' : 'currency')}</span>` +
        `<span class="s-text"><span class="s-title">${esc(c.title)}</span><span class="s-sub">${esc(c.sub)}${
          c.stale ? ` · ${esc(t('汇率可能不是最新'))}` : ''
        }</span></span>` +
        `<button type="button" class="icon-btn sm state s-trail" data-act="copy" aria-label="${t('复制结果')}" title="${t('复制结果')}">${icon('copy')}</button>` +
        '</div>',
    );
  } else if (model.fx) {
    const failed = model.fx.state === 'error';
    html.push(
      `<div class="s-item s-calc s-note" aria-hidden="true">` +
        `<span class="s-lead">${failed ? icon('currency') : '<span class="spinner"></span>'}</span>` +
        `<span class="s-text"><span class="s-title">${esc(failed ? t('暂时无法获取汇率') : t('正在获取汇率…'))}</span></span></div>`,
    );
  }

  const tr = model.translation;
  if (tr && translateOn()) {
    const i = items.push({ type: 'translate', text: tr.text, q: tr.q }) - 1;
    const loading = tr.state === 'loading';
    html.push(
      `<div class="s-item s-translate${loading ? ' loading' : ''}" role="option" id="s-${i}" data-i="${i}">` +
        `<span class="s-lead">${loading && !tr.text ? '<span class="spinner"></span>' : icon('translate')}</span>` +
        `<span class="s-text"><span class="s-title">${tr.text ? esc(tr.text) : t('正在翻译…')}</span>` +
        `<span class="s-sub">${loading ? t('翻译中') : `${esc(tr.label)} · ${esc(tr.pair)}`}<span class="s-hint">${icon('search', 'xs')}${esc(
          t('搜索“{q}”', { q: translateQuery(tr.q) }),
        )}</span></span></span>` +
        (tr.text
          ? `<button type="button" class="icon-btn sm state s-trail" data-act="copy" aria-label="${t('复制译文')}" title="${t('复制译文')}">${icon('copy')}</button>`
          : '') +
        '</div>',
    );
  }

  // 搜过的词：排在翻译之后、其他建议之前。最多两条，同时有书签时只留一条：不能把搜索建议挤到下面去
  const shown = new Set();
  for (const h of model.history.slice(0, model.bookmarks.length ? 1 : 2)) {
    const i = items.push({ type: 'history', text: h.q }) - 1;
    shown.add(norm(h.q));
    html.push(queryRow(i, h.q, q, true));
  }

  if (model.bookmarks.length) {
    html.push(`<div class="s-head">${t('书签')}</div>`);
    for (const hit of model.bookmarks) {
      const b = hit.item;
      const i = items.push({ type: 'bookmark', url: b.url, text: b.title }) - 1;
      const fav = faviconUrl(b.url, 32);
      const lead = fav
        ? `<img class="s-fav" src="${esc(fav)}" alt="">`
        : `<span class="s-letter">${esc(firstChar(b.title))}</span>`;
      const why = reasonText(hit.reason);
      html.push(
        `<div class="s-item s-bookmark" role="option" id="s-${i}" data-i="${i}">` +
          `<span class="s-lead">${lead}</span>` +
          `<span class="s-text"><span class="s-title">${highlight(b.title, hit.terms)}</span>` +
          `<span class="s-sub">${why ? `<span class="tag">${esc(why)}</span>` : ''}<span class="url">${esc(b.host)}${
            b.folder ? ` · ${esc(b.folder)}` : ''
          }</span></span></span>` +
          `<span class="s-lead s-trail">${icon('open', 'sm')}</span>` +
          '</div>',
      );
    }
  }

  // 引擎建议：去掉已经显示过的；其中搜过的词提前
  // 已经显示了计算结果时，去掉搜索引擎给的“= 14”这类答案
  const queries = model.queries.filter((s) => !shown.has(norm(s)) && !(c && /^=\s/.test(s)));
  if (queries.length) {
    const searched = S.recordHistory ? queries.filter(wasSearched) : [];
    const ordered = [...searched, ...queries.filter((s) => !searched.includes(s))].slice(0, 6);
    html.push(`<div class="s-head">${esc(t('搜索建议 · {name}', { name: ENGINES[model.queriesEngine]?.name || '' }))}</div>`);
    for (const s of ordered) {
      const isOld = searched.includes(s);
      const i = items.push({ type: isOld ? 'history' : 'query', text: s }) - 1;
      html.push(queryRow(i, s, q, isOld));
    }
  }

  if (!html.length) {
    hideSuggest();
    return;
  }
  if (sel >= items.length) sel = -1;
  list.innerHTML = html.join('');
  list.hidden = false;
  stage.classList.add('has-suggest');
  input.setAttribute('aria-expanded', 'true');
  applySel(false);
}

function hideSuggest() {
  list.hidden = true;
  list.innerHTML = '';
  items = [];
  sel = -1;
  stage.classList.remove('has-suggest');
  input.setAttribute('aria-expanded', 'false');
  input.removeAttribute('aria-activedescendant');
}

function applySel(scroll = true) {
  for (const el of list.querySelectorAll('.s-item')) {
    el.setAttribute('aria-selected', String(Number(el.dataset.i) === sel));
  }
  if (sel >= 0) {
    input.setAttribute('aria-activedescendant', `s-${sel}`);
    if (scroll) list.querySelector(`#s-${sel}`)?.scrollIntoView({ block: 'nearest' });
  } else {
    input.removeAttribute('aria-activedescendant');
  }
}

function move(d) {
  if (list.hidden) {
    if (query()) render();
    return;
  }
  if (!items.length) return;
  sel += d;
  if (sel < -1) sel = items.length - 1;
  if (sel >= items.length) sel = -1;
  applySel();
}

function fill(text) {
  completion = null;
  input.value = text;
  input.focus();
  input.setSelectionRange(text.length, text.length);
  onInput();
}

// ================================================================== 打开与搜索
function navOpts({ meta = false, shift = false, middle = false } = {}) {
  if (middle || meta) return { newTab: true, background: true };
  if (shift) return { newTab: true, background: false };
  return { newTab: S.openInNewTab, background: false };
}

function go(url, mods) {
  openUrl(url, navOpts(mods));
}

/** 记下搜过的词（打开网站不记录：常用网站用的是浏览器自己的「最常访问」列表）。 */
async function recordSearch(q) {
  if (S.recordHistory) await recordQuery(q);
}

function activate(i, mods) {
  const it = items[i];
  if (!it) return;
  if (it.type === 'calc') copyResult(it.copy);
  else if (it.type === 'site' || it.type === 'bookmark') go(it.url, mods);
  else if (it.type === 'translate') runSearch(translateQuery(it.q), mods);
  else if (it.text) runSearch(it.text, mods);
}

let searching = false;

async function runSearch(text, mods = {}) {
  const q = text.trim();
  if (!q || searching) return;
  const direct = toUrl(q);
  if (direct) {
    go(direct, mods);
    return;
  }
  const order = enabledOrder();
  if (!order.length) {
    snackbar(t('没有启用任何搜索引擎'), { action: t('去设置'), onAction: () => (location.href = settingsUrl('search')) });
    return;
  }
  let id = override || (S.pingEnabled ? null : order[0]);
  if (!id) {
    // 按下回车的这一刻重新检测：打开标签页之后才切换了网络 / IP，也会按新线路选择
    searching = true;
    progress.hidden = false;
    hideTip();
    try {
      id = await pickEngine(order, S.pingTimeout, { fresh: true });
    } finally {
      searching = false;
      progress.hidden = true;
    }
    if (!id) {
      if (S.unreachable === 'first') {
        id = order[0];
      } else {
        const names = order.map((e) => ENGINES[e].name).join(t('、'));
        snackbar(t('{names}都无法连接，已取消本次搜索', { names }), {
          action: t('重试'),
          duration: 7000,
          onAction: () => runSearch(q, mods),
        });
        return;
      }
    }
  }
  await withTimeout(recordSearch(q), 300);
  if (!ENGINES[id].native) {
    go(ENGINES[id].searchUrl(q), mods);
    return;
  }
  try {
    await searchDefault(q, navOpts(mods));
  } catch {
    snackbar(t('无法用浏览器的默认搜索引擎搜索'), { action: t('去设置'), onAction: () => (location.href = settingsUrl('search')) });
  }
}

// ================================================================== 事件
// 打开新标签页时把光标放进搜索框（设置 › 搜索，默认关闭）。只放光标，保持空闲状态；
// 开始输入或点一下搜索框，才进入搜索状态、展开面板。
let quietFocusing = false;
// 光标是悄悄放进去的、用户还没动过：切到别的标签页或程序再回来时，浏览器会对搜索框再触发一次 focus，
// 那不是用户点了搜索框，保持空闲状态
let quiet = false;
function quietFocus() {
  if (!S.focusOnOpen || !canFocusOnOpen || active || welcomeOpen() || dialogOpen()) return;
  quietFocusing = true;
  input.focus({ preventScroll: true });
  quietFocusing = false;
  quiet = document.activeElement === input;
}

input.addEventListener('focus', () => {
  if (quietFocusing || (quiet && !active)) return;
  setActive(true);
  if (query()) render();
});
// 光标已经在搜索框里时，点一下不会再触发 focus：在这里进入搜索状态
input.addEventListener('pointerdown', () => {
  pendingCompletion = null;
  if (!active) setActive(true);
});
input.addEventListener('input', (e) => {
  completion = null;
  onInput(!e.isComposing && e.inputType === 'insertText');
});
input.addEventListener('compositionstart', () => {
  pendingCompletion = null;
  composing = true;
});
input.addEventListener('compositionend', () => {
  composing = false;
  // 上屏之后再补全（放到下一轮：有的浏览器在 compositionend 之后还会再发一次 input）
  const committed = input.value;
  setTimeout(() => {
    if (document.activeElement !== input || composing || completion || input.value !== committed) return;
    onInput(true);
  });
});
// 点一下文字（选区变了）就是接受补全：之后按整段文字联想
input.addEventListener('pointerup', () => {
  if (completion && (input.selectionStart !== completion.typed.length || input.selectionEnd !== completion.text.length)) {
    completion = null;
    onInput();
  }
});
input.addEventListener('blur', () => {
  pendingCompletion = null;
  // 离开搜索框时撤销没有确认的补全
  if (dropCompletion()) onInput();
  // 焦点在页面里移到了别处（不是整个页面失去焦点），光标就不再是悄悄放的那一下了
  setTimeout(() => {
    if (document.hasFocus() && document.activeElement !== input) quiet = false;
  });
  setTimeout(() => maybeDeactivate(), 160);
});
input.addEventListener('keydown', (e) => {
  if (e.isComposing || e.keyCode === 229) return;
  // 接下来若确实打了字，input 事件会为新的前缀重新申请补全。
  if (e.key.length > 1 && !['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key)) pendingCompletion = null;
  switch (e.key) {
    case 'ArrowDown':
      e.preventDefault();
      move(1);
      break;
    case 'ArrowUp':
      e.preventDefault();
      move(-1);
      break;
    case 'Enter': {
      e.preventDefault();
      const mods = { meta: e.metaKey || e.ctrlKey, shift: e.shiftKey };
      if (sel >= 0 && !list.hidden) activate(sel, mods);
      else if (model.site) go(model.site.url, mods); // 补全的（或正好输入了）常去网站：直接打开
      else runSearch(input.value, mods);
      break;
    }
    case 'Escape':
      e.preventDefault();
      if (dropCompletion()) {
        onInput();
        model.site = null; // 按了 Esc 就是不要这个网站
        render();
      } else if (!list.hidden && sel >= 0) {
        sel = -1;
        applySel();
      } else if (!list.hidden) {
        hideSuggest();
      } else if (input.value) {
        input.value = '';
        onInput();
      } else {
        input.blur();
        setActive(false);
      }
      break;
    case 'Tab':
      if (!e.shiftKey && sel >= 0 && (items[sel]?.type === 'query' || items[sel]?.type === 'history')) {
        e.preventDefault();
        fill(items[sel].text);
      } else if (S.tabSwitchEngine && enabledOrder().length > 1) {
        // Tab / Shift+Tab 切换搜索引擎
        e.preventDefault();
        cycleEngine(e.shiftKey ? -1 : 1);
      }
      break;
    case '/':
      // 光标是悄悄放进来的（空闲状态）：和页面别处一样，「/」只用来进入搜索状态，不输入
      if (!active && !input.value) {
        e.preventDefault();
        setActive(true);
      }
      break;
    case 'ArrowLeft':
    case 'ArrowRight':
    case 'Home':
    case 'End':
      // 移动光标就是接受补全：光标照常移动，之后按整段文字联想
      if (completion) {
        completion = null;
        queueMicrotask(onInput);
      }
      break;
    case 'Delete':
      // Shift+Delete 删除选中的搜索记录（与浏览器地址栏一致）
      if (e.shiftKey && sel >= 0 && items[sel]?.type === 'history') {
        e.preventDefault();
        forget(items[sel].text);
      }
      break;
    default:
  }
});
form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (model.site) go(model.site.url);
  else runSearch(input.value);
});
form.addEventListener('mousedown', (e) => {
  if (e.target === form || e.target.closest('.lead')) {
    e.preventDefault();
    input.focus();
    if (!active) setActive(true); // 光标本来就在搜索框里时，focus 不会再触发
  }
});
clearBtn.addEventListener('mousedown', (e) => e.preventDefault());
clearBtn.addEventListener('click', () => {
  completion = null;
  input.value = '';
  onInput();
  input.focus();
});

async function forget(text) {
  await removeQuery(text);
  const q = query();
  model.history = S.recordHistory && q ? searchQueries(q, 2) : [];
  render();
}

list.addEventListener('mousedown', (e) => e.preventDefault());
list.addEventListener('click', (e) => {
  const row = e.target.closest('.s-item');
  if (!row) return;
  const i = Number(row.dataset.i);
  const act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'copy') {
    if (items[i].type === 'calc') copyResult(items[i].copy);
    else copyText(items[i].text).then((ok) => snackbar(ok ? t('已复制译文') : t('复制失败')));
    return;
  }
  if (act === 'fill') {
    fill(items[i].text);
    return;
  }
  if (act === 'forget') {
    forget(items[i].text);
    return;
  }
  activate(i, { meta: e.metaKey || e.ctrlKey, shift: e.shiftKey });
});
list.addEventListener('auxclick', (e) => {
  const row = e.target.closest('.s-item');
  if (e.button !== 1 || !row) return;
  e.preventDefault();
  activate(Number(row.dataset.i), { middle: true });
});

document.addEventListener('pointerdown', (e) => {
  if (!active || inActiveArea(e.target) || e.target.closest('.menu, .snackbar, dialog, .ping-tip')) return;
  setTimeout(() => maybeDeactivate(true), 0);
});

// 直接打字即可开始搜索；“/”聚焦搜索框
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || e.isComposing || welcomeOpen() || dialogOpen()) return;
  const el = e.target;
  if (el instanceof Element && el.closest('input, textarea, select, [contenteditable="true"], .menu')) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === '/') {
    e.preventDefault();
    input.focus();
  } else if (e.key.length === 1 && e.key !== ' ') {
    input.focus();
  } else if (e.key === 'Escape' && active) {
    input.blur();
    setActive(false);
  }
});

// ================================================================== 手势：上滑显示卡片，下滑收起
// 触控板双指上滑 / 鼠标滚轮向下 / 触屏上滑：显示卡片（与点击搜索框相同）。
// 显示卡片时，若卡片区域已在顶部，继续下滑（滚轮向上）则收起。
// 一次手势会产生几十个 wheel 事件（含惯性），累计超过阈值才触发，触发后短暂忽略后续事件。
const GESTURE_MIN = 60;
let gesture = null; // { sum, t, fromTop }
let gestureLock = 0;

/** 从 el 到卡片区域之间，是否有元素还能继续向上滚动（例如长便签、卡片区域本身）。 */
function canScrollUp(el) {
  for (let n = el instanceof Element ? el : null; n && n !== document.body; n = n.parentElement) {
    if (n.scrollTop > 0 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return true;
    if (n === panelsEl) break;
  }
  return false;
}
const gestureBlocked = (target) =>
  welcomeOpen() ||
  dialogOpen() ||
  isMenuOpen() ||
  (target instanceof Element && !!target.closest('.pw-hours, .suggest, textarea, select'));

/** 正在卡片里输入（待办输入框、便签正文）时，不因滚动而收起。 */
const editingInPanels = () =>
  panelsEl.contains(document.activeElement) && document.activeElement.matches('input, textarea, [contenteditable="true"]');

function gestureTrigger(open) {
  gesture = null;
  gestureLock = performance.now() + 650; // 吞掉惯性滚动
  if (open) {
    setActive(true);
    input.focus({ preventScroll: true });
  } else {
    input.blur();
    hideSuggest();
    setActive(false);
  }
}

addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey || e.defaultPrevented || gestureBlocked(e.target)) return;
    const now = performance.now();
    if (now < gestureLock) return;
    const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * innerHeight : e.deltaY;
    if (!dy || Math.abs(e.deltaX) > Math.abs(dy)) return;
    // 新的一次手势：停顿超过 220ms，或方向反转
    if (!gesture || now - gesture.t > 220 || Math.sign(dy) !== Math.sign(gesture.sum)) {
      gesture = { sum: 0, fromTop: !canScrollUp(e.target) };
    }
    gesture.t = now;
    gesture.sum += dy;
    if (!active && gesture.sum > GESTURE_MIN) gestureTrigger(true);
    else if (active && gesture.fromTop && gesture.sum < -GESTURE_MIN && !query() && !editingInPanels()) gestureTrigger(false);
  },
  { passive: true },
);

let touch = null;
addEventListener(
  'touchstart',
  (e) => {
    const pt = e.touches[0];
    touch = e.touches.length === 1 && !gestureBlocked(e.target) ? { x: pt.clientX, y: pt.clientY, fromTop: !canScrollUp(e.target) } : null;
  },
  { passive: true },
);
addEventListener(
  'touchend',
  (e) => {
    const start = touch;
    touch = null;
    const pt = e.changedTouches[0];
    if (!start || !pt) return;
    const dx = pt.clientX - start.x;
    const dy = pt.clientY - start.y;
    if (Math.abs(dy) < 50 || Math.abs(dx) > Math.abs(dy)) return;
    if (!active && dy < 0) gestureTrigger(true);
    else if (active && dy > 0 && start.fromTop && !query() && !editingInPanels()) gestureTrigger(false);
  },
  { passive: true },
);

// 右键时钟可直接切换主题，其余区域提供常用入口。
initContextMenu((target) => {
  if (clockEl.contains(target)) {
    return [
      ...Object.entries(CLOCK_THEMES).map(([id, label]) => ({
        label,
        icon: S.clockTheme === id ? 'check' : 'schedule',
        checked: S.clockTheme === id,
        onSelect: () => updateSettings({ clockTheme: id }),
      })),
      '-',
      { label: '显示秒', icon: 'restore', checked: S.showSeconds, onSelect: () => updateSettings({ showSeconds: !S.showSeconds }) },
      { label: '时钟设置', icon: 'tune', onSelect: () => (location.href = settingsUrl('general')) },
    ];
  }
  return [
    { label: '搜索', icon: 'search', trail: '<kbd>/</kbd>', onSelect: () => { input.focus(); setActive(true); } },
    { label: '刷新', icon: 'refresh', onSelect: () => location.reload() },
    '-',
    { label: '时钟主题', icon: 'schedule', onSelect: () => (location.href = settingsUrl('general')) },
    { label: '壁纸与配色', icon: 'palette', onSelect: () => (location.href = settingsUrl('appearance')) },
    { label: '设置', icon: 'settings', onSelect: () => (location.href = settingsUrl()) },
  ];
});

// 点击时间打开设置（键盘：Tab 到时间后按回车或空格）
clockEl.addEventListener('click', () => (location.href = settingsUrl()));
clockEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    location.href = settingsUrl();
  }
});

// 从搜索结果返回（往返缓存恢复）时回到空闲状态
addEventListener('pageshow', (e) => {
  if (!e.persisted) return;
  completion = null;
  input.value = '';
  clearBtn.hidden = true;
  stage.classList.remove('typing');
  Object.assign(model, { site: null, translation: null, history: [], bookmarks: [], queries: [] });
  input.blur();
  setActive(false);
  quietFocus();
});

// ================================================================== 天气
async function renderWeather(force = false) {
  if (!S.weatherEnabled || !S.weatherLocation) {
    weatherEl.hidden = true;
    panels.setWeather({ status: 'idle', data: null, error: '' });
    return;
  }
  try {
    const w = await getWeather(S, { force });
    if (!w) throw new Error('no weather');
    weatherEl.innerHTML = panels.inlineWeatherHtml(w);
    weatherEl.title =
      `${w.place || ''}  ${w.now.text} ${formatTemp(w.now.temp)}\n` +
      t('体感 {feels} · 最高 {max} / 最低 {min}', { feels: formatTemp(w.now.feels), max: formatTemp(w.today?.max), min: formatTemp(w.today?.min) }) +
      (w.now.humidity != null ? t(' · 湿度 {n}%', { n: Math.round(w.now.humidity) }) : '') +
      `\n${t('天气数据：{source}', { source: w.source })}`;
    weatherEl.hidden = !S.weatherInline;
    panels.setWeather({ status: 'ready', data: w, error: '' });
  } catch (err) {
    weatherEl.hidden = true;
    panels.setWeather({ status: 'error', error: err?.code === 1 ? t('定位被拒绝，请在设置里改为搜索城市') : uiMessage(err, t('暂时无法获取天气')) });
  }
}

setInterval(renderWeather, 30 * 60e3);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  renderWeather();
  if (active) warmUp();
});

// ================================================================== 一言
function showQuote(q) {
  // 一言的出处沿用书名号（句子本身是中文）
  const from = q.who && q.from ? `${q.who}《${q.from}》` : q.from ? `《${q.from}》` : q.who; // i18n-ignore
  quoteEl.innerHTML = `${esc(q.text)}${from ? `<span class="from">— ${esc(from)}</span>` : ''}`;
  quoteEl.title = t('点击换一句');
  quoteEl.hidden = false;
}

async function renderQuote() {
  if (!S.hitokotoEnabled) {
    quoteEl.hidden = true;
    return;
  }
  try {
    const q = await nextQuote(S, quotes);
    if (q) showQuote(q);
    else quoteEl.hidden = true;
  } catch {
    quoteEl.hidden = true;
  }
}

quoteEl.addEventListener('click', async () => {
  quoteEl.classList.add('swap');
  try {
    const [q] = await Promise.all([nextQuote(S, quotes, { fresh: true }), sleep(200)]);
    if (q) showQuote(q);
  } catch {
    snackbar(t('一言暂时无法获取'));
  }
  quoteEl.classList.remove('swap');
});

// ================================================================== 设置与本地数据的变化（来自设置页、欢迎页或其他标签页）
const changed = (a, b, keys) => keys.some((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));

onSettingsChanged((next) => {
  const prev = S;
  S = next;
  // 换了界面语言：整页重新载入，所有文案按新语言渲染
  if (setLang(S.language)) return location.reload();
  if (changed(prev, S, ['themeMode', 'seedColor'])) applyTheme(theme());
  if (changed(prev, S, ['clockTheme', 'clock24h', 'showSeconds', 'showLunar'])) clock.refresh();
  if (changed(prev, S, ['weatherEnabled', 'weatherUnit', 'weatherLocation', 'weatherProvider', 'weatherInline'])) renderWeather();
  if (changed(prev, S, ['hitokotoEnabled', 'hitokotoTypes', 'hitokotoSource'])) renderQuote();
  if (changed(prev, S, ['customSynonyms', 'bookmarksEnabled'])) refreshBookmarkIndex();
  if (changed(prev, S, ['panelOrder', 'panelEnabled', 'quickSites', 'quickRows', 'notesShow', 'todoHideDone', 'weatherEnabled', 'weatherLocation']) && active) {
    panels.renderAll();
  }
  if (S.siteComplete === false && prev.siteComplete !== false) retryCompletion();
  if (changed(prev, S, ['quickAuto', 'siteComplete'])) panels.refreshSites();
  if (override && S.engineEnabled[override] === false) override = null;
  if (changed(prev, S, ['customEngines'])) chip.dataset.eng = '';
  updateChip();
  if (!S.onboarded && !welcomeOpen()) openWelcomeFlow();
  syncNews();
});

onWallpaperChanged(() => {
  applyTheme(theme());
  mountWallpaper();
});
onHistoryChanged(() => {
  if (active) panels.renderSites();
});
// 常用网站：页面打开时就取好浏览器的最常访问列表；在别的页面里给出或收回权限时重新读取
panels.refreshSites();
onTopSitesAccessChanged(() => panels.refreshSites());
onNotesChanged(() => {
  if (active) panels.renderNotes();
});
storage.onChanged((area, key, value) => {
  if (area !== 'local') return;
  if (key === 'quotes') {
    quotes = value || '';
    if (S.hitokotoEnabled && S.hitokotoSource !== 'api') renderQuote();
  } else if (key === 'secrets' && S.weatherProvider === 'qweather') {
    renderWeather(true);
  }
});

// ================================================================== 首次打开：欢迎页
async function openWelcomeFlow() {
  const { openWelcome } = await import('./welcome.js');
  openWelcome(welcomeDialog);
}

// ================================================================== 从旧版本更新：「新功能」提示
// 已经走完欢迎页、还没看过这次新功能的人（newsSeen < NEWS，见 store.js）在搜索框上方看到一条提示。
// 只在空闲时显示（聚焦搜索后藏起来，不挡面板）；点「看看」打开「新功能」（和欢迎页同一个对话框，开关就在里面），
// 看过或点 × 后不再出现（设置会同步，别的设备上也不再出现）
let newsEl = null;
function syncNews() {
  const want = S.onboarded && S.newsSeen < NEWS && !welcomeOpen();
  if (!want) {
    if (newsEl) {
      const el = newsEl;
      newsEl = null;
      el.classList.add('out');
      setTimeout(() => el.remove(), 300);
    }
    return;
  }
  if (newsEl) return;
  newsEl = document.createElement('div');
  newsEl.className = 'news-chip glass';
  newsEl.setAttribute('role', 'status');
  newsEl.innerHTML = `${icon('sparkle')}<span class="news-text">${esc(t('新功能：补全常去的网站、推荐常用网站'))}</span>
    <button type="button" class="btn text state" data-news="open">${esc(t('看看'))}</button>
    <button type="button" class="icon-btn sm state" data-news="close" aria-label="${esc(t('不再显示'))}" title="${esc(t('不再显示'))}">${icon('close')}</button>`;
  newsEl.addEventListener('click', (e) => {
    const b = e.target.closest('[data-news]');
    if (b?.dataset.news === 'open') openNews();
    else if (b) updateSettings({ newsSeen: NEWS });
  });
  stage.append(newsEl); // 放在 .stage 里：位置跟着搜索框（--sb-y-idle），聚焦搜索时一起藏起来
}
async function openNews() {
  const { openWelcome } = await import('./welcome.js');
  openWelcome(welcomeDialog, { news: true });
  syncNews(); // 对话框开着时不显示提示；看完会记下 newsSeen
}

updateChip();
renderWeather();
renderQuote();
if (!S.onboarded) openWelcomeFlow();
else quietFocus();
syncNews();
// 必应每日一图：到了新的一天再换（不阻塞首屏）
setTimeout(refreshWallpaper, 1200);
