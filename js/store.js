// 设置的读写：设置放在 sync 区（随浏览器账号同步），密钥和缓存放在 local 区。
import { storage } from './platform.js';
import { BUILTIN_IDS, DEFAULT_ENGINES, cleanEngineUrl, setCustomEngines } from './engines.js';

/** 内置引擎的 id；自定义引擎的 id 以 c- 开头，见 customEngines。 */
export const ENGINE_IDS = BUILTIN_IDS;

/**
 * 「新功能」提示的编号。哪一版有值得告诉老用户的新功能，就加一：从旧版本更新、已经走完欢迎页的人，
 * 起始页底部会出现一次提示（newsSeen < NEWS），点开看过或关掉后不再出现。走完欢迎页的新用户直接记为看过。
 * 1：常用网站来自浏览器的最常访问列表、显示几行、补全常去的网站、打开新标签页时聚焦搜索框（1.3.0–1.4.0）
 */
export const NEWS = 1;

export const CLOCK_THEMES = Object.freeze({ classic: '经典', duotone: '双色', capsule: '胶囊', tiles: '拼块' });

export const DEFAULTS = Object.freeze({
  onboarded: false,
  newsSeen: 0, // 看过的「新功能」提示编号，见 NEWS

  // 外观
  themeMode: 'system', // system | light | dark
  seedColor: '#5b7db1', // 种子色，或 'mono'

  language: 'auto', // auto（跟随浏览器）| zh-CN | en

  // 时钟
  clockTheme: 'classic',
  clock24h: true,
  showSeconds: false,
  showLunar: null, // 显示农历；null 表示跟随界面语言（中文时显示）

  // 搜索
  pingEnabled: false, // ConConnect：默认关闭，使用浏览器默认的搜索引擎（Chrome 应用商店对新标签页搜索的要求）
  pingTimeout: 1500,
  engineOrder: [...BUILTIN_IDS],
  engineEnabled: Object.fromEntries(BUILTIN_IDS.map((id) => [id, DEFAULT_ENGINES.includes(id)])),
  customEngines: [], // [{ id: 'c-xxx', name, url }]，url 中的 %s 代表搜索词
  tabSwitchEngine: true, // 在搜索框里按 Tab 切换引擎
  unreachable: 'block', // block：都不通时不搜索；first：仍用首选引擎
  openInNewTab: false,
  siteComplete: true, // 像地址栏一样：输入网址开头的几个字母，补全常去的网站，回车直接打开（和「根据浏览记录推荐」共用 topSites 权限）
  focusOnOpen: false, // 打开新标签页时把光标从地址栏拿回搜索框（Chrome、Edge，见 boot.js），默认关闭
  suggestEnabled: true,
  calcEnabled: true, // 计算与货币换算
  currencyTarget: 'auto', // 默认换算成：auto 跟随浏览器语言所在地区，或货币代码

  // 翻译
  translateEnabled: null, // 英文自动翻译；null 表示跟随界面语言（中文时开启）
  translateProvider: 'auto', // auto | google | bing
  translateTarget: 'zh-CN',

  // 书签
  bookmarksEnabled: true,
  customSynonyms: '',

  // 小组件（默认关闭）
  hitokotoEnabled: false,
  hitokotoSource: 'api', // api：一言网；custom：我的句子；mix：混合
  hitokotoTypes: ['d', 'i', 'k'],
  weatherEnabled: false,
  weatherProvider: 'open-meteo', // open-meteo | qweather
  weatherLocation: null, // { name, detail, lat, lon, auto, id }
  weatherUnit: 'c',
  weatherInline: true, // 在日期旁显示

  // 搜索框下方的面板（聚焦搜索框后显示）
  panelOrder: ['sites', 'weather', 'notes'],
  panelEnabled: { sites: true, weather: true, notes: true },
  quickSites: [], // 固定的网站 [{ url, title }]
  quickAuto: true, // 根据浏览记录推荐：浏览器的最常访问列表（topSites 是可选权限，第一次打开时才向浏览器申请）
  quickRows: 1, // 常用网站最多显示几行（1–4）
  recordHistory: true, // 记住在起始页搜过的词
  notesShow: 'both', // both | todo | note
  todoHideDone: false,
});

export const PANEL_IDS = ['sites', 'weather', 'notes'];

