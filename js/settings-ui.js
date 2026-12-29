// 设置卡片：欢迎页与设置页共用。每个 card* 函数返回 HTML；bindSettings 统一处理交互。
import { icon, weatherArt } from './icons.js';
import { esc, switchHtml, segHtml, snackbar, debounce, openMenu } from './ui.js';
import { settings, updateSettings, getSecret, setSecret, ENGINE_IDS, resetSettings, PANEL_IDS, CLOCK_THEMES } from './store.js';
import { clockPreview } from './clock.js';
import { SEED_PRESETS, buildScheme } from './theme.js';
import { ENGINES, pingEngine, pingStatus, pingEvents, pingLevel, levelText, latencyText, GOOD_MS, cleanEngineUrl, DEFAULT_ENGINES, nativeState, nativeStateText, conConnectEngines } from './engines.js';
import { engineIconHtml, hydrateEngineIcons } from './favicon.js';
import { TARGETS, targetName, testProvider } from './translate.js';
import { TARGET_CURRENCIES, currencyName, autoCurrency } from './calc.js';
import { HITOKOTO_TYPES, HITOKOTO_SOURCES, nextQuote, loadCustomQuotes, saveCustomQuotes, parseCustomQuotes } from './widgets.js';
import { PROVIDERS, geocode, locate, getWeather, formatTemp, testQWeather, cleanHost } from './weather.js';
import { buildIndex, parseCustomSynonyms } from './bookmarks.js';
import { getBookmarkTree, hasBookmarks, storage, canFocusOnOpen, hasTopSitesAccess, requestTopSitesAccess, releaseTopSitesAccess } from './platform.js';
import { wallpaper, hasWallpaper, setNone, setUpload, setUrl, setBing, setLook, previewSrc } from './wallpaper.js';
import { clearQueries, historyStats, siteKey, unhideAllSites } from './history.js';
import { notesData } from './notes.js';
import { avatarHtml, hydrateAvatars, openSiteDialog, PANEL_NAMES, offerPartner } from './panels.js';
import { openExportDialog, pickBackup, openWipeDialog } from './data.js';
import { isEn, t, uiError, uiMessage } from './i18n.js';

// 行的标题和说明、开关的 label 都在这里经过 t()：调用处直接写中文原文；带变量的先在调用处 t('…{n}', { n })
const row = ({ icon: ic = '', title, sub = '', badge = '', control = '', tag = 'div', attrs = '' }) =>
  `<${tag} class="row${sub ? ' two' : ''}${tag === 'button' ? ' state' : ''}" ${attrs}>${ic ? icon(ic) : ''}<span class="row-text"><span class="row-title">${t(title)}${
    badge ? `<span class="tag">${t(badge)}</span>` : ''
  }</span>${
    sub ? `<span class="row-sub">${t(sub)}</span>` : ''
  }</span>${control}</${tag}>`;

const switchRow = (key, s, opts) =>
  row({ ...opts, tag: 'label', control: switchHtml({ key, checked: !!s[key], label: opts.titleText || '' }) });

const actionSwitch = (action, checked, label, extra = '') =>
  switchHtml({ checked, label }).replace('role="switch"', `role="switch" data-action="${action}" ${extra}`);

// ------------------------------------------------------------------ 外观：壁纸
const WP_TYPES = [
  ['none', '无'],
  ['bing', '必应每日一图'],
  ['upload', '本地图片'],
  ['url', '图片链接'],
];

export function cardWallpaper(w = wallpaper()) {
  const has = hasWallpaper(w);
  const caption =
    w.type === 'bing' && w.meta?.copyright
      ? `<span class="wp-caption">${esc(w.meta.title ? `${w.meta.title} · ` : '')}${esc(w.meta.copyright)}</span>`
      : w.type === 'url' && has && !w.stored
        ? `<span class="wp-caption warn">${t('这张图片不允许读取像素，无法自动配色；文字默认使用浅色。')}</span>`
        : '';
  return `<section class="card" data-card="wallpaper">
    <h3 class="card-title">${t('壁纸')}</h3>
    <div class="row-extra wp-top">
      <div class="wp-thumb${has ? '' : ' empty'}" data-wp-thumb style="--dim:${w.dim / 100};--blur:${(w.blur / 6).toFixed(1)}px">
        ${has ? '<span class="img"></span><span class="shade"></span><span class="wp-clock">12:30</span>' : `${icon('image')}<span>${t('没有壁纸')}</span>`}
      </div>
      ${caption}
    </div>
    ${row({ icon: 'image', title: '来源', control: segHtml('wpType', WP_TYPES, w.type) })}
    <div class="row-extra wp-src" ${w.type === 'url' ? '' : 'hidden'} data-wp-url-row>
      <div class="field wp-url"><label for="wpUrl">${t('图片链接')}</label>${icon('link')}<input id="wpUrl" type="url" autocomplete="off" spellcheck="false" placeholder="https://…" value="${esc(w.type === 'url' ? w.url : '')}" data-wp-url></div>
      <button type="button" class="btn tonal state" data-action="wp-url">${t('应用')}</button>
    </div>
    <div class="row-extra wp-src" ${w.type === 'upload' ? '' : 'hidden'}>
      <button type="button" class="btn tonal state" data-action="wp-pick">${icon('upload')}${t('更换图片')}</button>
    </div>
    <input type="file" accept="image/*" data-wp-file hidden>
    <div class="wp-look" ${has ? '' : 'hidden'}>
      ${row({ icon: 'visibility', title: '暗化', control: `<input class="slider" type="range" min="0" max="70" step="5" value="${w.dim}" data-wp-look="dim" aria-label="${t('暗化')}"><output data-out="dim">${w.dim}%</output>` })}
      ${row({ icon: 'wave', title: '模糊', sub: '仅在搜索状态生效', control: `<input class="slider" type="range" min="0" max="30" step="2" value="${w.blur}" data-wp-look="blur" aria-label="${t('模糊')}"><output data-out="blur">${w.blur}px</output>` })}
      ${row({
        tag: 'label',
        icon: 'palette',
        title: '根据壁纸自动配色',
        sub: '从壁纸提取主题色；文字深浅始终随壁纸明暗调整',
        control: actionSwitch('wp-adapt', w.adapt, '根据壁纸自动配色'),
      })}
    </div>
  </section>`;
}

// ------------------------------------------------------------------ 外观：主题
export function cardTheme(s, w = wallpaper()) {
  const fromWp = hasWallpaper(w) && w.adapt && !!w.seed;
  const swatches = SEED_PRESETS.map(({ id, name }) => {
    const sch = buildScheme(id);
    const c1 = sch.light['--md-sys-color-primary'];
    const c2 = sch.light['--md-sys-color-primary-container'];
    const c3 = sch.light['--md-sys-color-tertiary-container'];
    return `<button type="button" class="swatch state" data-action="seed" data-seed="${esc(id)}" aria-pressed="${
      !fromWp && s.seedColor === id
    }" title="${esc(t(name))}" aria-label="${esc(t(name))}" style="--c1:${c1};--c2:${c2};--c3:${c3}"><span></span></button>`;
  }).join('');
  let wpSwatch = '';
  if (hasWallpaper(w) && w.seed) {
    const sch = buildScheme(w.seed);
    wpSwatch = `<button type="button" class="swatch wp state" data-action="seed-wallpaper" aria-pressed="${fromWp}" title="${t('取自壁纸')}" aria-label="${t('取自壁纸')}" style="--c1:${sch.light['--md-sys-color-primary']};--c2:${sch.light['--md-sys-color-primary-container']};--c3:${sch.light['--md-sys-color-tertiary-container']}"><span></span>${icon('image', 'xs')}</button>`;
  }
  const custom = !fromWp && !SEED_PRESETS.some((p) => p.id === s.seedColor);
  return `<section class="card">
    <h3 class="card-title">${t('主题')}</h3>
    ${row({ icon: 'palette', title: '外观模式', control: segHtml('themeMode', [['system', '跟随系统'], ['light', '浅色'], ['dark', '深色']], s.themeMode) })}
    <div class="row two"><span class="ic"></span><span class="row-text"><span class="row-title">${t('主题色')}</span><span class="row-sub">${
      fromWp ? t('正在使用从壁纸中提取的颜色。选择其他颜色会关闭“根据壁纸自动配色”。') : t('按 Material You 的方式，由一种颜色生成整套配色')
    }</span></span></div>
    <div class="swatches row-extra">${wpSwatch}${swatches}
      <label class="swatch custom state${custom ? ' on' : ''}" title="${t('自定义颜色')}" aria-pressed="${custom}">
        <input type="color" data-action="seed-custom" value="${custom ? esc(s.seedColor) : '#5b7db1'}" aria-label="${t('自定义颜色')}">
        ${icon('tune', 'sm')}
      </label>
    </div>
  </section>`;
}

