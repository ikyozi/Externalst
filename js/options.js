// 设置页（卡片式）。项目名称只出现在“关于”里。
import { icon } from './icons.js';
import { $, initRipple, initContextMenu, isMenuOpen } from './ui.js';
import { loadSettings, settings, onSettingsChanged } from './store.js';
import { applyTheme, watchSystemTheme } from './theme.js';
import {
  cardLanguage,
  cardClock,
  cardData,
  cardPing,
  cardEngines,
  cardSearchBehavior,
  cardTranslate,
  cardBingKey,
  cardBookmarks,
  cardSynonyms,
  cardHitokoto,
  cardWeather,
  cardTheme,
  cardWallpaper,
  cardPanels,
  cardQuickSites,
  cardNotes,
  cardHistory,
  bindSettings,
  loadSecrets,
  loadTopSitesAccess,
} from './settings-ui.js';
import { loadWallpaper, onWallpaperChanged, themeSeed, wallpaper } from './wallpaper.js';
import { loadHistory, onHistoryChanged } from './history.js';
import { loadNotes, onNotesChanged } from './notes.js';
import { loadCustomQuotes } from './widgets.js';
import { manifestVersion, isExt, ext, storage, onTopSitesAccessChanged } from './platform.js';
import { WORDMARK_SVG } from './wordmark.js';
import { setLang, translateDom, t } from './i18n.js';
import { SITE_URL, PRIVACY_URL, TERMS_URL, REPO_URL } from './links.js';

await Promise.all([loadSettings(), loadWallpaper(), loadHistory(), loadNotes(), loadTopSitesAccess()]);
setLang(settings().language);
translateDom();
const theme = () => ({ ...settings(), seedColor: themeSeed(settings()) });
applyTheme(theme());
watchSystemTheme(theme);
initRipple();

let secrets = await loadSecrets();
let quotes = await loadCustomQuotes();

/** 外部链接行：新标签页打开 */
const linkRow = (ic, title, sub, href) =>
  `<a class="row${sub ? ' two' : ''} state" href="${href}" target="_blank" rel="noopener noreferrer">${icon(ic)}<span class="row-text"><span class="row-title">${
    /[\u4e00-\u9fff]/.test(title) ? t(title) : title
  }</span>${sub ? `<span class="row-sub">${sub}</span>` : ''}</span>${icon('open', 'trail')}</a>`;

function aboutCard() {
  return `<section class="card about">
    <div class="wordmark" role="img" aria-label="Externalst">${WORDMARK_SVG}</div>
    <p class="about-slogan">${t('一扉恒启，万象未央。')}</p>
    <div class="divider"></div>
    <div class="row">${icon('info')}<span class="row-text"><span class="row-title">${t('版本')}</span></span><span class="value">${manifestVersion()}</span></div>
    ${linkRow('globe', '官方网站', 'externalst.6cp.top', SITE_URL)}
    ${linkRow('code', 'GitHub', 'github.com/ikyozi/Externalst', REPO_URL)}
    <div class="row two">${icon('key')}<span class="row-text"><span class="row-title">${t('隐私')}</span><span class="row-sub">${t('设置保存在浏览器里，开启浏览器同步时会随账号同步；书签索引、搜索记录、待办与便签只保存在本机；打开「根据浏览记录推荐」后，会读取浏览器的最常访问网站列表，只在本机使用。输入的搜索词会发给搜索引擎获取联想，开启翻译时英文还会发给翻译服务；开启天气后，所在城市或位置会发给天气服务。计算在本机完成；换算货币时只下载当天的汇率表，不会发送你输入的内容。ConConnect 的检测不携带 Cookie。扩展不收集任何数据，也不会把数据发给开发者。')}</span></span></div>
    ${linkRow('shield', '隐私政策', '', PRIVACY_URL)}
    ${linkRow('description', '服务条款', '', TERMS_URL)}
    <div class="row two">${icon('quote')}<span class="row-text"><span class="row-title">${t('致谢')}</span><span class="row-sub">${t('图标 Material Icons（Apache 2.0）· 搜索引擎图标取自各引擎官网，商标归各自所有者 · 天气数据 Open-Meteo.com（CC BY 4.0）/ 和风天气 · 汇率 ExchangeRate-API · 一言 hitokoto.cn · 壁纸 必应')}</span></span></div>
    <p class="copyright">${t('© 2026 Externalst. 保留所有权利。')}</p>
  </section>`;
}

