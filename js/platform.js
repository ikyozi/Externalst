// 运行环境适配：作为扩展运行时使用 chrome.* API；在普通网页中（本地预览、网站上的在线体验）退回 localStorage 和示例数据。

export const isExt = typeof chrome !== 'undefined' && !!globalThis.chrome?.runtime?.id;

const devBus = new EventTarget();
const PREFIX = { sync: 'ext:sync:', local: 'ext:local:' };

export const storage = {
  async get(area, key) {
    if (isExt) {
      const r = await chrome.storage[area].get(key);
      return r[key];
    }
    const raw = localStorage.getItem(PREFIX[area] + key);
    return raw == null ? undefined : JSON.parse(raw);
  },
  async set(area, key, value) {
    if (isExt) {
      await chrome.storage[area].set({ [key]: value });
      return;
    }
    localStorage.setItem(PREFIX[area] + key, JSON.stringify(value));
    devBus.dispatchEvent(new CustomEvent('change', { detail: { area, key, value } }));
  },
  async remove(area, key) {
    if (isExt) {
      await chrome.storage[area].remove(key);
      return;
    }
    localStorage.removeItem(PREFIX[area] + key);
    devBus.dispatchEvent(new CustomEvent('change', { detail: { area, key, value: undefined } }));
  },
  onChanged(cb) {
    if (isExt) {
      chrome.storage.onChanged.addListener((changes, area) => {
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

export const hasBookmarks = isExt ? !!globalThis.chrome?.bookmarks : true;

export async function getBookmarkTree() {
  if (isExt) return chrome.bookmarks ? chrome.bookmarks.getTree() : [];
  try {
    // 相对本文件：本地预览是 /__dev/，在线体验是 /demo/__dev/
    const mod = await import(new URL('../__dev/fixtures.js', import.meta.url).href);
    return mod.BOOKMARK_TREE;
  } catch {
    return [];
  }
}

export function onBookmarksChanged(cb) {
  if (!isExt || !chrome.bookmarks) return;
  for (const ev of ['onCreated', 'onRemoved', 'onChanged', 'onMoved', 'onImportEnded']) {
    chrome.bookmarks[ev]?.addListener(cb);
  }
}

/** 浏览器本地缓存的网站图标（需要 favicon 权限），不发出网络请求。 */
export function faviconUrl(pageUrl, size = 32) {
  if (!isExt) return '';
  const u = new URL(chrome.runtime.getURL('/_favicon/'));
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
  if (isExt && chrome.tabs) chrome.tabs.create({ url, active: !background });
  else window.open(url, '_blank', 'noopener');
}

/**
 * 用浏览器设置里的默认搜索引擎搜索（chrome.search）。
 * 后台打开时先建一个空白标签，再让它在那个标签里搜索。本地预览没有这个接口，改用谷歌。
 */
export async function searchDefault(text, { newTab = false, background = false } = {}) {
  if (!isExt || !chrome.search) {
    openUrl(`https://www.google.com/search?q=${encodeURIComponent(text)}`, { newTab, background });
    return;
  }
  if (background) {
    const tab = await chrome.tabs.create({ url: 'about:blank', active: false });
    await chrome.search.query({ text, tabId: tab.id });
    return;
  }
  await chrome.search.query({ text, disposition: newTab ? 'NEW_TAB' : 'CURRENT_TAB' });
}

export function settingsUrl(section = '') {
  return `options.html?from=newtab${section ? '#' + section : ''}`;
}

export function manifestVersion() {
  return isExt ? chrome.runtime.getManifest().version : globalThis.EXTERNALST_DEMO?.version || 'dev';
}
