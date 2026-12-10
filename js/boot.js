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
  try {
    var wp = JSON.parse(localStorage.getItem('ext:wp') || 'null');
    if (!wp || !wp.img) return;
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