const SECTIONS = [
  { id: 'general', label: '常规', icon: 'tune', render: (s) => cardLanguage(s) + cardClock(s) + cardData() },
  { id: 'appearance', label: '外观', icon: 'palette', render: (s) => cardWallpaper(wallpaper()) + cardTheme(s, wallpaper()) },
  { id: 'search', label: '搜索', icon: 'search', render: (s) => cardPing(s) + cardEngines(s) + cardSearchBehavior(s) + cardHistory(s) },
  { id: 'panels', label: '面板', icon: 'dashboard', render: (s) => cardPanels(s) + cardQuickSites(s) + cardNotes(s) },
  { id: 'widgets', label: '天气与一言', icon: 'widgets', render: (s) => cardWeather(s, secrets) + cardHitokoto(s, quotes) },
  { id: 'translate', label: '翻译', icon: 'translate', render: (s) => cardTranslate(s) + cardBingKey(secrets) },
  { id: 'bookmarks', label: '书签', icon: 'bookmark', render: (s) => cardBookmarks(s, null) + cardSynonyms(s) },
  { id: 'about', label: '关于', icon: 'info', render: () => aboutCard() },
];

const nav = $('#nav');
const main = $('#main');
const appbar = $('#appbar');
const backBtn = $('#backBtn');

const currentId = () => {
  const id = location.hash.slice(1);
  return SECTIONS.some((s) => s.id === id) ? id : 'general';
};

nav.innerHTML = SECTIONS.map(
  (s) => `<a class="nav-item state" href="#${s.id}" data-id="${s.id}">${icon(s.icon)}<span>${t(s.label)}</span></a>`,
).join('');

let shownId = '';
function render() {
  applyTheme(theme());
  const id = currentId();
  const sec = SECTIONS.find((s) => s.id === id);
  const same = id === shownId;
  const y = scrollY;
  for (const a of nav.querySelectorAll('.nav-item')) {
    if (a.dataset.id === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  main.innerHTML = `<div class="section${same ? ' still' : ''}"><h2 class="section-title">${t(sec.label)}</h2>${sec.render(
    settings(),
  )}</div>`;
  if (same) scrollTo(0, y);
  else {
    scrollTo(0, 0);
    nav.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  shownId = id;
  binding.refreshDynamic();
}

const binding = bindSettings(main, {
  rerender: render,
  onWelcome: () => (location.href = 'newtab.html'),
});

addEventListener('hashchange', render);
addEventListener('scroll', () => appbar.classList.toggle('scrolled', scrollY > 4), { passive: true });

// 返回按钮：点一下就回到起始页（而不是浏览器的“上一页”）
backBtn.innerHTML = icon('back');
backBtn.addEventListener('click', async (e) => {
  e.preventDefault();
  // Firefox 不认 chrome://newtab/，会报错，于是走下面的普通跳转
  if (isExt && ext.tabs?.getCurrent) {
    try {
      const tab = await ext.tabs.getCurrent();
      if (tab?.id != null) {
        await ext.tabs.update(tab.id, { url: 'chrome://newtab/' });
        return;
      }
    } catch {
      /* 退回普通跳转 */
    }
  }
  location.href = 'newtab.html';
});

// 与返回按钮走同一条路径；菜单和对话框自己处理第一下 Esc。
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || e.repeat || isMenuOpen() || $('dialog[open]')) return;
  e.preventDefault();
  backBtn.click();
});
initContextMenu(() => [
  { label: '返回起始页', icon: 'back', trail: '<kbd>Esc</kbd>', onSelect: () => backBtn.click() },
  { label: '刷新', icon: 'refresh', onSelect: () => location.reload() },
]);

// 正在输入时不整页重绘，免得打断输入
const typing = () => document.activeElement?.matches?.('input[type="text"], input[type="url"], input[type="password"], textarea');

onSettingsChanged(async (next, { external }) => {
  // 换了界面语言：整页重新载入（菜单、标题等所有文案都要换）
  if (setLang(next.language)) return location.reload();
  applyTheme(theme());
  if (external && !typing()) {
    secrets = await loadSecrets();
    quotes = await loadCustomQuotes();
    render();
  }
});

// 本页刚保存的密钥、句子：下次重绘时要用新值
const SECRET_KEYS = ['msKey', 'msRegion', 'qwHost', 'qwKey'];
storage.onChanged((area, key, value) => {
  if (area !== 'local') return;
  if (key === 'quotes') quotes = value || '';
  if (key === 'secrets') secrets = Object.fromEntries(SECRET_KEYS.map((k) => [k, value?.[k] || '']));
});

onWallpaperChanged((w, { external }) => {
  applyTheme(theme());
  if (external && currentId() === 'appearance' && !typing()) render();
});
onHistoryChanged(() => {
  if (['search', 'panels'].includes(currentId()) && !typing()) render();
});
// 在起始页或浏览器的扩展管理页里给出、收回了读取最常访问列表的权限
onTopSitesAccessChanged(async () => {
  await loadTopSitesAccess();
  if (['panels', 'search'].includes(currentId()) && !typing()) render();
});
onNotesChanged(() => {
  if (currentId() === 'panels' && !typing()) render();
});

render();