// ------------------------------------------------------------------ 语言
/** 语言名称用各自的文字书写，不随界面语言翻译。 */
export const LANGUAGE_OPTIONS = () => [
  ['auto', '跟随浏览器'],
  ['zh-CN', '中文'],
  ['en', 'English'],
];

export function cardLanguage(s) {
  return `<section class="card">
    <h3 class="card-title">${t('语言')}</h3>
    ${row({ icon: 'globe', title: '界面语言', control: segHtml('language', LANGUAGE_OPTIONS(), s.language) })}
  </section>`;
}

// ------------------------------------------------------------------ 时钟
export function cardClock(s) {
  const themes = Object.entries(CLOCK_THEMES).map(([id, label]) =>
    `<button type="button" class="clock-choice state" data-value="${id}" aria-pressed="${s.clockTheme === id}">
      <span class="clock-face" data-clock-theme="${id}" aria-hidden="true">${clockPreview(s.showSeconds)}</span>
      <span class="clock-label">${icon('check', 'xs')}${t(label)}</span>
    </button>`,
  ).join('');
  return `<section class="card">
    <h3 class="card-title">${t('时钟')}</h3>
    ${row({ icon: 'palette', title: '时钟主题' })}
    <div class="clock-themes" data-seg="clockTheme" role="group" aria-label="${t('时钟主题')}">${themes}</div>
    ${switchRow('clock24h', s, { icon: 'schedule', title: '24 小时制', titleText: '24 小时制' })}
    ${switchRow('showSeconds', s, { icon: 'restore', title: '显示秒', sub: '搜索状态下与时、分等大', titleText: '显示秒' })}
    ${switchRow('showLunar', { showLunar: s.showLunar ?? !isEn() }, { icon: 'calendar', title: '显示农历', sub: '在日期旁显示农历日期、传统节日与节气', titleText: '显示农历' })}
  </section>`;
}

// ------------------------------------------------------------------ ConConnect（搜索前检测连通性）
const enabledEngines = (s) => s.engineOrder.filter((id) => s.engineEnabled[id] !== false && ENGINES[id]);

/** 三色等级；具体延迟只在鼠标悬停时显示。ConConnect 关闭时不检测，只显示网址。 */
function pingCell(id) {
  const s = settings();
  const e = ENGINES[id];
  if (e?.native) {
    if (!s.pingEnabled) return `<span class="muted">${t('使用浏览器设置里的搜索引擎')}</span>`;
    return `<span class="muted">${t('其余引擎都能连通时使用')} · ${esc(nativeStateText(nativeState(enabledEngines(s))))}</span>`;
  }
  if (!s.pingEnabled) {
    let host = '';
    try {
      host = new URL(e?.home || '').hostname.replace(/^www\./, '');
    } catch {}
    return `<span class="muted">${esc(host)}</span>`;
  }
  const st = pingStatus(id);
  const level = pingLevel(st);
  return `<span class="ping lv-${level}"><span class="dot halo ${level}"></span><span class="lvl">${levelText(st)}</span><span class="ms">${esc(latencyText(st))}</span></span>`;
}

export function cardPing(s, { compact = false } = {}) {
  return `<section class="card">
    <h3 class="card-title">ConConnect</h3>
    <p class="card-desc">${t('按下回车的那一刻检测各搜索引擎能否连通，按你排好的顺序选用第一个能连通的。适合经常切换网络或代理时使用。')}</p>
    ${switchRow('pingEnabled', s, {
      icon: 'speed',
      title: '开启 ConConnect',
      sub: '关闭时使用浏览器默认的搜索引擎',
      titleText: '开启 ConConnect',
    })}
    ${
      compact
        ? ''
        : `<div class="sub-panel"${s.pingEnabled ? '' : ' hidden'}>
    ${row({ icon: 'schedule', title: '超时时间', sub: '超时视为不可用', control: segHtml('pingTimeout', [[800, '0.8 秒'], [1500, '1.5 秒'], [3000, '3 秒']], s.pingTimeout) })}
    <div class="row two"><span class="ic"></span><span class="row-text"><span class="row-title">${t('全部不可用时')}</span></span></div>
    <div class="row-extra radios">
      <label class="radio-row"><input class="radio" type="radio" name="unreachable" data-key="unreachable" value="block" ${s.unreachable === 'block' ? 'checked' : ''}><span>${t('不搜索')}</span></label>
      <label class="radio-row"><input class="radio" type="radio" name="unreachable" data-key="unreachable" value="first" ${s.unreachable === 'first' ? 'checked' : ''}><span>${t('使用首选引擎搜索')}</span></label>
    </div>
    </div>`
    }
  </section>`;
}

// ------------------------------------------------------------------ 搜索引擎
export function cardEngines(s, { compact = false } = {}) {
  const ids = compact ? s.engineOrder.filter((id) => s.engineEnabled[id] !== false || DEFAULT_ENGINES.includes(id)) : s.engineOrder;
  const n = ids.length;
  const rows = ids
    .map((id, i) => {
      const e = ENGINES[id];
      const on = s.engineEnabled[id] !== false;
      return `<li class="order-row eng-row${on ? '' : ' off'}" draggable="true" data-id="${id}">
        <span class="drag" aria-hidden="true">${icon('drag')}</span>
        ${engineIconHtml(id, 'lg')}
        <span class="row-text"><span class="row-title">${esc(e.name)}${e.custom ? `<span class="tag">${t('自定义')}</span>` : ''}</span><span class="row-sub" data-ping="${id}">${on ? pingCell(id) : `<span class="muted">${t('未启用')}</span>`}</span></span>
        ${
          e.custom
            ? `<button type="button" class="icon-btn sm state" data-action="engine-edit" data-id="${id}" aria-label="${esc(t('编辑 {name}', { name: e.name }))}">${icon('edit')}</button>
               <button type="button" class="icon-btn sm state" data-action="engine-del" data-id="${id}" aria-label="${esc(t('删除 {name}', { name: e.name }))}">${icon('delete')}</button>`
            : ''
        }
        <button type="button" class="icon-btn sm state" data-action="order-up" data-id="${id}" aria-label="${esc(t('上移 {name}', { name: e.name }))}" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button type="button" class="icon-btn sm state" data-action="order-down" data-id="${id}" aria-label="${esc(t('下移 {name}', { name: e.name }))}" ${i === n - 1 ? 'disabled' : ''}>${icon('down')}</button>
        ${actionSwitch('engine-toggle', on, t('启用{name}', { name: e.name }), `data-id="${id}"`)}
      </li>`;
    })
    .join('');
  return `<section class="card">
    <h3 class="card-title">${t('搜索引擎')}</h3>
    <p class="card-desc">${
      s.pingEnabled
        ? `${t('按顺序选用第一个能连通的引擎，拖动排序。浏览器默认的引擎无法直接检测：其余引擎都能连通时才用它，否则跳过。')}
      <span class="legend"><span class="dot good"></span>${t('流畅（{ms} ms 内）', { ms: GOOD_MS })}<span class="dot fair"></span>${t('较慢')}<span class="dot bad"></span>${t('不可用')}</span>`
        : t('搜索时使用排在第一位的引擎，其余的可以在搜索框里按 Tab 或点引擎按钮切换。拖动排序。')
    }</p>
    <ol class="order-list" data-order="engineOrder">${rows}</ol>
    ${
      compact
        ? ''
        : `<div class="card-actions"><button type="button" class="btn text state" data-action="engine-add">${icon('add')}${t('添加自定义引擎')}</button>${s.pingEnabled ? `<button type="button" class="btn tonal state" data-action="ping-test">${icon('refresh')}${t('立即检测')}</button>` : ''}</div>`
    }
  </section>`;
}

