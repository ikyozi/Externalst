// 搜索框下方的面板：常用网站、天气、待办与便签。只在聚焦搜索框且还没输入内容时出现。
// 三个面板是否显示、先后顺序都由设置决定；天气与待办相邻时在宽屏上并排。
import { icon, weatherArt, weatherIcon } from './icons.js';
import { t, lang, isEn } from './i18n.js';
import { esc, snackbar, openMenu, isMenuOpen, copyText, debounce } from './ui.js';
import { realFavicon } from './favicon.js';
import { updateSettings } from './store.js';
import { hideSite, unhideSite, isHiddenSite, siteKey, siteName } from './history.js';
import { browserTopSites, hasTopSitesAccess, requestTopSitesAccess, releaseTopSitesAccess } from './platform.js';
import { formatTemp, windDirText } from './weather.js';
import {
  notesData,
  sortedTodos,
  addTodo,
  toggleTodo,
  editTodo,
  removeTodo,
  clearDone,
  restoreTodo,
  addNote,
  editNote,
  removeNote,
  restoreNote,
  removeNotes,
  restoreNotes,
  NOTE_COLORS,
  noteHtmlOf,
} from './notes.js';

export const PANEL_IDS = ['sites', 'weather', 'notes'];

// 「根据浏览记录推荐」和「补全常去的网站」用的是同一份浏览器的最常访问列表（同一个权限）：
// 打开其中一个、另一个还关着时，提议一起打开
const PARTNER = {
  quickAuto: ['siteComplete', '「补全常去的网站」也用这份最常访问列表，要一起打开吗？'],
  siteComplete: ['quickAuto', '「根据浏览记录推荐」也用这份最常访问列表，要一起打开吗？'],
};
export function offerPartner(s, key) {
  const [other, text] = PARTNER[key] || [];
  if (!other || s[other]) return;
  snackbar(text, { action: t('一起打开'), duration: 8000, onAction: () => updateSettings({ [other]: true }) });
}
export const PANEL_NAMES = { sites: '常用网站', weather: '天气', notes: '待办与便签' };
// 常用网站的图标：每行放几个取决于卡片的宽度（和 .tiles 的网格一样算），显示几行在设置里选（默认一行）
const TILE_MIN = 78;
const TILE_GAP = 2;
const TILES_PAD = 20;

// ================================================================== 网站图标
const firstChar = (s) => ([...String(s).trim()][0] || '·').toUpperCase();

/** 圆形图标：先显示首字母，确认有真实图标后再换成图标。iconSrc：浏览器直接给的图标（Firefox 的最常访问列表）。 */
export function avatarHtml(url, title, iconSrc = '') {
  const given = iconSrc ? ` data-icon="${esc(iconSrc)}"` : '';
  return `<span class="avatar" data-fav="${esc(url)}"${given}><span class="avatar-letter">${esc(firstChar(title || siteKey(url)))}</span></span>`;
}

export function hydrateAvatars(root) {
  for (const el of root.querySelectorAll('.avatar[data-fav]:not([data-done])')) {
    el.dataset.done = '1';
    (el.dataset.icon ? Promise.resolve(el.dataset.icon) : realFavicon(el.dataset.fav)).then((src) => {
      if (!src) return;
      const img = document.createElement('img');
      img.alt = '';
      img.src = src;
      img.onload = () => el.classList.add('has-img');
      el.append(img);
    });
  }
}

// ================================================================== 添加 / 编辑网站
export function normalizeSiteUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    return /^https?:$/.test(u.protocol) && u.hostname.includes('.') ? u.href : '';
  } catch {
    return '';
  }
}

/** 返回 Promise<{ title, url } | null> */
export function openSiteDialog({ title = '', url = '', heading = t('添加网站') } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'md-dialog site-dialog';
    dlg.innerHTML = `<form method="dialog" class="sd">
      <h2 class="sd-title">${esc(heading)}</h2>
      <div class="field"><label for="sdUrl">${t('网址')}</label>${icon('link')}<input id="sdUrl" name="url" type="text" autocomplete="off" spellcheck="false" placeholder="${t('例如 github.com')}" value="${esc(url)}" required></div>
      <div class="field"><label for="sdTitle">${t('名称（可选）')}</label>${icon('edit')}<input id="sdTitle" name="title" type="text" autocomplete="off" maxlength="40" placeholder="${t('留空则自动命名')}" value="${esc(title)}"></div>
      <p class="sd-error" hidden></p>
      <div class="sd-actions"><button type="button" class="btn text state" value="cancel">${t('取消')}</button><button type="submit" class="btn filled state" value="ok">${t('保存')}</button></div>
    </form>`;
    document.body.append(dlg);
    const form = dlg.querySelector('form');
    const err = dlg.querySelector('.sd-error');
    let result = null;
    form.addEventListener('submit', (e) => {
      const u = normalizeSiteUrl(form.url.value);
      if (!u) {
        e.preventDefault();
        err.textContent = t('请输入有效的网址');
        err.hidden = false;
        form.url.focus();
        return;
      }
      result = { url: u, title: form.title.value.trim() || siteName(u) };
    });
    dlg.querySelector('[value="cancel"]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(result);
    });
    dlg.showModal();
    form.url.focus();
    form.url.select();
  });
}

// ================================================================== 面板
/**
 * ctx = {
 *   settings: () => S,
 *   navigate(url, mods, title),       // 打开网站（会记录访问）
 *   openSettings(section),
 *   onLayout(),                        // 面板高度变化
 * }
 */
// ================================================================== 便签的排版工具
const FORMATS = [
  ['bold', 'bold', '加粗 (⌘/Ctrl+B)'],
  ['italic', 'italic', '斜体 (⌘/Ctrl+I)'],
  ['underline', 'underline', '下划线 (⌘/Ctrl+U)'],
  ['strikeThrough', 'strike', '删除线'],
  ['heading', 'heading', '标题'],
  ['insertUnorderedList', 'bullets', '项目符号列表'],
  ['insertOrderedList', 'numbers', '编号列表'],
  ['removeFormat', 'clearFormat', '清除格式'],
];

function formatBar(size) {
  return `<div class="fmt-bar${size ? ` ${size}` : ''}" role="toolbar" aria-label="${t('文字格式')}">${FORMATS.map(
    ([cmd, ic, label]) => `<button type="button" class="icon-btn ${size || ''} state" data-act="fmt" data-cmd="${cmd}" aria-label="${t(label)}" title="${t(label)}">${icon(ic)}</button>`,
  ).join('')}</div>`;
}

