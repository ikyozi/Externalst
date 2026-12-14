// 运行环境适配：作为扩展运行时使用扩展接口；在普通网页中（本地预览、网站上的在线体验）退回 localStorage 和示例数据。

// 扩展接口。Firefox 的扩展页面里同时有 browser 和 chrome 两套，browser 的方法一律返回 Promise，所以优先用它；
// Chrome、Edge 用 chrome。普通网页里两者都没有 runtime.id。
export const ext = [globalThis.browser, globalThis.chrome].find((ns) => ns?.runtime?.id) || null;
export const isExt = !!ext;
// 是不是 Firefox：不能看有没有 browser 这套接口，新版 Chrome 也有（和 chrome 是两个对象）
export const isFirefox = globalThis.location?.protocol === 'moz-extension:';
// 「打开新标签页时聚焦搜索框」（实验性）只在 Chrome、Edge 里有效：Firefox 不会因为起始页换网址就把焦点交给页面，
// 只有关掉原标签页、另开一个才行，那样会在「最近关闭的标签页」里留下一条，打乱「重新打开关闭的标签页」
export const canFocusOnOpen = !isFirefox;

const devBus = new EventTarget();
const PREFIX = { sync: 'ext:sync:', local: 'ext:local:' };

export const storage = {
  async get(area, key) {
    if (isExt) {
      const r = await ext.storage[area].get(key);
      return r[key];
    }
    const raw = localStorage.getItem(PREFIX[area] + key);
    return raw == null ? undefined : JSON.parse(raw);
  },
  async set(area, key, value) {
    if (isExt) {
      await ext.storage[area].set({ [key]: value });
      return;
    }
    localStorage.setItem(PREFIX[area] + key, JSON.stringify(value));
    devBus.dispatchEvent(new CustomEvent('change', { detail: { area, key, value } }));
  },
  async remove(area, key) {
    if (isExt) {
      await ext.storage[area].remove(key);
      return;
    }
    localStorage.removeItem(PREFIX[area] + key);
    devBus.dispatchEvent(new CustomEvent('change', { detail: { area, key, value: undefined } }));
  },
  onChanged(cb) {
    if (isExt) {
      ext.storage.onChanged.addListener((changes, area) => {
        for (const [key, { newValue }] of Object.entries(changes)) cb(area, key, newValue);
      });
      return;
    }
    devBus.addEventListener('change', (e) => cb(e.detail.area, e.detail.key, e.detail.value));
    window.addEventListener('storage', (e) => {
      if (!e.key) return;
      for (const [area, prefix] of Object.entries(PREFIX)) {
        if (e.key.startsWith(prefix)) {
          cb(area, e.key.slice(prefix.length), e.newValue == null ? undefined : JSON.parse(e.newValue));
        }
      }
    });
  },
};

export const hasBookmarks = isExt ? !!ext.bookmarks : true;

export async function getBookmarkTree() {
  if (isExt) return ext.bookmarks ? ext.bookmarks.getTree() : [];
  try {
    // 相对本文件：本地预览是 /__dev/，在线体验是 /demo/__dev/。扩展包里没有这个文件，也不会走到这里。
    const mod = await import('../__dev/fixtures.js');
    return mod.BOOKMARK_TREE;
  } catch {
    return [];
  }
}

export function onBookmarksChanged(cb) {
  if (!isExt || !ext.bookmarks) return;
  for (const ev of ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onImportEnded']) {
    ext.bookmarks[ev]?.addListener(cb);
  }
}

// ------------------------------------------------------------------ 常用网站：浏览器自己的「最常访问」列表
// 读取它要 topSites 权限。这是可选权限：用户打开「根据浏览记录推荐」时才向浏览器申请（浏览器会弹出提示），关闭时交还。
// 本地预览、在线体验里没有这个接口，用示例数据（__dev/fixtures.js 的 TOP_SITES）。
const TOP_SITES = { permissions: ['topSites'] };
// 浏览器自带、并不是你常去的条目：Chrome 的「应用商店」快捷方式，Edge 的「Office」（新配置里列表只有它）
const prepopulated = (x) => /^https:\/\/chrome\.google\.com\/webstore\b/.test(x.url) || (x.url === 'https://www.office.com/' && x.title === 'Office');

export async function hasTopSitesAccess() {
  if (!isExt) return true;
  try {
    return !!(await ext.permissions.contains(TOP_SITES));
  } catch {
    return false;
  }
}

/**
 * 申请读取「最常访问」列表，返回是否得到授权。
 * 必须在点击等用户操作的处理函数里直接调用：Firefox 要求在同一个调用栈里，前面不能有 await。
 */