function normalize(raw) {
  const s = { ...DEFAULTS, ...(raw || {}) };
  s.customEngines = (Array.isArray(s.customEngines) ? s.customEngines : [])
    .filter((c) => c && /^c-[\w-]+$/.test(c.id) && cleanEngineUrl(c.url))
    .map((c) => ({ id: c.id, name: String(c.name || '').trim().slice(0, 40), url: cleanEngineUrl(c.url) }))
    .slice(0, 20);
  setCustomEngines(s.customEngines);
  const ids = [...BUILTIN_IDS, ...s.customEngines.map((c) => c.id)];
  s.engineEnabled = { ...DEFAULTS.engineEnabled, ...(raw?.engineEnabled || {}) };
  // 1.2 之前的设置里没有「浏览器默认」：加在最后并保持关闭，原来的搜索方式不变（新装时它排第一、默认开启）
  if (Array.isArray(raw?.engineOrder) && !raw.engineOrder.includes('browser') && raw.engineEnabled?.browser === undefined) s.engineEnabled.browser = false;
  for (const k of Object.keys(s.engineEnabled)) if (!ids.includes(k)) delete s.engineEnabled[k];
  const order = Array.isArray(s.engineOrder) ? s.engineOrder.filter((id) => ids.includes(id)) : [];
  for (const id of ids) if (!order.includes(id)) order.push(id);
  s.engineOrder = [...new Set(order)];
  if (!ids.some((id) => s.engineEnabled[id] !== false)) s.engineEnabled.google = true;
  if (!Array.isArray(s.hitokotoTypes)) s.hitokotoTypes = [...DEFAULTS.hitokotoTypes];
  s.pingTimeout = Number(s.pingTimeout) || DEFAULTS.pingTimeout;
  s.quickRows = Math.min(4, Math.max(1, Math.round(Number(s.quickRows)) || DEFAULTS.quickRows));
  s.newsSeen = Math.max(0, Math.floor(Number(s.newsSeen)) || 0);
  const panels = Array.isArray(s.panelOrder) ? s.panelOrder.filter((id) => PANEL_IDS.includes(id)) : [];
  for (const id of PANEL_IDS) if (!panels.includes(id)) panels.push(id);
  s.panelOrder = [...new Set(panels)];
  s.panelEnabled = { ...DEFAULTS.panelEnabled, ...(raw?.panelEnabled || {}) };
  s.quickSites = Array.isArray(s.quickSites)
    ? s.quickSites.filter((x) => x && typeof x.url === 'string' && /^https?:\/\//.test(x.url)).map((x) => ({ url: x.url, title: String(x.title || '') }))
    : [];
  if (!['api', 'custom', 'mix'].includes(s.hitokotoSource)) s.hitokotoSource = 'api';
  if (!['open-meteo', 'qweather'].includes(s.weatherProvider)) s.weatherProvider = 'open-meteo';
  if (!['both', 'todo', 'note'].includes(s.notesShow)) s.notesShow = 'both';
  if (!['auto', 'zh-CN', 'en'].includes(s.language)) s.language = 'auto';
  if (typeof s.clockTheme !== 'string' || !Object.hasOwn(CLOCK_THEMES, s.clockTheme)) s.clockTheme = DEFAULTS.clockTheme;
  if (typeof s.showLunar !== 'boolean') s.showLunar = null;
  if (typeof s.translateEnabled !== 'boolean') s.translateEnabled = null;
  if (s.currencyTarget !== 'auto' && !/^[A-Z]{3}$/.test(String(s.currencyTarget))) s.currencyTarget = 'auto';
  return s;
}

let current = normalize(null);

// boot.js 要在首帧前同步知道「打开新标签页时聚焦搜索框」开没开，所以在 localStorage 里留一份
function mirror(s) {
  try {
    if (s.focusOnOpen) globalThis.localStorage?.setItem('ext:focus', '1');
    else globalThis.localStorage?.removeItem('ext:focus');
  } catch {
    /* 忽略 */
  }
  return s;
}

export async function loadSettings() {
  current = mirror(normalize(await storage.get('sync', 'settings')));
  return current;
}

export function settings() {
  return current;
}

export async function updateSettings(patch) {
  current = mirror(normalize({ ...current, ...patch }));
  await storage.set('sync', 'settings', current);
  return current;
}

export async function resetSettings() {
  // 恢复默认设置不是新装：看过的「新功能」提示不再出现
  current = mirror(normalize({ onboarded: true, newsSeen: current.newsSeen }));
  await storage.set('sync', 'settings', current);
  return current;
}

/** cb(next, { external })：external 为 false 表示这次变化就是本页自己写入的。 */
export function onSettingsChanged(cb) {
  storage.onChanged((area, key, value) => {
    if (area === 'sync' && key === 'settings') {
      const next = mirror(normalize(value));
      const external = JSON.stringify(next) !== JSON.stringify(current);
      current = next;
      cb(current, { external });
    }
  });
}

export async function getSecret(name) {
  const all = (await storage.get('local', 'secrets')) || {};
  return all[name] || '';
}

let secretQueue = Promise.resolve();
export function setSecret(name, value) {
  const run = secretQueue.then(async () => {
    const all = (await storage.get('local', 'secrets')) || {};
    if (value) all[name] = value;
    else delete all[name];
    await storage.set('local', 'secrets', all);
  });
  secretQueue = run.catch(() => {});
  return run;
}

export const cache = {
  get: (k) => storage.get('local', 'cache:' + k),
  set: (k, v) => storage.set('local', 'cache:' + k, v),
  remove: (k) => storage.remove('local', 'cache:' + k),
};