function applyFormat(cmd, body) {
  if (!body) return;
  if (document.activeElement !== body) {
    body.focus();
    placeCaretAtEnd(body);
  }
  if (cmd === 'heading') {
    const block = document.queryCommandValue('formatBlock').toLowerCase();
    document.execCommand('formatBlock', false, block === 'h3' ? 'div' : 'h3');
  } else if (cmd === 'removeFormat') {
    document.execCommand('removeFormat');
    document.execCommand('formatBlock', false, 'div');
  } else {
    document.execCommand(cmd);
  }
  body.dispatchEvent(new Event('input', { bubbles: true }));
}

function placeCaretAtEnd(el) {
  const r = document.createRange();
  r.selectNodeContents(el);
  r.collapse(false);
  const sel = getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}

/** 粘贴时只保留纯文本，避免带进网页的字体、颜色和链接。 */
function pastePlain(e) {
  if (!e.target.closest?.('.note-body')) return;
  e.preventDefault();
  const text = e.clipboardData?.getData('text/plain') || '';
  document.execCommand('insertText', false, text);
}

const colorDots = (current) =>
  NOTE_COLORS.map(
    (c) => `<button type="button" class="swatch-dot c-${c}${c === (current || 'plain') ? ' on' : ''}" data-act="note-color" data-color="${c}" aria-label="${t('颜色')}"></button>`,
  ).join('');

const hm = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
/** 今天 14:10 / 昨天 09:30 / 12月3日 / 2025年12月3日（英文：Today 14:10 / Dec 3 / Dec 3, 2025） */
function noteTime(ts) {
  const d = new Date(ts);
  const now = new Date();
  const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86400000);
  if (diff === 0) return t('今天 {time}', { time: hm.format(d) });
  if (diff === 1) return t('昨天 {time}', { time: hm.format(d) });
  const sameYear = d.getFullYear() === now.getFullYear();
  return new Intl.DateTimeFormat(lang(), { year: sameYear ? undefined : 'numeric', month: isEn() ? 'short' : 'long', day: 'numeric' }).format(d);
}

// ------------------------------------------------------------------ 动画
const EASE = 'cubic-bezier(0.2, 0, 0, 1)'; // MD3 emphasized
const EASE_DECEL = 'cubic-bezier(0.05, 0.7, 0.1, 1)';
const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const heightAnims = new WeakMap();

/**
 * 替换卡片内容（mutate），卡片高度从原来的值平滑过渡到新值，新内容依次淡入。
 * 高度动画会影响布局，下方的卡片随之平滑移动。连续触发时从当前的中间高度接着过渡。
 * enter(el) 返回需要淡入的元素；dx 不为 0 时新内容从左右滑入（切换标签页），否则轻微上移。
 */
function morph(el, mutate, { enter = (e) => [...e.children], dx = 0, stagger = 0 } = {}) {
  const h0 = el.getBoundingClientRect().height;
  heightAnims.get(el)?.cancel();
  mutate();
  if (reduceMotion() || !el.isConnected) return;
  const h1 = el.getBoundingClientRect().height;
  if (Math.abs(h1 - h0) > 1) {
    const a = el.animate(
      [
        { height: `${h0}px`, overflow: 'clip' },
        { height: `${h1}px`, overflow: 'clip' },
      ],
      { duration: 380, easing: EASE },
    );
    heightAnims.set(el, a);
  }
  enter(el).forEach((node, i) =>
    node.animate([{ opacity: 0, transform: dx ? `translateX(${dx}px)` : 'translateY(8px)' }, { opacity: 1, transform: 'none' }], {
      duration: 320,
      delay: 60 + i * stagger,
      easing: EASE_DECEL,
      fill: 'backwards',
    }),
  );
}

/** 分段标签：选中背景从原来的标签滑到新标签（按钮自身裁剪溢出，所以用一块临时的背景在外层移动）。 */
function slidePill(tabs, from) {
  const cur = tabs?.querySelector('[aria-selected="true"]');
  if (!cur || !from || reduceMotion()) return;
  const r = cur.getBoundingClientRect();
  const box = tabs.getBoundingClientRect();
  if (!r.width || Math.abs(from.left - r.left) < 1) return;
  const pill = document.createElement('span');
  pill.className = 'seg-pill';
  pill.style.cssText = `left:${r.left - box.left}px;top:${r.top - box.top}px;width:${r.width}px;height:${r.height}px`;
  tabs.prepend(pill);
  cur.classList.add('pill-moving');
  pill
    .animate([{ transform: `translateX(${from.left - r.left}px)`, width: `${from.width}px` }, { transform: 'none', width: `${r.width}px` }], {
      duration: 340,
      easing: EASE,
    })
    .finished.catch(() => {})
    .finally(() => {
      // 换回按钮自身的选中背景时不要再淡入一次
      cur.style.transition = 'none';
      cur.classList.remove('pill-moving');
      pill.remove();
      cur.getBoundingClientRect();
      cur.style.transition = '';
    });
}