/** 添加 / 编辑自定义搜索引擎 */
function openEngineDialog({ name = '', url = '', heading = t('添加搜索引擎') } = {}) {
  return new Promise((resolve) => {
    const dlg = document.createElement('dialog');
    dlg.className = 'md-dialog site-dialog';
    dlg.innerHTML = `<form method="dialog" class="sd">
      <h2 class="sd-title">${esc(heading)}</h2>
      <div class="field"><label for="edName">${t('名称')}</label>${icon('edit')}<input id="edName" name="name" type="text" autocomplete="off" maxlength="40" placeholder="${t('例如 GitHub')}" value="${esc(name)}" required></div>
      <div class="field"><label for="edUrl">${t('搜索网址')}</label>${icon('link')}<input id="edUrl" name="url" type="text" autocomplete="off" spellcheck="false" placeholder="https://github.com/search?q=%s" value="${esc(url)}" required></div>
      <p class="sd-help">${t('用 {code} 代表搜索词。', { code: '<code>%s</code>' })}</p>
      <p class="sd-error" hidden></p>
      <div class="sd-actions"><button type="button" class="btn text state" value="cancel">${t('取消')}</button><button type="submit" class="btn filled state" value="ok">${t('保存')}</button></div>
    </form>`;
    document.body.append(dlg);
    const form = dlg.querySelector('form');
    const err = dlg.querySelector('.sd-error');
    let result = null;
    form.addEventListener('submit', (e) => {
      let raw = form.url.value.trim();
      if (raw && !/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) raw = `https://${raw}`;
      const u = cleanEngineUrl(raw);
      const nm = form.name.value.trim();
      if (!nm || !u) {
        e.preventDefault();
        err.textContent = !nm ? t('请填写名称') : t('网址无效，需以 http(s) 开头并包含 %s');
        err.hidden = false;
        (!nm ? form.name : form.url).focus();
        return;
      }
      result = { name: nm, url: u };
    });
    dlg.querySelector('[value="cancel"]').addEventListener('click', () => dlg.close());
    dlg.addEventListener('close', () => {
      dlg.remove();
      resolve(result);
    });
    dlg.showModal();
    form.name.focus();
  });
}

export function cardSearchBehavior(s) {
  return `<section class="card">
    <h3 class="card-title">${t('搜索框')}</h3>
    ${switchRow('suggestEnabled', s, { icon: 'search', title: '搜索联想', sub: '显示搜索引擎的建议', titleText: '搜索联想' })}
    ${switchRow(
      'siteComplete',
      { siteComplete: !!s.siteComplete && topSitesAccess },
      {
        icon: 'open',
        title: '补全常去的网站',
        sub: '像地址栏一样：输入网址开头的几个字母，补全浏览器里最常访问的网站，回车直接打开。打开时，浏览器会请你允许读取这份列表',
        titleText: '补全常去的网站',
      },
    )}
    ${switchRow('calcEnabled', s, { icon: 'calculate', title: '计算与货币换算', sub: '输入算式或金额时，第一条显示结果，点一下即可复制', titleText: '计算与货币换算' })}
    ${row({
      icon: 'currency',
      title: '默认换算成',
      control: `<select class="select" data-key="currencyTarget" aria-label="${t('默认换算成')}">${[
        ['auto', t('自动（{name}）', { name: currencyName(autoCurrency()) })],
        ...TARGET_CURRENCIES.map((c) => [c, `${currencyName(c)} · ${c}`]),
      ]
        .map(([v, label]) => `<option value="${v}" ${s.currencyTarget === v ? 'selected' : ''}>${esc(label)}</option>`)
        .join('')}</select>`,
    })}
    ${switchRow('tabSwitchEngine', s, { icon: 'swap', title: '按 Tab 切换引擎', sub: 'Shift+Tab 反向切换', titleText: '按 Tab 切换引擎' })}
    ${switchRow('openInNewTab', s, { icon: 'open', title: '在新标签页打开结果', sub: '⌘/Ctrl+回车：后台打开', titleText: '在新标签页打开结果' })}
    ${
      canFocusOnOpen
        ? switchRow('focusOnOpen', s, {
            icon: 'edit',
            title: '打开新标签页时聚焦搜索框',
            sub: '起始页会自己重新载入一次，从地址栏拿回光标；之后地址栏显示的是起始页的网址',
            titleText: '打开新标签页时聚焦搜索框',
          })
        : ''
    }
  </section>`;
}

// ------------------------------------------------------------------ 面板
// 「根据浏览记录推荐」要读取浏览器的最常访问列表（topSites 权限）：开关显示的是「打开了，而且有权限」。
// 页面渲染前先用 loadTopSitesAccess() 取一次。
let topSitesAccess = false;
export async function loadTopSitesAccess() {
  topSitesAccess = await hasTopSitesAccess();
  return topSitesAccess;
}

const PANEL_ICONS = { sites: 'apps', weather: 'cloud', notes: 'task' };
const PANEL_SUBS = {
  sites: '浏览器里最常访问的网站与你固定的网站',
  weather: '更详细的天气卡片；需要先开启天气',
  notes: '待办事项与便签，只保存在本机',
};

export function cardPanels(s) {
  const n = s.panelOrder.length;
  const rows = s.panelOrder
    .map((id, i) => {
      const on = s.panelEnabled[id] !== false;
      return `<li class="order-row${on ? '' : ' off'}" draggable="true" data-id="${id}">
        <span class="drag" aria-hidden="true">${icon('drag')}</span>
        <span class="rank">${icon(PANEL_ICONS[id], 'sm')}</span>
        <span class="row-text"><span class="row-title">${t(PANEL_NAMES[id])}</span><span class="row-sub">${t(PANEL_SUBS[id])}</span></span>
        <button type="button" class="icon-btn sm state" data-action="order-up" data-id="${id}" aria-label="${esc(t('上移 {name}', { name: t(PANEL_NAMES[id]) }))}" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button type="button" class="icon-btn sm state" data-action="order-down" data-id="${id}" aria-label="${esc(t('下移 {name}', { name: t(PANEL_NAMES[id]) }))}" ${i === n - 1 ? 'disabled' : ''}>${icon('down')}</button>
        ${actionSwitch('panel-toggle', on, t('显示{name}', { name: t(PANEL_NAMES[id]) }), `data-id="${id}"`)}
      </li>`;
    })
    .join('');
  return `<section class="card">
    <h3 class="card-title">${t('搜索框下方的面板')}</h3>
    <p class="card-desc">${t('聚焦搜索框时显示，输入后隐藏。可排序与开关。')}</p>
    <ol class="order-list" data-order="panelOrder">${rows}</ol>
  </section>`;
}

/** compact：欢迎页用，只有「根据浏览记录推荐」和「显示几行」 */
export function cardQuickSites(s, { compact = false } = {}) {
  const list = s.quickSites || [];
  const rows = list
    .map(
      (x, i) => `<li class="site-row" data-i="${i}">${avatarHtml(x.url, x.title)}
        <span class="row-text"><span class="row-title">${esc(x.title)}</span><span class="row-sub">${esc(siteKey(x.url))}</span></span>
        <button type="button" class="icon-btn sm state" data-action="site-up" aria-label="${t('上移')}" ${i === 0 ? 'disabled' : ''}>${icon('up')}</button>
        <button type="button" class="icon-btn sm state" data-action="site-down" aria-label="${t('下移')}" ${i === list.length - 1 ? 'disabled' : ''}>${icon('down')}</button>
        <button type="button" class="icon-btn sm state" data-action="site-edit" aria-label="${t('编辑')}">${icon('edit')}</button>
        <button type="button" class="icon-btn sm state" data-action="site-del" aria-label="${t('移除')}">${icon('delete')}</button>
      </li>`,
    )
    .join('');
  const hidden = historyStats().hidden;
  return `<section class="card">
    <h3 class="card-title">${t('常用网站')}</h3>
    ${switchRow(
      'quickAuto',
      { quickAuto: !!s.quickAuto && topSitesAccess },
      {
        icon: 'restore',
        title: '根据浏览记录推荐',
        sub: '推荐浏览器里最常访问的网站。打开时，浏览器会请你允许读取这份列表；只在本机使用',
        titleText: '根据浏览记录推荐',
      },
    )}
    ${row({ icon: 'apps', title: '显示几行', sub: '常用网站最多显示几行', control: segHtml('quickRows', [[1, '1'], [2, '2'], [3, '3'], [4, '4']], s.quickRows) })}
    ${compact ? '</section>' : ''}${
      compact ? '' : hidden
        ? row({
            tag: 'button',
            attrs: 'type="button" data-action="sites-unhide"',
            icon: 'visibility',
            title: '恢复不再推荐的网站',
            sub: t('已有 {n} 个网站不再推荐', { n: hidden }),
          })
        : ''
    }${
      compact
        ? ''
        : `
    <div class="row two">${icon('pin')}<span class="row-text"><span class="row-title">${t('固定的网站')}</span><span class="row-sub">${t('始终排在最前')}</span></span>
      <button type="button" class="btn tonal state" data-action="site-add">${icon('add')}${t('添加')}</button></div>
    ${list.length ? `<ul class="site-list">${rows}</ul>` : `<p class="card-desc empty-note">${t('还没有固定的网站。也可以在起始页的网站图标上点“⋮”固定。')}</p>`}
  </section>`
    }`;
}

