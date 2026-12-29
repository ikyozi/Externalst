// 首帧前同步应用上次缓存的配色（以及起始页的壁纸预览），避免打开新标签页时闪烁。
(function () {
  var root = document.documentElement;
  try {
    var raw = localStorage.getItem('ext:boot');
    if (raw) {
      var boot = JSON.parse(raw);
      var dark =
        boot.mode === 'dark' ||
        (boot.mode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      var vars = dark ? boot.dark : boot.light;
      for (var k in vars) root.style.setProperty(k, vars[k]);
      root.setAttribute('data-theme', dark ? 'dark' : 'light');
      root.style.colorScheme = dark ? 'dark' : 'light';
    }
  } catch (e) {
    /* 忽略 */
  }
  // 界面语言（上次的缓存，首次打开时按浏览器语言）：英文时先换掉标签页标题，避免先闪一下中文
  try {
    var ui = (window.chrome && chrome.i18n && chrome.i18n.getUILanguage && chrome.i18n.getUILanguage()) || navigator.language || '';
    var lang = localStorage.getItem('ext:lang') || (/^zh/i.test(ui) ? 'zh-CN' : 'en');
    root.setAttribute('lang', lang);
    var titleEl = document.querySelector('title[data-i18n]');
    var EN_TITLES = { 新标签页: 'New Tab', 设置: 'Settings' };
    if (lang === 'en' && titleEl && EN_TITLES[titleEl.textContent]) {
      titleEl.setAttribute('data-i18n', titleEl.textContent);
      titleEl.textContent = EN_TITLES[titleEl.textContent];
    }
  } catch (e) {
    /* 忽略 */
  }
  if (root.getAttribute('data-page') !== 'ntp') return;
  // 打开新标签页时聚焦搜索框（设置 › 搜索，默认关闭）。浏览器打开新标签页时把焦点放在地址栏，扩展没有接口拿回来；
  // 但起始页把自己换成另一个网址（newtab.html?focus，不新增历史记录）之后，浏览器会把焦点交给页面。
  // 只在 Chrome、Edge 的扩展里（Firefox 不吃这一套，见 platform.js 的 canFocusOnOpen）、普通打开（不是刷新或前进后退）、
  // 焦点确实不在页面上时这样做；换过来的页面再把网址里的 ?focus 去掉。
  try {
    if (/[?&]focus(&|$)/.test(location.search)) {
      history.replaceState(history.state, '', location.pathname + location.hash);
    } else if (localStorage.getItem('ext:focus') === '1' && location.protocol === 'chrome-extension:') {
      var nav = performance.getEntriesByType('navigation')[0];
      if (!nav || nav.type === 'navigate') {
        var hop = function () {
          if (document.hasFocus()) return;
          window.__extHop = true; // newtab.js 看到它就不再初始化这一页
          location.replace('newtab.html?focus' + location.hash);
        };
        if (document.visibilityState === 'visible') hop();
        else {
          // 在后台打开的新标签页：切换过去时浏览器才把焦点放进地址栏
          var onShow = function () {
            if (document.visibilityState !== 'visible') return;
            document.removeEventListener('visibilitychange', onShow);
            setTimeout(hop, 50);
          };
          document.addEventListener('visibilitychange', onShow);
        }
      }
    }
  } catch (e) {
    /* 忽略 */
  }
  try {
    var wp = JSON.parse(localStorage.getItem('ext:wp') || 'null');
    if (!wp || !wp.img) return;
    // 新标签页只需要核对版本；不要把整段图片数据再保留一份。
    window.__extWp = { ver: wp.ver, full: !!wp.full };
    root.setAttribute('data-wp', wp.ink === 'dark' ? 'dark' : 'light');
    root.style.setProperty('--wp-img', 'url("' + wp.img + '")');
    root.style.setProperty('--wp-dim', String((wp.dim || 0) / 100));
    root.style.setProperty('--wp-blur', (wp.blur || 0) + 'px');
    root.style.setProperty('--wp-blur-n', String(wp.blur || 0));
    for (var v in wp.vars || {}) root.style.setProperty(v, wp.vars[v]);
  } catch (e) {
    /* 忽略 */
  }
})();