export function createPanels(root, ctx) {
  const els = {};
  for (const id of PANEL_IDS) {
    const el = document.createElement('section');
    el.className = `panel glass panel-${id}`;
    el.dataset.panel = id;
    el.setAttribute('aria-label', t(PANEL_NAMES[id]));
    els[id] = el;
  }
  let weatherState = { status: 'idle', data: null, error: '' };
  let wxOpen = false; // 天气卡片默认折叠，点击后展开
  let notesTab = 'todo';
  let noteSelect = null; // 批量选择便签：null 表示未在选择；否则是已选便签 id 的 Set
  let lastPicked = null; // Shift 点击时，从上一次点选的便签选到这一张

  const S = () => ctx.settings();

  // ---------------------------------------------------------------- 常用网站
  // 固定的网站排在前面；「根据浏览记录推荐」打开时，后面接浏览器自己的「最常访问」列表（需要 topSites 权限）。
  // 列表在页面打开时就取好（sites.access 为 null 表示还没取到），面板出现时不用等。
  const sites = { access: null, list: [] };
  let sitesGen = 0;
  async function loadSites() {
    const gen = ++sitesGen;
    const access = S().quickAuto || S().siteComplete ? await hasTopSitesAccess() : false;
    const list = access ? await browserTopSites() : [];
    if (gen !== sitesGen) return; // 期间又开始了一次读取，以后面那次为准
    Object.assign(sites, { access, list });
    // topSites 是异步读取的；搜索框可能已经有输入，通知它重新尝试一次补全。
    ctx.onSitesReady?.();
  }
  /** 重新读取权限和列表；面板正显示着就重新排版。 */
  async function refreshSites() {
    await loadSites();
    if (root.contains(els.sites) || sitesVisible()) {
      arrange();
      if (root.contains(els.sites)) renderSites();
      ctx.onLayout?.();
    }
  }
  const wantsAuto = () => !!S().quickAuto;
  const needsAccess = () => wantsAuto() && sites.access === false;

  /** 最多放几个图标（含「添加」）：每行几个 × 几行。卡片还没排版时按一行 8 个算。 */
  function capacity() {
    const w = els.sites.clientWidth;
    const perRow = w > 0 ? Math.max(1, Math.floor((w - TILES_PAD + TILE_GAP) / (TILE_MIN + TILE_GAP))) : 8;
    return perRow * Math.max(1, S().quickRows || 1);
  }
  function siteTiles(cap = capacity()) {
    const s = S();
    const pinned = (s.quickSites || []).map((x) => ({ ...x, key: siteKey(x.url), pinned: true }));
    const taken = new Set(pinned.map((x) => x.key));
    const auto = [];
    if (wantsAuto() && sites.access) {
      for (const x of sites.list) {
        const key = siteKey(x.url);
        if (!key || taken.has(key) || isHiddenSite(key)) continue;
        taken.add(key);
        auto.push({ url: x.url, title: siteName(x.url, x.title), key, icon: x.icon, pinned: false });
      }
    }
    return [...pinned, ...auto].slice(0, cap);
  }

  function sitesVisible() {
    if ((S().quickSites || []).length > 0) return true;
    if (!wantsAuto()) return false;
    // 有权限但列表还是空的（新的浏览器配置）：也显示，说一句为什么是空的
    return needsAccess() || sites.access === true;
  }

  /** 开启推荐：先向浏览器要权限（必须在点击里直接调用），给了才打开。 */
  function enableAuto() {
    return requestTopSitesAccess().then(async (granted) => {
      if (!granted) {
        snackbar(t('没有得到授权，常用网站只显示你固定的网站'));
        await updateSettings({ quickAuto: false });
        return;
      }
      if (!S().quickAuto) await updateSettings({ quickAuto: true });
      await refreshSites();
      offerPartner(S(), 'quickAuto');
    });
  }
  async function disableAuto() {
    await updateSettings({ quickAuto: false });
    if (!S().siteComplete) await releaseTopSitesAccess(); // 补全还开着时，它还要用这份列表
    await refreshSites();
  }

  let shownCap = 0;
  function renderSites() {
    const cap = (shownCap = capacity());
    const tiles = siteTiles(cap);
    const el = els.sites;
    const add =
      tiles.length < cap
        ? `<button type="button" class="tile tile-add state" data-act="site-add" title="${t('添加网站')}"><span class="avatar">${icon('add')}</span><span class="tile-label">${t('添加')}</span></button>`
        : '';
    // 想要推荐、但还没有权限（例如从旧版本升级上来）：在这里问一次
    const ask = needsAccess()
      ? `<div class="sites-ask">${icon('restore')}<span class="sites-ask-text"><b>${t('推荐你最常访问的网站')}</b><span>${t(
          '需要允许读取浏览器的「最常访问的网站」列表，只在本机使用',
        )}</span></span>
        <button type="button" class="btn text state" data-act="sites-skip">${t('不用了')}</button>
        <button type="button" class="btn tonal state" data-act="sites-grant">${t('允许')}</button></div>`
      : '';
    const empty =
      !tiles.length && wantsAuto() && sites.access
        ? `<p class="sites-empty">${t('浏览器的「最常访问」列表还是空的。多去几次常用的网站，它们就会出现在这里')}</p>`
        : '';
    el.innerHTML = `<header class="panel-head"><h3>${icon('apps', 'sm')}${t('常用网站')}</h3>
        <button type="button" class="icon-btn sm state" data-act="sites-menu" aria-label="${t('常用网站选项')}" title="${t('选项')}">${icon('more')}</button></header>
      ${ask}${empty}<div class="tiles">${tiles
        .map(
          (site, i) => `<a class="tile state" href="${esc(site.url)}" data-i="${i}" title="${esc(site.title)}\n${esc(site.key)}">
          ${avatarHtml(site.url, site.title, site.icon)}<span class="tile-label">${esc(site.title)}</span>
          <span class="tile-more icon-btn sm state" role="button" tabindex="-1" data-act="tile-menu" aria-label="${esc(t('编辑 {name}', { name: site.title }))}">${icon('more')}</span>
        </a>`,
        )
        .join('')}${add}</div>`;
    el._tiles = tiles;
    hydrateAvatars(el);
  }

  async function savePinned(list) {
    await updateSettings({ quickSites: list.slice(0, 24) });
  }

  function tileMenu(anchor, point = null) {
    const tile = anchor.closest('a.tile');
    const site = els.sites._tiles[Number(tile.dataset.i)];
    const pinned = [...(S().quickSites || [])];
    const links = point ? [
      { label: '在新标签页打开', icon: 'open', onSelect: () => ctx.navigate(site.url, { middle: true }, site.title) },
      { label: '复制链接地址', icon: 'link', onSelect: () => copyText(site.url) },
      '-',
    ] : [];
    openMenu(
      anchor,
      [
        ...links,
        site.pinned
          ? { label: t('取消固定'), icon: 'pin', onSelect: () => savePinned(pinned.filter((x) => siteKey(x.url) !== site.key)) }
          : { label: t('固定到这里'), icon: 'pin', onSelect: () => savePinned([...pinned, { url: site.url, title: site.title }]) },
        {
          label: t('编辑'),
          icon: 'edit',
          onSelect: async () => {
            const r = await openSiteDialog({ title: site.title, url: site.url, heading: t('编辑网站') });
            if (!r) return;
            const next = pinned.filter((x) => siteKey(x.url) !== site.key);
            const at = pinned.findIndex((x) => siteKey(x.url) === site.key);
            next.splice(at < 0 ? next.length : at, 0, r);
            await savePinned(next);
          },
        },
        {
          label: site.pinned ? t('移除') : t('不再推荐'),
          icon: 'delete',
          onSelect: async () => {
            if (site.pinned) await savePinned(pinned.filter((x) => siteKey(x.url) !== site.key));
            else await hideSite(site.key);
            renderSites();
            snackbar(site.pinned ? t('已移除“{name}”', { name: site.title }) : t('不再推荐“{name}”', { name: site.title }), {
              action: t('撤销'),
              onAction: () => (site.pinned ? savePinned(pinned) : unhideSite(site.key)),
            });
          },
        },
      ],
      { point },
    );
  }

  els.sites.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    const tiles = els.sites._tiles || [];
    if (act === 'tile-menu') {
      e.preventDefault();
      e.stopPropagation();
      tileMenu(e.target.closest('[data-act]'));
      return;
    }
    if (act === 'site-add') {
      const r = await openSiteDialog();
      if (r) await savePinned([...(S().quickSites || []), r]);
      return;
    }
    if (act === 'sites-grant') {
      enableAuto();
      return;
    }
    if (act === 'sites-skip') {
      await disableAuto();
      snackbar(t('可以随时在设置 › 面板里打开'));
      return;
    }
    if (act === 'sites-menu') {
      openMenu(e.target.closest('[data-act]'), [
        {
          label: t('添加网站'),
          icon: 'add',
          onSelect: async () => {
            const r = await openSiteDialog();
            if (r) await savePinned([...(S().quickSites || []), r]);
          },
        },
        {
          label: t('根据浏览记录推荐'),
          icon: 'restore',
          checked: wantsAuto() && !!sites.access,
          onSelect: () => (wantsAuto() && sites.access ? disableAuto() : enableAuto()),
        },
        { label: t('管理常用网站'), icon: 'tune', onSelect: () => ctx.openSettings('panels') },
      ]);
      return;
    }
    const tile = e.target.closest('a.tile');
    if (tile) {
      e.preventDefault();
      const site = tiles[Number(tile.dataset.i)];
      ctx.navigate(site.url, { meta: e.metaKey || e.ctrlKey, shift: e.shiftKey }, site.title);
    }
  });
  els.sites.addEventListener('auxclick', (e) => {
    const tile = e.target.closest('a.tile');
    if (e.button !== 1 || !tile) return;
    e.preventDefault();
    const site = els.sites._tiles[Number(tile.dataset.i)];
    ctx.navigate(site.url, { middle: true }, site.title);
  });
  els.sites.addEventListener('contextmenu', (e) => {
    const tile = e.target.closest('a.tile');
    if (!tile || e.shiftKey || e.defaultPrevented) return;
    e.preventDefault();
    tileMenu(tile, e);
  });

  // ---------------------------------------------------------------- 天气
  const timeFmt = new Intl.DateTimeFormat(lang(), { hour: '2-digit', minute: '2-digit', hour12: false });
  const weekFmt = new Intl.DateTimeFormat(lang(), { weekday: 'short' });

  // 英文的“Tomorrow”在与便签并排的窄卡片里放不下，英文从明天起都用星期的缩写（Fri、Sat…）
  function dayLabel(ts, i) {
    if (i === 0) return t('今天');
    if (i === 1 && !isEn()) return t('明天');
    return weekFmt.format(new Date(ts));
  }

  function renderWeather() {
    const el = els.weather;
    const s = S();
    const { status, data: w, error } = weatherState;
    if (!s.weatherLocation) {
      el.innerHTML = `<header class="panel-head"><h3>${icon('cloud', 'sm')}${t('天气')}</h3></header>
        <div class="pw-empty">${weatherArt('partly', 'lg')}<p>${t('选择一个城市，就能在这里看到天气')}</p>
        <button type="button" class="btn tonal state" data-act="wx-setup">${icon('place')}${t('设置位置')}</button></div>`;
      return;
    }
    if (!w) {
      el.innerHTML = `<header class="panel-head"><h3>${icon('place', 'sm')}${esc(s.weatherLocation.auto ? t('当前位置') : s.weatherLocation.name || t('天气'))}</h3></header>
        ${
          status === 'error'
            ? `<div class="pw-empty">${weatherArt('cloud', 'lg')}<p>${esc(error || t('暂时无法获取天气'))}</p><button type="button" class="btn tonal state" data-act="wx-refresh">${icon('refresh')}${t('重试')}</button></div>`
            : '<div class="pw-skeleton"><i></i><i></i><i></i></div>'
        }`;
      return;
    }
    const n = w.now;
    const unit = s.weatherUnit === 'f' ? '°F' : '°C';
    const chips = [
      n.humidity != null && [icon('drop', 'xs'), t('湿度 {n}%', { n: Math.round(n.humidity) })],
      (n.windDeg != null || n.windScale != null) && [
        icon('air', 'xs'),
        [windDirText(n.windDeg), n.windScale != null && n.windScale !== '' ? t('{n} 级', { n: n.windScale }) : ''].filter(Boolean).join(' '),
      ],
      n.pop != null && [icon('umbrella', 'xs'), t('降水 {n}%', { n: Math.round(n.pop) })],
      n.uv != null && [icon('sunny', 'xs'), t('紫外线 {n}', { n: Math.round(n.uv) })],
    ].filter(Boolean);
    const hours = (w.hourly || []).slice(0, 24);
    const days = (w.daily || []).slice(0, 7);
    const lo = Math.min(...days.map((d) => d.min).filter((v) => v != null));
    const hi = Math.max(...days.map((d) => d.max).filter((v) => v != null));
    const span = hi - lo || 1;
    const nowPos = n.temp != null && days[0]?.min != null ? Math.min(1, Math.max(0, (n.temp - lo) / span)) : null;
    const updated = timeFmt.format(new Date(w.at));
    el.classList.toggle('pw-collapsed', !wxOpen);
    if (!wxOpen) {
      const place = w.place || s.weatherLocation.name || '';
      el.innerHTML = `<button type="button" class="pw-compact state" data-act="wx-expand" aria-expanded="false" title="${t('展开天气详情')}">
        ${weatherArt(n.icon, 'lg')}
        <span class="pw-c-temp">${n.temp == null ? '--' : Math.round(n.temp)}<small>${unit}</small></span>
        <span class="pw-c-text"><span class="pw-c-cond">${esc(n.text)}<span class="pw-c-place">${icon('place', 'xs')}<span class="pw-c-name">${esc(place)}</span></span></span>
          <span class="pw-c-sub">${formatTemp(w.today?.max)} / ${formatTemp(w.today?.min)}${n.pop != null ? ` · ${t('降水 {n}%', { n: Math.round(n.pop) })}` : ''}${n.humidity != null ? ` · ${t('湿度 {n}%', { n: Math.round(n.humidity) })}` : ''}</span></span>
        <span class="pw-c-more">${icon('expandMore')}</span>
      </button>`;
      return;
    }
    el.innerHTML = `<header class="panel-head">
        <h3 title="${esc(s.weatherLocation.detail || '')}">${icon('place', 'sm')}${esc(w.place || s.weatherLocation.name || '')}</h3>
        <span class="pw-meta" title="${esc(t('数据来源：{source}', { source: w.source }))}${w.fallback ? t('（和风天气未配置，暂用 Open-Meteo）') : ''}">${esc(w.source)} · ${updated}${w.stale ? t(' · 离线数据') : ''}</span>
        <button type="button" class="icon-btn sm state" data-act="wx-refresh" aria-label="${t('刷新天气')}" title="${t('刷新')}">${icon('refresh')}</button>
        <button type="button" class="icon-btn sm state" data-act="wx-collapse" aria-label="${t('收起天气')}" title="${t('收起')}">${icon('expandLess')}</button>
      </header>
      <div class="pw-main">
        <div class="pw-now">
          ${weatherArt(n.icon, 'xl')}
          <div class="pw-temp"><span class="v">${n.temp == null ? '--' : Math.round(n.temp)}</span><span class="u">${unit}</span></div>
          <div class="pw-desc"><div class="pw-cond">${esc(n.text)}</div>
            <div class="pw-sub">${t('体感 {temp}', { temp: formatTemp(n.feels) })}</div>
            <div class="pw-sub">${formatTemp(w.today?.max)} / ${formatTemp(w.today?.min)}</div></div>
        </div>
        ${chips.length ? `<div class="pw-chips">${chips.map(([ic, text]) => `<span class="pw-chip">${ic}${esc(text)}</span>`).join('')}</div>` : ''}
      </div>
      ${
        hours.length
          ? `<div class="pw-hours" role="list" aria-label="${t('逐小时预报')}">${hours
              .map(
                (h, i) => `<div class="pw-h" role="listitem"><span class="t">${i === 0 ? t('现在') : t('{h}时', { h: new Date(h.t).getHours() })}</span>${weatherArt(
                  h.icon,
                  'sm',
                )}<span class="v">${formatTemp(h.temp)}</span><span class="pop">${h.pop >= 20 ? `${Math.round(h.pop)}%` : ''}</span></div>`,
              )
              .join('')}</div>`
          : ''
      }
      ${
        days.length
          ? `<div class="pw-days" role="list" aria-label="${t('未来几天')}">${days
              .map((d, i) => {
                const l = ((d.min - lo) / span) * 100;
                const r = ((d.max - lo) / span) * 100;
                return `<div class="pw-d" role="listitem"><span class="d">${dayLabel(d.t, i)}</span>${weatherArt(d.icon, 'sm')}<span class="pop">${
                  d.pop >= 20 ? `${Math.round(d.pop)}%` : ''
                }</span><span class="lo">${formatTemp(d.min)}</span><span class="bar"><i style="left:${l.toFixed(1)}%;right:${(100 - r).toFixed(1)}%"></i>${
                  i === 0 && nowPos != null ? `<b style="left:${(nowPos * 100).toFixed(1)}%"></b>` : ''
                }</span><span class="hi">${formatTemp(d.max)}</span></div>`;
              })
              .join('')}</div>`
          : ''
      }`;
  }

  els.weather.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'wx-refresh') ctx.refreshWeather?.(true);
    else if (act === 'wx-setup') ctx.openSettings('widgets');
    else if (act === 'wx-expand' || act === 'wx-collapse') {
      wxOpen = act === 'wx-expand';
      // 展开：卡片长高，标题、当前天气、逐小时、逐日依次淡入；收起：卡片缩回，紧凑行淡入
      morph(els.weather, renderWeather, { stagger: wxOpen ? 45 : 0 });
      ctx.onLayout?.();
      // 键盘操作时把焦点留在切换按钮上；鼠标点击不需要
      if (e.detail === 0) els.weather.querySelector(wxOpen ? '[data-act="wx-collapse"]' : '[data-act="wx-expand"]')?.focus({ preventScroll: true });
    }
  });
  // 逐小时预报：鼠标滚轮横向滚动
  els.weather.addEventListener(
    'wheel',
    (e) => {
      const strip = e.target.closest('.pw-hours');
      if (!strip || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      const max = strip.scrollWidth - strip.clientWidth;
      if (max <= 0) return;
      const next = Math.min(max, Math.max(0, strip.scrollLeft + e.deltaY));
      if (next === strip.scrollLeft) return;
      e.preventDefault();
      strip.scrollLeft = next;
    },
    { passive: false },
  );

  // ---------------------------------------------------------------- 待办与便签
  const editing = () => els.notes.contains(document.activeElement) && document.activeElement.matches('input, textarea, [contenteditable="true"]');

  function tabsFor(s) {
    if (s.notesShow === 'todo') return ['todo'];
    if (s.notesShow === 'note') return ['note'];
    return ['todo', 'note'];
  }

  function todoHtml(todo) {
    return `<li class="todo${todo.done ? ' done' : ''}" data-id="${todo.id}">
      <label class="cb state" title="${todo.done ? t('标记为未完成') : t('完成')}"><input type="checkbox" data-act="todo-toggle" ${todo.done ? 'checked' : ''} aria-label="${esc(t('完成：{text}', { text: todo.text }))}"><span class="box">${icon('check')}</span></label>
      <input class="todo-text" type="text" value="${esc(todo.text)}" maxlength="300" aria-label="${t('待办内容')}" spellcheck="false" title="${esc(todo.text)}">
      <button type="button" class="icon-btn sm state todo-del" data-act="todo-del" aria-label="${t('删除')}" title="${t('删除')}">${icon('delete')}</button>
    </li>`;
  }

  function noteHtml(n) {
    if (noteSelect) {
      // 选择模式：整张便签是一个复选框，内容只读
      const on = noteSelect.has(n.id);
      return `<article class="note c-${esc(n.color || 'plain')}${on ? ' picked' : ''}" data-id="${n.id}" role="checkbox" aria-checked="${on}" tabindex="0" aria-label="${esc(t('选择便签：{text}', { text: (n.text || '').slice(0, 40) || t('空白便签') }))}">
      <span class="note-check" aria-hidden="true">${icon('check')}</span>
      <div class="note-body" data-placeholder="${t('空白便签')}">${noteHtmlOf(n)}</div>
      <footer><span class="when">${noteTime(n.updated || n.at)}</span></footer>
    </article>`;
    }
    return `<article class="note c-${esc(n.color || 'plain')}" data-id="${n.id}">
      <div class="note-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${t('便签内容')}" spellcheck="false" data-placeholder="${t('写点什么…')}">${noteHtmlOf(n)}</div>
      ${formatBar('sm')}
      <footer><span class="when">${noteTime(n.updated || n.at)}</span>
        <span class="note-colors">${colorDots(n.color)}</span>
        <button type="button" class="icon-btn sm state" data-act="note-open" aria-label="${t('全屏编辑')}" title="${t('全屏编辑')}">${icon('fullscreen')}</button>
        <button type="button" class="icon-btn sm state" data-act="note-del" aria-label="${t('删除便签')}" title="${t('删除')}">${icon('delete')}</button></footer>
    </article>`;
  }

  function renderNotes(force = false) {
    const el = els.notes;
    if (!force && editing()) return; // 正在输入时不打断
    const s = S();
    const tabs = tabsFor(s);
    if (!tabs.includes(notesTab)) notesTab = tabs[0];
    const d = notesData();
    let todos = sortedTodos(d.todos);
    const doneCount = todos.filter((x) => x.done).length;
    const openCount = todos.length - doneCount;
    if (s.todoHideDone) todos = todos.filter((x) => !x.done);
    const head =
      tabs.length > 1
        ? `<div class="seg-tabs" role="tablist">${tabs
            .map(
              (tab) => `<button type="button" role="tab" class="state" data-act="notes-tab" data-tab="${tab}" aria-selected="${tab === notesTab}">${
                tab === 'todo'
                  ? `${icon('task', 'xs')}${t('待办')}${openCount ? `<span class="count">${openCount}</span>` : ''}`
                  : `${icon('note', 'xs')}${t('便签')}${d.notes.length ? `<span class="count">${d.notes.length}</span>` : ''}`
              }</button>`,
            )
            .join('')}</div>`
        : `<h3>${tabs[0] === 'todo' ? `${icon('task', 'sm')}${t('待办')}` : `${icon('note', 'sm')}${t('便签')}`}</h3>`;
    if (notesTab !== 'note' || !d.notes.length) noteSelect = null;
    if (noteSelect) for (const id of noteSelect) if (!d.notes.some((n) => n.id === id)) noteSelect.delete(id);
    const tools =
      notesTab === 'todo'
        ? doneCount && !s.todoHideDone
          ? `<button type="button" class="btn text sm state" data-act="todo-clear" title="${t('清除已完成')}" aria-label="${t('清除已完成')}">${icon('delete', 'narrow-only')}<span class="lbl">${t('清除已完成')}</span></button>`
          : ''
        : `${d.notes.length > 1 ? `<button type="button" class="icon-btn sm state" data-act="sel-start" aria-label="${t('批量选择便签')}" title="${t('批量选择')}">${icon('checklist')}</button>` : ''}<button type="button" class="btn text sm state" data-act="note-new" title="${t('新便签')}" aria-label="${t('新便签')}">${icon('add')}<span class="lbl">${t('新便签')}</span></button>`;
    const body =
      notesTab === 'todo'
        ? `<form class="todo-add" data-act="todo-form">${icon('add')}<input type="text" name="text" maxlength="300" placeholder="${t('添加待办，回车保存')}" aria-label="${t('添加待办')}" autocomplete="off"></form>
          ${todos.length ? `<ul class="todo-list">${todos.map(todoHtml).join('')}</ul>` : `<p class="pn-empty">${doneCount ? t('已完成的待办已隐藏') : t('没有待办事项，享受当下')}</p>`}`
        : d.notes.length
          ? `<div class="note-grid">${d.notes.map(noteHtml).join('')}</div>`
          : `<p class="pn-empty">${t('还没有便签。点“新便签”记下灵感')}</p>`;
    // 重绘会移除获得焦点的元素（例如刚勾选的复选框）：记下来，画完后把焦点放回对应的位置
    const ae = document.activeElement;
    const focus = ae && el.contains(ae) ? { id: ae.closest('[data-id]')?.dataset.id, act: ae.dataset.act, add: ae.matches('.todo-add input') } : null;
    el.classList.toggle('selecting', !!noteSelect);
    el.innerHTML = noteSelect
      ? `<header class="panel-head pn-selbar">${selBarHtml(d.notes.length)}</header><div class="pn-body">${body}</div>`
      : `<header class="panel-head">${head}<span class="spacer"></span>${tools}</header><div class="pn-body">${body}</div>`;
    if (focus) {
      const target =
        (focus.add && el.querySelector('.todo-add input')) ||
        (focus.id && focus.act && el.querySelector(`[data-id="${focus.id}"] [data-act="${focus.act}"]`)) ||
        el.querySelector('.todo-add input') ||
        el.querySelector('[data-act="notes-tab"][aria-selected="true"]');
      target?.focus({ preventScroll: true });
    }
  }

  // ---------------------------------------------------------------- 批量选择便签
  function selBarHtml(total) {
    const n = noteSelect.size;
    return `<button type="button" class="icon-btn sm state" data-act="sel-exit" aria-label="${t('退出选择（Esc）')}" title="${t('退出选择（Esc）')}">${icon('close')}</button>
      <span class="sel-count" aria-live="polite">${n ? t('已选 {n} 条', { n }) : t('选择便签')}</span><span class="spacer"></span>
      <button type="button" class="btn text sm state" data-act="sel-all">${n === total ? t('全不选') : t('全选')}</button>
      <button type="button" class="btn text sm state sel-del" data-act="sel-del" ${n ? '' : 'disabled'}>${icon('delete')}${t('删除')}</button>`;
  }
  /** 选择变化时只更新勾选状态与顶栏，不重绘整张卡片。 */
  function syncSelection() {
    const el = els.notes;
    for (const card of el.querySelectorAll('.note[data-id]')) {
      const on = noteSelect.has(card.dataset.id);
      card.classList.toggle('picked', on);
      card.setAttribute('aria-checked', String(on));
    }
    const bar = el.querySelector('.pn-selbar');
    const focused = bar?.contains(document.activeElement) ? document.activeElement.dataset.act : null;
    if (bar) bar.innerHTML = selBarHtml(notesData().notes.length);
    if (focused) bar.querySelector(`[data-act="${focused}"]`)?.focus({ preventScroll: true });
  }
  function startSelect(firstId) {
    noteSelect = new Set(firstId ? [firstId] : []);
    lastPicked = firstId || null;
    morph(els.notes, () => renderNotes(true), { enter: (el) => [el.querySelector('.panel-head')] });
    ctx.onLayout?.();
  }
  function exitSelect() {
    if (!noteSelect) return;
    noteSelect = null;
    lastPicked = null;
    morph(els.notes, () => renderNotes(true), { enter: (el) => [el.querySelector('.panel-head')] });
    ctx.onLayout?.();
  }
  function pickNote(id, range) {
    const ids = notesData().notes.map((n) => n.id);
    if (range && lastPicked && ids.includes(lastPicked)) {
      const [a, b] = [ids.indexOf(lastPicked), ids.indexOf(id)].sort((x, y) => x - y);
      const on = !noteSelect.has(id);
      for (const x of ids.slice(a, b + 1)) on ? noteSelect.add(x) : noteSelect.delete(x);
    } else if (noteSelect.has(id)) noteSelect.delete(id);
    else noteSelect.add(id);
    lastPicked = id;
    syncSelection();
  }
  async function deleteSelected() {
    const ids = [...noteSelect];
    if (!ids.length) return;
    const cards = ids.map((id) => els.notes.querySelector(`.note[data-id="${id}"]`)).filter(Boolean);
    if (!reduceMotion())
      await Promise.all(
        cards.map((c) =>
          c
            .animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.94)' }], {
              duration: 170,
              easing: 'cubic-bezier(0.3, 0, 0.8, 0.15)',
              fill: 'forwards',
            })
            .finished.catch(() => {}),
        ),
      );
    const removed = await removeNotes(ids);
    noteSelect = null;
    lastPicked = null;
    morph(els.notes, () => renderNotes(true), { enter: (el) => [el.querySelector('.panel-head')] });
    ctx.onLayout?.();
    snackbar(t('已删除 {n} 条便签', { n: removed.length }), {
      action: t('撤销'),
      onAction: () => restoreNotes(removed).then(() => renderNotes(true)),
    });
  }
  // Esc 退出选择。焦点通常还在搜索框里（点便签不会移走焦点），所以在捕获阶段先处理，不让 Esc 收起整个页面
  document.addEventListener(
    'keydown',
    (e) => {
      if (!noteSelect || e.key !== 'Escape' || e.isComposing || isMenuOpen() || document.querySelector('dialog[open]')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      exitSelect();
      ctx.focusSearch?.();
    },
    true,
  );

  const saveNoteHtml = debounce((id, html) => editNote(id, { html }), 400);

  els.notes.addEventListener('submit', async (e) => {
    const form = e.target.closest('form.todo-add');
    if (!form) return;
    e.preventDefault();
    const text = form.text.value.trim();
    if (!text) return;
    form.text.value = '';
    await addTodo(text);
    renderNotes(true);
    els.notes.querySelector('.todo-add input')?.focus();
  });

  els.notes.addEventListener('click', async (e) => {
    const a = e.target.closest('[data-act]');
    // 选择模式：点便签任意位置即勾选 / 取消；按住 Shift 连续选择
    if (noteSelect && !a) {
      const card = e.target.closest('.note[data-id]');
      if (card) pickNote(card.dataset.id, e.shiftKey);
      return;
    }
    if (!a) return;
    const act = a.dataset.act;
    const id = a.closest('[data-id]')?.dataset.id;
    if (act === 'sel-start') return startSelect();
    if (act === 'sel-exit') return exitSelect();
    if (act === 'sel-all') {
      const ids = notesData().notes.map((n) => n.id);
      noteSelect = new Set(noteSelect.size === ids.length ? [] : ids);
      return syncSelection();
    }
    if (act === 'sel-del') return deleteSelected();
    if (act === 'notes-tab') {
      if (a.dataset.tab === notesTab) return;
      const tabs = tabsFor(S());
      const dir = tabs.indexOf(a.dataset.tab) > tabs.indexOf(notesTab) ? 1 : -1;
      const from = els.notes.querySelector('[data-act="notes-tab"][aria-selected="true"]')?.getBoundingClientRect();
      notesTab = a.dataset.tab;
      // 内容从切换的方向滑入，卡片高度随内容平滑变化，选中背景滑到新标签
      morph(els.notes, () => renderNotes(true), { enter: (el) => [el.querySelector('.pn-body')], dx: 28 * dir });
      slidePill(els.notes.querySelector('.seg-tabs'), from);
      ctx.onLayout?.();
    } else if (act === 'todo-del') {
      const todo = notesData().todos.find((x) => x.id === id);
      await removeTodo(id);
      renderNotes(true);
      if (todo) snackbar(t('已删除待办'), { action: t('撤销'), onAction: () => restoreTodo(todo).then(() => renderNotes(true)) });
    } else if (act === 'todo-clear') {
      const done = notesData().todos.filter((x) => x.done);
      await clearDone();
      renderNotes(true);
      snackbar(t('已清除 {n} 项', { n: done.length }), { action: t('撤销'), onAction: () => Promise.all(done.map(restoreTodo)).then(() => renderNotes(true)) });
    } else if (act === 'note-new') {
      const n = await addNote('', 'plain');
      renderNotes(true);
      els.notes.querySelector(`.note[data-id="${n.id}"] .note-body`)?.focus();
      ctx.onLayout?.();
    } else if (act === 'note-del') {
      const n = notesData().notes.find((x) => x.id === id);
      await removeNote(id);
      renderNotes(true);
      if (n?.text?.trim()) snackbar(t('已删除便签'), { action: t('撤销'), onAction: () => restoreNote(n).then(() => renderNotes(true)) });
    } else if (act === 'note-color') {
      await editNote(id, { color: a.dataset.color });
      const card = a.closest('.note');
      for (const c of NOTE_COLORS) card.classList.toggle(`c-${c}`, c === a.dataset.color);
      for (const b of card.querySelectorAll('.swatch-dot')) b.classList.toggle('on', b === a);
    } else if (act === 'note-open') {
      openNoteEditor(id);
    } else if (act === 'fmt') {
      applyFormat(a.dataset.cmd, a.closest('.note')?.querySelector('.note-body'));
    }
  });

  els.notes.addEventListener('change', async (e) => {
    const el = e.target;
    const id = el.closest('[data-id]')?.dataset.id;
    if (el.matches('[data-act="todo-toggle"]')) {
      el.closest('.todo')?.classList.toggle('done', el.checked);
      await toggleTodo(id);
      setTimeout(() => renderNotes(true), 260); // 先看到勾选，再排到下面
    } else if (el.matches('.todo-text')) {
      const text = el.value.trim();
      if (text) await editTodo(id, text);
      else el.value = notesData().todos.find((x) => x.id === id)?.text || '';
    }
  });

  els.notes.addEventListener('input', (e) => {
    const body = e.target.closest('.note .note-body');
    if (!body) return;
    saveNoteHtml(body.closest('.note').dataset.id, body.innerHTML);
  });
  // 工具栏按钮不抢走正文的焦点
  els.notes.addEventListener('mousedown', (e) => {
    if (e.target.closest('.fmt-bar')) e.preventDefault();
  });
  els.notes.addEventListener('paste', pastePlain);

  els.notes.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    if (noteSelect && (e.key === ' ' || e.key === 'Enter') && e.target.matches('.note[data-id]')) {
      e.preventDefault();
      pickNote(e.target.dataset.id, e.shiftKey);
      return;
    }
    if (e.key === 'Enter' && e.target.matches('.todo-text')) {
      e.preventDefault();
      e.target.blur();
    } else if (e.key === 'Escape' && e.target.matches('input, textarea, .note-body')) {
      e.preventDefault();
      e.stopPropagation();
      if (e.target.matches('.todo-text')) e.target.value = notesData().todos.find((x) => x.id === e.target.closest('[data-id]')?.dataset.id)?.text || e.target.value;
      ctx.focusSearch?.();
    }
  });

  els.notes.addEventListener('focusout', (e) => {
    if (e.target.matches('.note .note-body')) {
      saveNoteHtml.cancel?.();
      const id = e.target.closest('.note').dataset.id;
      editNote(id, { html: e.target.innerHTML });
    }
  });

  // ---------------------------------------------------------------- 便签：全屏编辑
  let editor = null;
  function openNoteEditor(id) {
    const n = notesData().notes.find((x) => x.id === id);
    if (!n) return;
    editor?.remove();
    editor = document.createElement('dialog');
    editor.className = `note-editor c-${n.color || 'plain'}`;
    editor.dataset.id = id;
    editor.innerHTML = `<div class="ne-head">
        <span class="when">${noteTime(n.updated || n.at)}</span><span class="spacer"></span>
        <span class="note-colors">${colorDots(n.color)}</span>
        <button type="button" class="icon-btn state" data-act="ne-del" aria-label="${t('删除便签')}" title="${t('删除')}">${icon('delete')}</button>
        <button type="button" class="icon-btn state" data-act="ne-close" aria-label="${t('退出全屏')}" title="${t('退出全屏（Esc）')}">${icon('fullscreenExit')}</button>
      </div>
      ${formatBar('')}
      <div class="note-body ne-body" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${t('便签内容')}" spellcheck="false" data-placeholder="${t('写点什么…')}">${noteHtmlOf(n)}</div>`;
    document.body.append(editor);
    const body = editor.querySelector('.ne-body');
    const save = debounce(() => editNote(id, { html: body.innerHTML }), 400);
    body.addEventListener('input', save);
    body.addEventListener('paste', pastePlain);
    editor.addEventListener('mousedown', (e) => {
      if (e.target.closest('.fmt-bar')) e.preventDefault();
    });
    editor.addEventListener('click', async (e) => {
      const a = e.target.closest('[data-act]');
      if (!a) {
        if (e.target === editor) editor.close(); // 点击遮罩
        return;
      }
      if (a.dataset.act === 'fmt') applyFormat(a.dataset.cmd, body);
      else if (a.dataset.act === 'ne-close') editor.close();
      else if (a.dataset.act === 'note-color') {
        await editNote(id, { color: a.dataset.color });
        for (const c of NOTE_COLORS) editor.classList.toggle(`c-${c}`, c === a.dataset.color);
        for (const b of editor.querySelectorAll('.swatch-dot')) b.classList.toggle('on', b === a);
      } else if (a.dataset.act === 'ne-del') {
        save.cancel?.();
        const cur = notesData().notes.find((x) => x.id === id);
        editor.close();
        await removeNote(id);
        renderNotes(true);
        if (cur?.text?.trim()) snackbar(t('已删除便签'), { action: t('撤销'), onAction: () => restoreNote(cur).then(() => renderNotes(true)) });
      }
    });
    editor.addEventListener('close', async () => {
      if (notesData().notes.some((x) => x.id === id)) {
        save.cancel?.();
        await editNote(id, { html: body.innerHTML });
      }
      editor?.remove();
      editor = null;
      renderNotes(true);
      els.notes.querySelector(`.note[data-id="${id}"] [data-act="note-open"]`)?.focus({ preventScroll: true });
    });
    editor.showModal();
    body.focus();
    placeCaretAtEnd(body);
  }

  new ResizeObserver(() => {
    if (root.contains(els.sites) && capacity() !== shownCap) renderSites();
  }).observe(els.sites);

  // ---------------------------------------------------------------- 编排
  /** 按设置的顺序摆放；天气与待办相邻时放进同一行。 */
  let arrangedSig = '';
  function arrange() {
    const s = S();
    const order = (s.panelOrder || PANEL_IDS).filter((id) => PANEL_IDS.includes(id));
    const visible = order.filter((id) => {
      if (s.panelEnabled?.[id] === false) return false;
      if (id === 'sites') return sitesVisible();
      if (id === 'weather') return !!s.weatherEnabled;
      if (id === 'notes') return true;
      return false;
    });
    // 布局没变时不重新插入卡片：重新插入会打断入场动画、滚动位置和焦点
    const sig = visible.join(',');
    if (sig === arrangedSig && visible.every((id) => root.contains(els[id]))) {
      root.hidden = !visible.length;
      return visible;
    }
    arrangedSig = sig;
    const frag = document.createDocumentFragment();
    for (let i = 0; i < visible.length; i++) {
      const id = visible[i];
      const next = visible[i + 1];
      if (id !== 'sites' && next && next !== 'sites') {
        const row = document.createElement('div');
        row.className = 'panel-row';
        row.append(els[id], els[next]);
        frag.append(row);
        i++;
      } else {
        frag.append(els[id]);
      }
    }
    root.replaceChildren(frag);
    root.hidden = !visible.length;
    return visible;
  }

  function renderAll() {
    noteSelect = null; // 重新打开面板时退出批量选择
    const visible = arrange();
    if (visible.includes('sites')) renderSites();
    if (visible.includes('weather')) renderWeather();
    if (visible.includes('notes')) renderNotes();
    ctx.onLayout?.();
  }

  return {
    renderAll,
    renderSites() {
      arrange();
      if (root.contains(els.sites)) renderSites();
      ctx.onLayout?.();
    },
    /** 页面打开时、权限或「根据浏览记录推荐」变了时，重新读取浏览器的最常访问列表。 */
    refreshSites,
    get sitesAccess() {
      return sites.access; // null：首次读取尚未完成；false：设置页的补全开关显示为关闭
    },
    /**
     * 搜索框补全网址用的网站：浏览器的最常访问列表（常去的在前）在前，再加上固定的网站。
     * 和常用网站的图标是同一份，但不限 8 个；不再推荐的不算。
     */
    completionSites() {
      const out = [];
      const seen = new Set();
      const add = (x, icon, pinned) => {
        const key = siteKey(x.url);
        if (!key || seen.has(key) || (!pinned && isHiddenSite(key))) return;
        seen.add(key);
        out.push({ url: x.url, title: x.title || '', icon, host: key });
      };
      if (S().siteComplete === false || !sites.access) return out;
      for (const x of sites.list) add(x, x.icon, false);
      for (const x of S().quickSites || []) add(x, '', true); // 固定的网站是你自己选的，不再推荐过也照样补全
      return out;
    },
    renderNotes(force) {
      if (root.contains(els.notes)) renderNotes(force);
    },
    setWeather(next) {
      weatherState = { ...weatherState, ...next };
      if (root.contains(els.weather)) renderWeather();
    },
    /** 日期旁的小天气 */
    inlineWeatherHtml(w) {
      return `${weatherIcon(w.now.icon)}<span class="t">${formatTemp(w.now.temp)}</span><span>${esc(w.now.text)}</span>`;
    },
    get visible() {
      return !root.hidden;
    },
  };
}