export function cardNotes(s) {
  const d = notesData();
  const open = d.todos.filter((x) => !x.done).length;
  return `<section class="card">
    <h3 class="card-title">${t('待办与便签')}</h3>
    ${row({ icon: 'task', title: '显示内容', control: segHtml('notesShow', [['both', '两者'], ['todo', '只看待办'], ['note', '只看便签']], s.notesShow) })}
    ${switchRow('todoHideDone', s, { icon: 'check', title: '隐藏已完成的待办', titleText: '隐藏已完成的待办' })}
    ${row({
      icon: 'shield',
      title: '保存在本机',
      sub: t('目前有 {todos} 项未完成的待办、{notes} 张便签。数据不会上传，也不会随账号同步。', { todos: open, notes: d.notes.length }),
    })}
  </section>`;
}

export function cardHistory(s) {
  const st = historyStats();
  return `<section class="card">
    <h3 class="card-title">${t('搜索记录')}</h3>
    ${switchRow('recordHistory', s, {
      icon: 'restore',
      title: '记住搜过的词',
      sub: '输入时把搜过的词排在前面；只记录在起始页搜过的词，只保存在本机',
      titleText: '记住搜过的词',
    })}
    ${row({
      tag: 'button',
      attrs: 'type="button" data-action="history-clear"',
      icon: 'delete',
      title: '清除搜索记录',
      sub: `<span data-history-stats>${t('已记录 {queries} 条搜索', { queries: st.queries })}</span>`,
    })}
  </section>`;
}

// ------------------------------------------------------------------ 翻译
export function cardTranslate(s, { compact = false } = {}) {
  return `<section class="card">
    <h3 class="card-title">${t('英文自动翻译')}</h3>
    ${switchRow('translateEnabled', { translateEnabled: s.translateEnabled ?? !isEn() }, {
      icon: 'translate',
      title: '英文自动翻译',
      sub: '译文置于建议首位，点击搜索“原文 + 译文”',
      titleText: '英文自动翻译',
    })}
    ${
      compact
        ? ''
        : `${row({ icon: 'globe', title: '翻译服务', sub: '自动：优先谷歌，不可用时改用必应', control: segHtml('translateProvider', [['auto', '自动'], ['google', '谷歌'], ['bing', '必应']], s.translateProvider) })}
    ${row({
      icon: 'arrowRight',
      title: '译成',
      control: `<select class="select" data-key="translateTarget" aria-label="${t('目标语言')}">${TARGETS.map(
        ([v]) => `<option value="${v}" ${s.translateTarget === v ? 'selected' : ''}>${esc(targetName(v))}</option>`,
      ).join('')}</select>`,
    })}`
    }
  </section>`;
}

export function cardBingKey(secrets) {
  return `<section class="card">
    <h3 class="card-title">${t('必应翻译密钥')}</h3>
    <p class="card-desc">${t('必应翻译通过 Azure Translator API 调用，需填写密钥（免费层每月 200 万字符）。未填写时仅使用谷歌翻译。密钥仅存本机，不同步。')}</p>
    <div class="fields">
      <div class="field"><label for="msKey">${t('密钥')}</label>${icon('key')}<input id="msKey" type="password" autocomplete="off" spellcheck="false" data-secret="msKey" value="${esc(secrets.msKey || '')}" placeholder="Ocp-Apim-Subscription-Key"></div>
      <div class="field"><label for="msRegion">${t('区域（可选）')}</label>${icon('globe')}<input id="msRegion" type="text" autocomplete="off" spellcheck="false" data-secret="msRegion" value="${esc(secrets.msRegion || '')}" placeholder="${t('例如 eastasia')}"></div>
    </div>
    <div class="card-actions"><span class="test-result" data-result="translate"></span><button type="button" class="btn text state" data-action="test-google">${t('测试谷歌翻译')}</button><button type="button" class="btn tonal state" data-action="test-bing">${t('测试必应翻译')}</button></div>
  </section>`;
}

// ------------------------------------------------------------------ 书签
export function cardBookmarks(s, stats) {
  const statLine = !hasBookmarks
    ? t('未获得书签权限')
    : stats
      ? t('已收录 {count} 个书签，生成 {synonyms} 个关联词', stats)
      : t('正在读取书签…');
  return `<section class="card">
    <h3 class="card-title">${t('书签联想')}</h3>
    ${switchRow('bookmarksEnabled', s, {
      icon: 'bookmark',
      title: '书签联想',
      sub: '在建议中匹配书签及其近义词，本地处理',
      titleText: '书签联想',
    })}
    <div class="row two">${icon('wave')}<span class="row-text"><span class="row-title">${t('索引')}</span><span class="row-sub" data-stats>${statLine}</span></span>
      <button type="button" class="btn text state" data-action="view-index">${t('查看')}</button>
      <button type="button" class="btn text state" data-action="reindex">${t('重建')}</button>
    </div>
  </section>`;
}

export function cardSynonyms(s) {
  return `<section class="card">
    <h3 class="card-title">${t('自定义近义词')}</h3>
    <p class="card-desc">${t('每行一组，词之间用逗号或空格分隔。例如：')}<code>${t('摸鱼, 划水, 休息')}</code></p>
    <div class="fields"><div class="field"><textarea data-key="customSynonyms" rows="4" spellcheck="false" aria-label="${t('自定义近义词')}">${esc(
      s.customSynonyms,
    )}</textarea></div></div>
  </section>`;
}

// 补全常去的网站：和「根据浏览记录推荐」共用读取最常访问列表的权限（打开时浏览器会问），有权限才显示为打开
const siteCompleteRow = (s) =>
  switchRow(
    'siteComplete',
    { siteComplete: !!s.siteComplete && topSitesAccess },
    {
      icon: 'open',
      title: '补全常去的网站',
      sub: '像地址栏一样：输入网址开头的几个字母就补全，回车直接打开。打开时，浏览器会请你允许读取最常访问列表',
      titleText: '补全常去的网站',
    },
  );
// 打开新标签页时聚焦搜索框：Firefox 里做不到，不显示
const focusOnOpenRow = (s) =>
  canFocusOnOpen
    ? switchRow('focusOnOpen', s, {
        icon: 'edit',
        title: '打开新标签页时聚焦搜索框',
        sub: '打开就能直接打字。起始页会自己重新载入一次，从地址栏拿回光标',
        titleText: '打开新标签页时聚焦搜索框',
      })
    : '';

/** 欢迎页最后一步：输入时的各种建议 */
export function cardSmart(s) {
  return `<section class="card">
    <h3 class="card-title">${t('更聪明的建议')}</h3>
    ${siteCompleteRow(s)}
    ${switchRow('calcEnabled', s, { icon: 'calculate', title: '计算与货币换算', sub: '输入算式或金额时，第一条显示结果，点一下即可复制', titleText: '计算与货币换算' })}
    ${switchRow('translateEnabled', { translateEnabled: s.translateEnabled ?? !isEn() }, { icon: 'translate', title: '英文自动翻译', sub: '译文置于建议首位', titleText: '英文自动翻译' })}
    ${switchRow('bookmarksEnabled', s, { icon: 'bookmark', title: '书签联想', sub: '匹配书签及近义词，本地处理', titleText: '书签联想' })}
    ${switchRow('suggestEnabled', s, { icon: 'search', title: '搜索联想', sub: '显示搜索引擎的建议', titleText: '搜索联想' })}
    ${switchRow('recordHistory', s, { icon: 'restore', title: '记住搜过的词', sub: '输入时排在前面，只保存在本机', titleText: '记住搜过的词' })}
    ${focusOnOpenRow(s)}
  </section>`;
}

/** 更新后的「新功能」：搜索框新增的两项 */
export function cardNewSearch(s) {
  return `<section class="card">
    <h3 class="card-title">${t('搜索框')}</h3>
    ${siteCompleteRow(s)}
    ${focusOnOpenRow(s)}
  </section>`;
}