export function requestTopSitesAccess() {
  if (!isExt) return Promise.resolve(true);
  try {
    return Promise.resolve(ext.permissions.request(TOP_SITES)).then(Boolean, () => false);
  } catch {
    return Promise.resolve(false);
  }
}

/** 关闭推荐时交还权限：不用的时候就不留着。 */
export async function releaseTopSitesAccess() {
  if (!isExt) return;
  try {
    await ext.permissions.remove(TOP_SITES);
  } catch {
    /* 忽略 */
  }
}

/** 权限在别的页面（或浏览器的扩展管理页）里给出或收回时通知。 */
export function onTopSitesAccessChanged(cb) {
  if (!isExt || !ext.permissions?.onAdded) return;
  const f = (p) => {
    if (p?.permissions?.includes('topSites')) cb();
  };
  ext.permissions.onAdded.addListener(f);
  ext.permissions.onRemoved.addListener(f);
}

/** 浏览器里最常访问的网站：[{ url, title, icon }]，icon 只有 Firefox 会给（data: 地址）。没有权限时返回 []。 */
export async function browserTopSites() {
  if (!isExt) {
    try {
      const mod = await import('../__dev/fixtures.js');
      return (mod.TOP_SITES || []).map(([url, title]) => ({ url, title, icon: '' }));
    } catch {
      return [];
    }
  }
  if (!ext.topSites) return [];
  try {
    // Firefox：按网站去重，顺带要网站图标（Firefox 没有 _favicon）；Chrome、Edge 的 get() 不带参数
    const list = isFirefox ? await ext.topSites.get({ limit: 24, onePerDomain: true, includeFavicon: true }) : await ext.topSites.get();
    return (list || [])
      .filter((x) => /^https?:\/\//.test(x?.url || '') && !prepopulated(x))
      .map((x) => ({ url: x.url, title: x.title || '', icon: /^data:image\//.test(x.favicon || '') ? x.favicon : '' }));
  } catch {
    return [];
  }
}

// 浏览器本地缓存的网站图标：Chrome、Edge 的 _favicon 接口（需要 favicon 权限），不发出网络请求。
// Firefox 没有这个接口，Firefox 版的清单里也就没有 favicon 权限；这时一律显示首字母徽标。
const hasFaviconCache = isExt && !!ext.runtime.getManifest().permissions?.includes('favicon');

/** 网站图标的地址；没有图标缓存可用时返回空字符串。 */
export function faviconUrl(pageUrl, size = 32) {
  if (!hasFaviconCache) return '';
  const u = new URL(ext.runtime.getURL('/_favicon/'));
  u.searchParams.set('pageUrl', pageUrl);
  u.searchParams.set('size', String(size));
  return u.toString();
}

// 本地预览时，这些不支持跨域的接口经由开发服务器转发；扩展里由 host_permissions 放行。
const DEV_PROXY_HOSTS = new Set(['suggestqueries.google.com', 'api.bing.com', 'www.baidu.com', 'www.bing.com']);

export function xfetch(url, init = {}) {
  const opts = { credentials: 'omit', ...init };
  if (!isExt && DEV_PROXY_HOSTS.has(new URL(url).hostname)) {
    return fetch('/__proxy?url=' + encodeURIComponent(url), opts);
  }
  return fetch(url, opts);
}

export function openUrl(url, { newTab = false, background = false } = {}) {
  if (!newTab && !background) {
    location.href = url;
    return;
  }
  if (isExt && ext.tabs) ext.tabs.create({ url, active: !background });
  else window.open(url, '_blank', 'noopener');
}

/**
 * 用浏览器设置里的默认搜索引擎搜索（search.query，Chrome、Edge、Firefox 都有）。
 * 后台打开时先建一个空白标签，再让它在那个标签里搜索。本地预览没有这个接口，改用谷歌。
 */
export async function searchDefault(text, { newTab = false, background = false } = {}) {
  if (!isExt || !ext.search) {
    openUrl(`https://www.google.com/search?q=${encodeURIComponent(text)}`, { newTab, background });
    return;
  }
  if (background) {
    const tab = await ext.tabs.create({ url: 'about:blank', active: false });
    await ext.search.query({ text, tabId: tab.id });
    return;
  }
  await ext.search.query({ text, disposition: newTab ? 'NEW_TAB' : 'CURRENT_TAB' });
}

export function settingsUrl(section = '') {
  return `options.html?from=newtab${section ? '#' + section : ''}`;
}

export function manifestVersion() {
  return isExt ? ext.runtime.getManifest().version : globalThis.EXTERNALST_DEMO?.version || 'dev';
}