// ------------------------------------------------------------------ 一言
export function cardHitokoto(s, customText = '') {
  const chips = HITOKOTO_TYPES.map(
    ([v, l]) =>
      `<button type="button" class="chip state" data-action="hito-type" data-type="${v}" aria-pressed="${s.hitokotoTypes.includes(v)}">${t(l)}</button>`,
  ).join('');
  const n = parseCustomQuotes(customText).length;
  return `<section class="card" data-card="hitokoto">
    <h3 class="card-title">${t('一言')}</h3>
    ${switchRow('hitokotoEnabled', s, {
      icon: 'quote',
      title: '一言',
      sub: '显示于日期下方，点击切换',
      titleText: '一言',
    })}
    <div class="sub-panel" ${s.hitokotoEnabled ? '' : 'hidden'}>
      ${row({ icon: 'tune', title: '内容来源', control: segHtml('hitokotoSource', HITOKOTO_SOURCES, s.hitokotoSource) })}
      <div class="row-extra" ${s.hitokotoSource === 'custom' ? 'hidden' : ''}><div class="chips">${chips}</div></div>
      <div class="row-extra" ${s.hitokotoSource === 'api' ? 'hidden' : ''}>
        <div class="field quotes"><label for="quotes">${t('我的句子（每行一句）')}</label><textarea id="quotes" rows="5" spellcheck="false" data-quotes placeholder="${t('生活明朗，万物可爱。&#10;知行合一。——王阳明')}">${esc(customText)}</textarea></div>
        <p class="field-help">${t('在句末用“——”写上作者或出处。')}<span data-quote-count>${n ? t('共 {n} 句', { n }) : ''}</span></p>
      </div>
      <div class="row-extra preview" data-preview="hitokoto"><span class="muted">${t('预览加载中…')}</span></div>
    </div>
  </section>`;
}

// ------------------------------------------------------------------ 天气
function locationLabel(loc) {
  if (!loc) return t('尚未设置位置');
  return loc.auto ? t('使用当前位置') : `${loc.name}${loc.detail ? ` · ${loc.detail}` : ''}`;
}

const PROVIDER_INFO = {
  'open-meteo': { tag: '免费 · 无需注册', desc: '全球覆盖，开箱即用。' },
  qweather: { tag: '需要免费注册', desc: '国内数据更精细，可精确到区县。' },
};

/** guide：欢迎页里使用，直接展开并指导选择天气来源。 */
export function cardWeather(s, secrets = {}, { guide = false } = {}) {
  const providers = PROVIDERS.map(
    ([v, name]) => `<label class="provider${s.weatherProvider === v ? ' on' : ''}">
      <input class="radio" type="radio" name="weatherProvider" data-key="weatherProvider" value="${v}" ${s.weatherProvider === v ? 'checked' : ''}>
      <span class="pv-text"><span class="pv-name">${t(name)}<span class="pv-tag">${t(PROVIDER_INFO[v].tag)}</span></span><span class="pv-desc">${t(PROVIDER_INFO[v].desc)}</span></span>
    </label>`,
  ).join('');
  const qw = s.weatherProvider === 'qweather';
  return `<section class="card" data-card="weather">
    <h3 class="card-title">${t('天气')}</h3>
    ${switchRow('weatherEnabled', s, {
      icon: 'cloud',
      title: '显示天气',
      sub: '每 30 分钟更新',
      titleText: '天气',
    })}
    <div class="sub-panel" ${s.weatherEnabled || guide ? '' : 'hidden'}>
      <div class="row two">${icon('globe')}<span class="row-text"><span class="row-title">${t('数据来源')}</span><span class="row-sub">${t('可随时切换')}</span></span></div>
      <div class="row-extra providers">${providers}</div>
      <div class="row-extra qw" ${qw ? '' : 'hidden'}>
        <ol class="steps">
          <li>${t('打开 {link}，注册并登录（免费订阅即可）', { link: `<a href="https://console.qweather.com/" target="_blank" rel="noopener noreferrer">${t('和风天气控制台')}</a>` })}</li>
          <li>${t('在“项目管理”里创建项目，凭据选 {key}，复制生成的 KEY', { key: '<b>API KEY</b>' })}</li>
          <li>${t('在控制台的“设置”里找到你的 {host}（形如 {example}）', { host: '<b>API Host</b>', example: '<code>abc123xyz.re.qweatherapi.com</code>' })}</li>
          <li>${t('把两项填到下面，点“测试连接”')}</li>
        </ol>
        <div class="fields">
          <div class="field"><label for="qwHost">API Host</label>${icon('globe')}<input id="qwHost" type="text" autocomplete="off" spellcheck="false" data-secret="qwHost" value="${esc(secrets.qwHost || '')}" placeholder="abc123xyz.re.qweatherapi.com"></div>
          <div class="field"><label for="qwKey">API KEY</label>${icon('key')}<input id="qwKey" type="password" autocomplete="off" spellcheck="false" data-secret="qwKey" value="${esc(secrets.qwKey || '')}" placeholder="${t('在控制台复制')}"></div>
        </div>
        <div class="card-actions inline"><span class="test-result" data-result="qweather">${t('凭据只保存在本机，不会同步')}</span><button type="button" class="btn tonal state" data-action="test-qweather">${t('测试连接')}</button></div>
      </div>
      ${row({ icon: 'place', title: '位置', sub: `<span data-loc>${esc(locationLabel(s.weatherLocation))}</span>`, control: `<button type="button" class="btn tonal state" data-action="locate">${icon('myLocation')}${t('定位')}</button>` })}
      <div class="row-extra">
        <div class="field city"><label for="citySearch">${t('或搜索城市')}</label>${icon('search')}<input id="citySearch" type="text" autocomplete="off" spellcheck="false" placeholder="${t('例如：杭州')}" data-city></div>
        <div class="city-results" data-city-results hidden></div>
      </div>
      ${row({ icon: 'tune', title: '温度单位', control: segHtml('weatherUnit', [['c', '°C'], ['f', '°F']], s.weatherUnit) })}
      ${guide ? '' : switchRow('weatherInline', s, { icon: 'schedule', title: '在日期旁显示', sub: '关闭后仅在天气卡片中显示', titleText: '在日期旁显示' })}
      <div class="row-extra preview" data-preview="weather"></div>
    </div>
  </section>`;
}

// ------------------------------------------------------------------ 常规
export function cardData() {
  return `<section class="card">
    <h3 class="card-title">${t('数据')}</h3>
    ${row({ tag: 'button', attrs: 'type="button" data-action="export"', icon: 'download', title: '导出数据', sub: '设置、待办与便签、搜索记录、壁纸等，保存为一个备份文件' })}
    ${row({ tag: 'button', attrs: 'type="button" data-action="import"', icon: 'upload', title: '导入数据', sub: '从备份文件恢复，会替换当前的数据' })}
    ${row({ tag: 'button', attrs: 'type="button" data-action="welcome"', icon: 'restore', title: '重新打开欢迎页', sub: '重新进行初始设置' })}
    ${row({ tag: 'button', attrs: 'type="button" data-action="reset"', icon: 'refresh', title: '恢复默认设置', sub: '不影响壁纸、便签与搜索记录' })}
    ${row({ tag: 'button', attrs: 'type="button" data-action="wipe" data-tone="danger"', icon: 'deleteForever', title: '删除全部数据', sub: '永久删除起始页保存的所有数据，需要等待 30 秒确认' })}
  </section>`;
}

// ================================================================== 交互绑定
function parseValue(v) {
  if (v === 'true') return true;
  if (v === 'false') return false;
  if (/^\d+$/.test(v)) return Number(v);
  return v;
}

let indexCache = null;
export async function getIndexStats(force = false) {
  if (!hasBookmarks) return null;
  if (!indexCache || force) {
    indexCache = buildIndex(await getBookmarkTree(), settings().customSynonyms);
  }
  return indexCache;
}

function refreshPingCells(root) {
  for (const el of root.querySelectorAll('[data-ping]')) {
    if (el.closest('.order-row.off')) continue; // 未启用的引擎不检测
    el.innerHTML = pingCell(el.dataset.ping);
  }
}

async function renderHitoPreview(root) {
  const box = root.querySelector('[data-preview="hitokoto"]');
  if (!box || box.closest('[hidden]')) return;
  box.innerHTML = `<span class="muted">${t('预览加载中…')}</span>`;
  try {
    const q = await nextQuote(settings(), await loadCustomQuotes(), { fresh: true });
    if (!q) {
      box.innerHTML = `<span class="muted">${t('还没有写句子，在上面每行写一句')}</span>`;
      return;
    }
    const from = q.who && q.from ? `${q.who}《${q.from}》` : q.from ? `《${q.from}》` : q.who; // i18n-ignore
    box.innerHTML = `<blockquote>${esc(q.text)}${from ? `<cite>— ${esc(from)}</cite>` : ''}</blockquote>
      <button type="button" class="icon-btn sm state" data-action="hito-refresh" aria-label="${t('换一句')}">${icon('refresh')}</button>`;
  } catch {
    box.innerHTML = `<span class="muted">${t('暂时无法连接 hitokoto.cn')}</span>`;
  }
}

async function renderWeatherPreview(root) {
  const box = root.querySelector('[data-preview="weather"]');
  if (!box || box.closest('[hidden]')) return;
  const s = settings();
  if (!s.weatherLocation) {
    box.innerHTML = `<span class="muted">${t('点击“定位”，或搜索并选择一个城市')}</span>`;
    return;
  }
  if (!s.weatherEnabled) {
    box.innerHTML = `<span class="muted">${t('打开“显示天气”后可以看到预览')}</span>`;
    return;
  }
  box.innerHTML = `<span class="muted">${t('正在获取天气…')}</span>`;
  try {
    const w = await getWeather(s);
    box.innerHTML = `<div class="wx-preview">${weatherArt(w.now.icon, 'lg')}<span class="big">${formatTemp(w.now.temp)}</span><span>${esc(
      w.now.text,
    )}<br><span class="muted">${t('最高 {max} · 最低 {min}', { max: formatTemp(w.today?.max), min: formatTemp(w.today?.min) })} · ${esc(w.source)}${
      w.fallback ? t('（和风天气未配置）') : ''
    }</span></span></div>`;
  } catch (e) {
    box.innerHTML = `<span class="muted">${esc(e?.code === 1 ? t('定位被拒绝，请改为搜索城市') : uiMessage(e, t('暂时无法获取天气')))}</span>`;
  }
}

async function renderWallpaperThumb(root) {
  const thumb = root.querySelector('[data-wp-thumb]');
  if (!thumb || thumb.classList.contains('empty')) return;
  const src = await previewSrc();
  const img = thumb.querySelector('.img');
  if (img && src) img.style.backgroundImage = `url("${src}")`;
}

function showIndexDialog(index) {
  const dlg = document.createElement('dialog');
  dlg.className = 'md-dialog index-dialog';
  const listHtml = (filter = '') => {
    const f = filter.trim().toLowerCase();
    const items = index.items.filter(
      (it) => !f || it.tTitle.includes(f) || it.host.includes(f) || [...it.syn.keys(), ...it.tags].some((w) => w.includes(f)),
    );
    return (
      items
        .slice(0, 200)
        .map(
          (it) => `<li><div class="ix-title">${esc(it.title)}</div><div class="ix-host">${esc(it.host)}${
            it.folder ? ` · ${esc(it.folder)}` : ''
          }</div><div class="ix-tags">${[...it.tags]
            .map((w) => `<span class="tag strong">${esc(w)}</span>`)
            .join('')}${[...it.syn.keys()]
            .slice(0, 14)
            .map((w) => `<span class="tag">${esc(w)}</span>`)
            .join('')}</div></li>`,
        )
        .join('') || `<li class="muted">${t('没有匹配的书签')}</li>`
    );
  };
  dlg.innerHTML = `<div class="ix">
    <header class="ix-head"><h2 class="headline-small">${t('书签索引')}</h2><button type="button" class="icon-btn state" data-close aria-label="${t('关闭')}">${icon('close')}</button></header>
    <p class="card-desc">${t('深色为主题词，浅色为近义词。共 {n} 个书签。', { n: index.stats.count })}</p>
    <div class="field"><label for="ixFilter">${t('筛选')}</label>${icon('search')}<input id="ixFilter" type="text" autocomplete="off" placeholder="${t('输入关键词或近义词')}"></div>
    <ul class="ix-list">${listHtml()}</ul>
  </div>`;
  document.body.append(dlg);
  dlg.showModal();
  dlg.querySelector('#ixFilter').addEventListener(
    'input',
    debounce((e) => (dlg.querySelector('.ix-list').innerHTML = listHtml(e.target.value)), 120),
  );
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) dlg.close();
  });
  dlg.addEventListener('close', () => dlg.remove());
}

/** 把列表里的第 i 项上移（d = -1）或下移（d = 1）。 */
function moveItem(list, i, d) {
  const j = i + d;
  if (i < 0 || j < 0 || j >= list.length) return null;
  const next = [...list];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/**
 * root：容器；rerender()：需要整体刷新时调用（例如顺序变化）。
 */
export function bindSettings(root, { rerender, onWelcome } = {}) {
  const save = async (patch, refresh = false) => {
    await updateSettings(patch);
    if (refresh) rerender?.();
  };

  const busy = async (btn, fn) => {
    btn.disabled = true;
    try {
      return await fn();
    } finally {
      btn.disabled = false;
    }
  };

  // ---------------------------------------------------------------- 壁纸
  async function applyWallpaper(type, fn) {
    const card = root.querySelector('[data-card="wallpaper"]');
    card?.classList.add('loading');
    try {
      const res = await fn();
      if (type === 'url' && res && res.analyzed === false) snackbar('已设置；该图片不支持自动配色');
    } catch (err) {
      snackbar(uiMessage(err, t('暂时无法设置这张壁纸')));
    } finally {
      card?.classList.remove('loading');
      rerender?.();
    }
  }
  const saveLook = debounce((patch) => setLook(patch), 250);

  function syncWeatherSwitch() {
    const sw = root.querySelector('input[role="switch"][data-key="weatherEnabled"]');
    if (sw) sw.checked = !!settings().weatherEnabled;
    const panel = sw?.closest('.card')?.querySelector('.sub-panel');
    if (panel && settings().weatherEnabled) panel.hidden = false;
  }

  // ---------------------------------------------------------------- 开关、单选、下拉、文本
  root.addEventListener('change', async (e) => {
    const el = e.target;
    // 根据浏览记录推荐、补全常去的网站：都要读取浏览器的最常访问列表。
    // 打开时先向浏览器要权限（要在这次操作里直接调用，前面不能 await），另一项还关着就提议一起打开；两项都关了才交还权限
    if (el.matches('input[role="switch"][data-key="quickAuto"], input[role="switch"][data-key="siteComplete"]')) {
      const key = el.dataset.key;
      if (el.checked) {
        const granted = await requestTopSitesAccess();
        topSitesAccess = granted;
        if (!granted) {
          el.checked = false;
          snackbar(key === 'quickAuto' ? '没有得到授权，常用网站只显示你固定的网站' : '没有得到授权，搜索框不会补全网址');
          return;
        }
        await save({ [key]: true });
        offerPartner(settings(), key);
      } else {
        await save({ [key]: false });
        const s = settings();
        if (!s.quickAuto && !s.siteComplete) {
          topSitesAccess = false;
          await releaseTopSitesAccess();
        }
      }
      return;
    }
    // 开启 ConConnect：浏览器默认排第一，推荐的引擎排在它后面，并立即检测一遍
    if (el.matches('input[role="switch"][data-key="pingEnabled"]')) {
      const s = settings();
      await save(el.checked ? { pingEnabled: true, ...conConnectEngines(s) } : { pingEnabled: false }, true);
      if (el.checked) for (const id of enabledEngines(settings())) pingEngine(id, s.pingTimeout, { force: true });
      root.querySelector('input[role="switch"][data-key="pingEnabled"]')?.focus();
      return;
    }
    if (el.matches('input[role="switch"][data-key]')) {
      const key = el.dataset.key;
      await save({ [key]: el.checked });
      if (key === 'showSeconds') {
        for (const face of root.querySelectorAll('.clock-choice .clock-face')) face.innerHTML = clockPreview(el.checked);
      }
      const panel = el.closest('.card')?.querySelector('.sub-panel');
      if (panel && !el.closest('.sub-panel')) {
        const guide = !!root.closest('.wl');
        if (!(guide && key === 'weatherEnabled')) panel.hidden = !el.checked;
        if (el.checked && key === 'hitokotoEnabled') renderHitoPreview(root);
        if (key === 'weatherEnabled') renderWeatherPreview(root);
      }
      return;
    }
    if (el.matches('input[role="switch"][data-action="engine-toggle"]')) {
      const s = settings();
      const id = el.dataset.id;
      const enabled = { ...s.engineEnabled, [id]: el.checked };
      if (!s.engineOrder.some((x) => enabled[x] !== false)) {
        el.checked = true;
        snackbar('至少保留一个搜索引擎');
        return;
      }
      await save({ engineEnabled: enabled }, true);
      if (el.checked) pingEngine(id, s.pingTimeout, { force: true });
      return;
    }
    if (el.matches('input[role="switch"][data-action="panel-toggle"]')) {
      el.closest('.order-row')?.classList.toggle('off', !el.checked);
      await save({ panelEnabled: { ...settings().panelEnabled, [el.dataset.id]: el.checked } });
      return;
    }
    if (el.matches('input[role="switch"][data-action="wp-adapt"]')) {
      await setLook({ adapt: el.checked });
      rerender?.();
      return;
    }
    if (el.matches('input[type="radio"][data-key]')) {
      await save({ [el.dataset.key]: parseValue(el.value) }, el.dataset.key === 'weatherProvider');
      return;
    }
    if (el.matches('select[data-key]')) {
      await save({ [el.dataset.key]: el.value });
      return;
    }
    if (el.matches('textarea[data-key]')) {
      await save({ [el.dataset.key]: el.value });
      indexCache = null;
      const groups = parseCustomSynonyms(el.value).length;
      snackbar(groups ? t('已保存 {n} 组近义词', { n: groups }) : t('已清空自定义近义词'));
      return;
    }
    if (el.matches('textarea[data-quotes]')) {
      await saveCustomQuotes(el.value);
      const n = parseCustomQuotes(el.value).length;
      const out = root.querySelector('[data-quote-count]');
      if (out) out.textContent = n ? t('共 {n} 句', { n }) : '';
      snackbar(n ? t('已保存 {n} 句', { n }) : t('已清空我的句子'));
      renderHitoPreview(root);
      return;
    }
    if (el.matches('input[data-secret]')) {
      let v = el.value.trim();
      if (el.dataset.secret === 'qwHost' && v) {
        const h = cleanHost(v);
        if (!h) {
          snackbar('API Host 格式不正确，应类似 abc123xyz.re.qweatherapi.com');
          return;
        }
        v = h;
        el.value = h;
      }
      await setSecret(el.dataset.secret, v);
      snackbar('已保存到本机');
      if (el.dataset.secret.startsWith('qw')) renderWeatherPreview(root);
      return;
    }
    if (el.matches('input[type="color"][data-action="seed-custom"]')) {
      if (wallpaper().adapt && hasWallpaper()) await setLook({ adapt: false });
      await save({ seedColor: el.value }, true);
      return;
    }
    if (el.matches('input[data-wp-file]') && el.files?.[0]) {
      const file = el.files[0];
      el.value = '';
      applyWallpaper('upload', () => setUpload(file));
      return;
    }
  });

  // 滑块：拖动时实时预览，停下后保存；城市搜索
  root.addEventListener('input', (e) => {
    const el = e.target;
    if (el.matches('[data-wp-look]')) {
      const k = el.dataset.wpLook;
      const v = Number(el.value);
      const out = root.querySelector(`[data-out="${k}"]`);
      if (out) out.textContent = k === 'dim' ? `${v}%` : `${v}px`;
      const thumb = root.querySelector('[data-wp-thumb]');
      if (thumb) thumb.style.setProperty(k === 'dim' ? '--dim' : '--blur', k === 'dim' ? String(v / 100) : `${(v / 6).toFixed(1)}px`);
      saveLook({ [k]: v });
    } else if (el.matches('[data-city]')) {
      searchCity(el);
    }
  });

  // ---------------------------------------------------------------- 按钮
  root.addEventListener('click', async (e) => {
    const segBtn = e.target.closest('[data-seg] > button');
    if (segBtn) {
      const seg = segBtn.closest('[data-seg]');
      const name = seg.dataset.seg;
      const value = parseValue(segBtn.dataset.value);
      if (name === 'wpType') {
        const w = wallpaper();
        if (value === 'upload') {
          root.querySelector('input[data-wp-file]')?.click();
          return;
        }
        if (value === 'url') {
          const urlRow = root.querySelector('[data-wp-url-row]');
          if (urlRow) urlRow.hidden = false;
          root.querySelector('[data-wp-url]')?.focus();
          return;
        }
        if (value === w.type && value !== 'bing') return;
        for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === segBtn));
        applyWallpaper(value, () => (value === 'none' ? setNone() : setBing({ force: true })));
        return;
      }
      for (const b of seg.querySelectorAll('button')) b.setAttribute('aria-pressed', String(b === segBtn));
      await save({ [name]: value }, name === 'hitokotoSource');
      if (name === 'weatherUnit') renderWeatherPreview(root);
      return;
    }
    const a = e.target.closest('[data-action]');
    if (!a || a.matches('input')) return;
    const s = settings();
    const action = a.dataset.action;

    if (action === 'seed') {
      if (wallpaper().adapt && hasWallpaper()) await setLook({ adapt: false });
      await save({ seedColor: a.dataset.seed }, true);
    } else if (action === 'seed-wallpaper') {
      await setLook({ adapt: true });
      rerender?.();
    } else if (action === 'wp-pick') {
      root.querySelector('input[data-wp-file]')?.click();
    } else if (action === 'wp-url') {
      const v = root.querySelector('[data-wp-url]')?.value.trim();
      if (v) applyWallpaper('url', () => setUrl(v));
    } else if (action === 'order-up' || action === 'order-down') {
      const ol = a.closest('[data-order]');
      const key = ol.dataset.order;
      // 列表可能只显示了一部分（例如欢迎页只列出已启用的引擎）：与页面上相邻的那一项交换位置
      const shown = [...ol.querySelectorAll('.order-row')].map((x) => x.dataset.id);
      const other = shown[shown.indexOf(a.dataset.id) + (action === 'order-up' ? -1 : 1)];
      if (!other) return;
      const next = [...s[key]];
      const i = next.indexOf(a.dataset.id);
      const j = next.indexOf(other);
      [next[i], next[j]] = [next[j], next[i]];
      await save({ [key]: next }, true);
      root.querySelector(`[data-action="${action}"][data-id="${a.dataset.id}"]:not([disabled])`)?.focus();
    } else if (action === 'ping-test') {
      for (const id of enabledEngines(s)) pingEngine(id, s.pingTimeout, { force: true });
    } else if (action === 'engine-add') {
      const r = await openEngineDialog();
      if (!r) return;
      const id = `c-${Date.now().toString(36)}`;
      await save(
        { customEngines: [...s.customEngines, { id, ...r }], engineEnabled: { ...s.engineEnabled, [id]: true }, engineOrder: [...s.engineOrder, id] },
        true,
      );
      pingEngine(id, s.pingTimeout, { force: true });
    } else if (action === 'engine-edit' || action === 'engine-del') {
      const id = a.dataset.id;
      const cur = s.customEngines.find((c) => c.id === id);
      if (!cur) return;
      if (action === 'engine-edit') {
        const r = await openEngineDialog({ ...cur, heading: t('编辑搜索引擎') });
        if (r) await save({ customEngines: s.customEngines.map((c) => (c.id === id ? { id, ...r } : c)) }, true);
        return;
      }
      if (!s.engineOrder.some((x) => x !== id && s.engineEnabled[x] !== false)) {
        snackbar('至少保留一个搜索引擎');
        return;
      }
      await save({ customEngines: s.customEngines.filter((c) => c.id !== id), engineOrder: s.engineOrder.filter((x) => x !== id) }, true);
      snackbar(t('已删除“{name}”', { name: cur.name }), {
        action: t('撤销'),
        onAction: () => save({ customEngines: s.customEngines, engineOrder: s.engineOrder, engineEnabled: s.engineEnabled }, true),
      });
    } else if (action === 'site-add') {
      const r = await openSiteDialog();
      if (r) await save({ quickSites: [...settings().quickSites, r] }, true);
    } else if (action === 'site-up' || action === 'site-down' || action === 'site-edit' || action === 'site-del') {
      const i = Number(a.closest('[data-i]').dataset.i);
      const list = [...s.quickSites];
      if (action === 'site-del') {
        const [gone] = list.splice(i, 1);
        await save({ quickSites: list }, true);
        snackbar(t('已移除“{name}”', { name: gone.title }), { action: t('撤销'), onAction: () => save({ quickSites: s.quickSites }, true) });
      } else if (action === 'site-edit') {
        const r = await openSiteDialog({ ...list[i], heading: t('编辑网站') });
        if (!r) return;
        list[i] = r;
        await save({ quickSites: list }, true);
      } else {
        const next = moveItem(list, i, action === 'site-up' ? -1 : 1);
        if (next) await save({ quickSites: next }, true);
      }
    } else if (action === 'history-clear') {
      openMenu(a, [
        {
          label: '确认清除搜索记录',
          icon: 'delete',
          onSelect: async () => {
            await clearQueries();
            const out = root.querySelector('[data-history-stats]');
            if (out) out.textContent = t('已记录 {queries} 条搜索', { queries: 0 });
            snackbar('搜索记录已清除');
          },
        },
        { label: '取消', icon: 'close' },
      ]);
    } else if (action === 'sites-unhide') {
      await unhideAllSites();
      snackbar('不再推荐的网站已恢复');
      rerender?.();
    } else if (action === 'hito-type') {
      const set = new Set(s.hitokotoTypes);
      if (set.has(a.dataset.type)) set.delete(a.dataset.type);
      else set.add(a.dataset.type);
      if (!set.size) {
        snackbar('至少选择一个类别');
        return;
      }
      a.setAttribute('aria-pressed', String(set.has(a.dataset.type)));
      await save({ hitokotoTypes: HITOKOTO_TYPES.map(([v]) => v).filter((v) => set.has(v)) });
      renderHitoPreview(root);
    } else if (action === 'hito-refresh') {
      renderHitoPreview(root);
    } else if (action === 'locate') {
      await busy(a, async () => {
        try {
          await locate({ force: true });
          await save({ weatherLocation: { auto: true, name: '当前位置' }, weatherEnabled: true });
          root.querySelector('[data-loc]').textContent = locationLabel(settings().weatherLocation);
          syncWeatherSwitch();
          renderWeatherPreview(root);
        } catch (err) {
          snackbar(err?.code === 1 ? '定位被拒绝，可以改为搜索城市' : '暂时无法定位，可以改为搜索城市');
        }
      });
    } else if (action === 'pick-city') {
      const loc = {
        auto: false,
        name: a.dataset.name,
        detail: a.dataset.detail,
        lat: Number(a.dataset.lat),
        lon: Number(a.dataset.lon),
        ...(a.dataset.qid ? { id: a.dataset.qid } : {}),
      };
      await save({ weatherLocation: loc, weatherEnabled: true });
      root.querySelector('[data-loc]').textContent = locationLabel(loc);
      root.querySelector('[data-city-results]').hidden = true;
      root.querySelector('[data-city]').value = '';
      syncWeatherSwitch();
      renderWeatherPreview(root);
    } else if (action === 'test-qweather') {
      const out = root.querySelector('[data-result="qweather"]');
      out.textContent = t('测试中…');
      out.className = 'test-result';
      await busy(a, async () => {
        try {
          const host = root.querySelector('[data-secret="qwHost"]')?.value || (await getSecret('qwHost'));
          const key = root.querySelector('[data-secret="qwKey"]')?.value || (await getSecret('qwKey'));
          const w = await testQWeather({ host, key }, s.weatherLocation?.auto ? null : s.weatherLocation);
          await setSecret('qwHost', cleanHost(host));
          await setSecret('qwKey', key.trim());
          out.textContent = t('连接成功：{text} {temp}', { text: w.now.text, temp: formatTemp(w.now.temp) });
          out.classList.add('ok');
          renderWeatherPreview(root);
        } catch (err) {
          out.textContent = t('失败：{msg}', { msg: uiMessage(err, String(err?.message || err)) });
          out.classList.add('bad');
        }
      });
    } else if (action === 'reindex' || action === 'view-index') {
      const idx = await getIndexStats(true);
      const el = root.querySelector('[data-stats]');
      if (el && idx) el.textContent = t('已收录 {count} 个书签，生成 {synonyms} 个关联词', idx.stats);
      if (action === 'view-index' && idx) showIndexDialog(idx);
      else if (idx) snackbar('索引已重建');
    } else if (action === 'test-google' || action === 'test-bing') {
      const out = root.querySelector('[data-result="translate"]');
      const provider = action === 'test-google' ? 'google' : 'bing';
      out.textContent = t('测试中…');
      out.className = 'test-result';
      try {
        const [key, region] = await Promise.all([getSecret('msKey'), getSecret('msRegion')]);
        if (provider === 'bing' && !key) throw uiError(t('请先填写密钥'));
        const text = await testProvider(provider, { key, region, target: s.translateTarget });
        out.textContent = `“Hello, world” → ${text}`;
        out.classList.add('ok');
      } catch (err) {
        out.textContent = t('失败：{msg}', { msg: String(err?.message || err) });
        out.classList.add('bad');
      }
    } else if (action === 'welcome') {
      await save({ onboarded: false });
      onWelcome?.();
    } else if (action === 'export') {
      openExportDialog();
    } else if (action === 'import') {
      pickBackup();
    } else if (action === 'wipe') {
      openWipeDialog();
    } else if (action === 'reset') {
      openMenu(a, [
        {
          label: '确认恢复默认设置',
          icon: 'refresh',
          onSelect: async () => {
            await resetSettings();
            await storage.remove('local', 'secrets');
            rerender?.();
            snackbar('已恢复默认设置');
          },
        },
        { label: '取消', icon: 'close' },
      ]);
    }
  });

  // 城市搜索
  const searchCity = debounce(async (input) => {
    const results = root.querySelector('[data-city-results]');
    const q = input.value.trim();
    if (!q) {
      results.hidden = true;
      return;
    }
    results.hidden = false;
    results.innerHTML = `<div class="muted pad">${t('搜索中…')}</div>`;
    try {
      const list = await geocode(q, settings().weatherProvider);
      if (input.value.trim() !== q) return;
      results.innerHTML = list.length
        ? list
            .map(
              (c) =>
                `<button type="button" class="city-item state" data-action="pick-city" data-name="${esc(c.name)}" data-detail="${esc(
                  c.detail,
                )}" data-lat="${c.lat}" data-lon="${c.lon}"${c.id ? ` data-qid="${esc(c.id)}"` : ''}>${icon('place', 'sm')}<span><b>${esc(c.name)}</b><span class="muted"> ${esc(
                  c.detail,
                )}</span></span></button>`,
            )
            .join('')
        : `<div class="muted pad">${t('没有找到这个城市')}</div>`;
    } catch (err) {
      results.innerHTML = `<div class="muted pad">${esc(uiMessage(err, t('暂时无法搜索城市')))}</div>`;
    }
  }, 300);

  // 拖动排序（引擎、面板）
  let drag = null;
  root.addEventListener('dragstart', (e) => {
    const li = e.target.closest?.('.order-row');
    if (!li) return;
    drag = { li, list: li.parentElement };
    li.classList.add('dragging');
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', li.dataset.id);
  });
  root.addEventListener('dragover', (e) => {
    const li = e.target.closest?.('.order-row');
    if (!li || !drag || li.parentElement !== drag.list) return;
    e.preventDefault();
    if (li === drag.li) return;
    const r = li.getBoundingClientRect();
    drag.list.insertBefore(drag.li, e.clientY < r.top + r.height / 2 ? li : li.nextSibling);
  });
  root.addEventListener('dragend', async () => {
    if (!drag) return;
    const { list, li } = drag;
    drag = null;
    li.classList.remove('dragging');
    const order = [...list.querySelectorAll('.order-row')].map((x) => x.dataset.id);
    await save({ [list.dataset.order]: order }, true);
  });

  // 连通性结果实时更新
  const onPing = () => refreshPingCells(root);
  pingEvents.addEventListener('update', onPing);

  return {
    async refreshDynamic() {
      refreshPingCells(root);
      renderHitoPreview(root);
      renderWeatherPreview(root);
      renderWallpaperThumb(root);
      hydrateAvatars(root);
      hydrateEngineIcons(root);
      const statsEl = root.querySelector('[data-stats]');
      if (statsEl && hasBookmarks) {
        const idx = await getIndexStats();
        if (idx) statsEl.textContent = t('已收录 {count} 个书签，生成 {synonyms} 个关联词', idx.stats);
      }
    },
    destroy() {
      pingEvents.removeEventListener('update', onPing);
    },
  };
}

export async function loadSecrets() {
  const [msKey, msRegion, qwHost, qwKey] = await Promise.all(['msKey', 'msRegion', 'qwHost', 'qwKey'].map(getSecret));
  return { msKey, msRegion, qwHost, qwKey };
}

export { PANEL_IDS };
