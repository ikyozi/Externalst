// 首次打开时的欢迎页：选择外观与壁纸、选择天气来源、决定一言与面板（含常用网站），设置搜索优先级，最后是输入时的各种建议
//（补全常去的网站、计算与换算、打开时聚焦搜索框等）。新功能放进这里，用户才知道有这些。
// 同一个对话框也用来给从旧版本更新的人看「新功能」（openWelcome(dialog, { news: true })，见 store.js 的 NEWS）。
import { settings, updateSettings, NEWS } from './store.js';
import { icon } from './icons.js';
import { openMenu } from './ui.js';
import { pickBackup } from './data.js';
import { LANGUAGE_OPTIONS } from './settings-ui.js';
import { isEn, t } from './i18n.js';
import { pingEngine } from './engines.js';
import { storage, onTopSitesAccessChanged } from './platform.js';
import { loadCustomQuotes } from './widgets.js';
import {
  cardTheme,
  cardWallpaper,
  cardHitokoto,
  cardWeather,
  cardPanels,
  cardQuickSites,
  cardPing,
  cardEngines,
  cardSmart,
  cardNewSearch,
  bindSettings,
  loadSecrets,
  loadTopSitesAccess,
} from './settings-ui.js';

let secrets = {};
let quotes = '';

const WELCOME_STEPS = [
  {
    title: '你好。',
    lead: '这里打开时只有时间、日期和一个搜索框。<br>其余的一切，都由你决定。先选一个你喜欢的样子。',
    body: (s) => cardWallpaper() + cardTheme(s),
    // 应用商店要求在扩展自己的界面里说明会处理哪些数据
    note: '数据都保存在你的浏览器里，不会发给开发者。输入的搜索词会发给搜索引擎获取联想，开启翻译时英文还会发给翻译服务；开启天气后，所在城市或位置会发给天气服务。常用网站推荐和网址补全要你允许后，才会在本机读取浏览器的最常访问列表。',
  },
  {
    title: '今天天气怎么样？',
    lead: '天气默认关闭。先选一个数据来源：<b>Open-Meteo</b> 免费、无需注册，打开就能用；<b>和风天气</b>需要注册一个免费账号，国内的数据更细致。选好城市后，天气会自动打开。',
    body: (s) => cardWeather(s, secrets, { guide: true }),
  },
  {
    title: '再多一点点。',
    lead: '一言会安静地待在日期下方，也可以换成你自己写的句子。聚焦搜索框时，下方会出现常用网站、天气、待办与便签——顺序和去留都由你定。常用网站可以直接用浏览器里最常访问的网站。',
    body: (s) => cardHitokoto(s, quotes) + cardPanels(s) + cardQuickSites(s, { compact: true }),
  },
  {
    title: '搜索，按你的方式。',
    lead: '默认使用浏览器设置里的搜索引擎。打开 ConConnect，按下回车的那一刻会检测各引擎能否连通，按你排好的顺序选用第一个能连通的。',
    body: (s) => cardPing(s, { compact: true }) + cardEngines(s, { compact: true }),
    ping: true, // 这一步显示各引擎的连通状态
  },
  {
    title: '还没打完，要找的就出来了。',
    lead: '输入网址的开头就补全常去的网站，算式和汇率第一条就是答案，书签和搜过的词也会排进建议里。这些都可以随时在设置里改。',
    body: (s) => cardSmart(s),
  },
];

// 从旧版本更新的人看的「新功能」（store.js 的 NEWS）：只有一步，列出要自己打开的几项
const NEWS_STEPS = [
  {
    title: '有几项新功能。',
    lead: '输入网址开头的几个字母，就能补全常去的网站；常用网站也可以直接用浏览器里最常访问的网站。打开时，浏览器会请你允许读取最常访问列表，只在本机使用。这些都可以随时在设置里改。',
    body: (s) => cardQuickSites(s, { compact: true }) + cardNewSearch(s),
  },
];

// 读取最常访问列表的权限变了（在欢迎页里给出，或在浏览器的扩展设置里收回）：开关跟着变。
// 只登记一次（没法取消登记），交给当前打开的欢迎页；删除全部数据后欢迎页会在同一个页面里再打开一次
let refreshAccess = null;
onTopSitesAccessChanged(() => loadTopSitesAccess().then(() => refreshAccess?.()));

/** news：给从旧版本更新的人看「新功能」，看完记下 newsSeen，不动 onboarded */
export function openWelcome(dialog, { news = false } = {}) {
  if (dialog.open) return;
  const STEPS = news ? NEWS_STEPS : WELCOME_STEPS;
  let step = 0;

  // 打开时把焦点放在对话框本身（而不是“下一步”），避免一打开就出现焦点框；键盘用户按 Tab 进入各控件
  dialog.innerHTML = `<div class="wl${news ? ' wl-news' : ''}" tabindex="-1" autofocus>
    ${
      news
        ? ''
        : `<header class="wl-head">
      <div class="wl-dots" aria-hidden="true">${STEPS.map(() => '<i></i>').join('')}</div>
      <button type="button" class="btn text state wl-lang" data-wl="lang" aria-haspopup="menu">${icon('globe')}<span></span></button>
      <button type="button" class="btn text state" data-wl="skip">${t('跳过')}</button>
    </header>`
    }
    <div class="wl-body"></div>
    <footer class="wl-foot">
      <button type="button" class="btn text state" data-wl="prev">${t('上一步')}</button>
      <button type="button" class="btn text state" data-wl="restore">${icon('upload')}${t('从备份恢复')}</button>
      <span class="spacer"></span>
      <button type="button" class="btn filled state" data-wl="next">${t('下一步')}</button>
    </footer>
  </div>`;

  const body = dialog.querySelector('.wl-body');
  Promise.all([loadSecrets(), loadCustomQuotes(), loadTopSitesAccess()]).then(([a, b]) => {
    secrets = a;
    quotes = b; // 有没有读取最常访问列表的权限也在这时读好：第三步、第五步的开关要按它显示
  });
  refreshAccess = () => dialog.open && render(0);
  const prevBtn = dialog.querySelector('[data-wl="prev"]');
  const restoreBtn = dialog.querySelector('[data-wl="restore"]');
  const langBtn = dialog.querySelector('[data-wl="lang"]');
  const nextBtn = dialog.querySelector('[data-wl="next"]');
  const binding = bindSettings(body, { rerender: () => render(0) });
  // 欢迎页关掉后，挂在对话框（一直在页面上）上的监听一起摘掉：删除全部数据后欢迎页会在同一个页面里再打开，
  // 不摘的话上一次的监听还在，它的 step 停在最后一步，点「下一步」就会把新的欢迎页关掉
  const ac = new AbortController();
  const wl = dialog.querySelector('.wl');
  // 页眉、页脚的分隔线：只在还能往上 / 往下滚动时显示
  const edges = () => {
    const max = body.scrollHeight - body.clientHeight;
    wl.classList.toggle('scrolled', body.scrollTop > 1);
    wl.classList.toggle('more', body.scrollTop < max - 1);
  };
  body.addEventListener('scroll', edges, { passive: true });
  const ro = new ResizeObserver(edges);

  function render(dir) {
    const s = settings();
    const st = STEPS[step];
    const scroll = body.scrollTop;
    body.innerHTML = `<div class="wl-step${dir < 0 ? ' back' : ''}${dir === 0 ? ' still' : ''}">
      <h2 class="wl-title" id="wlTitle">${t(st.title)}</h2>
      <p class="wl-lead">${t(st.lead)}</p>
      ${st.note ? `<p class="wl-note">${icon('shield')}<span>${t(st.note)}</span></p>` : ''}
      ${st.body(s)}
    </div>`;
    body.scrollTop = dir === 0 ? scroll : 0;
    dialog.querySelectorAll('.wl-dots i').forEach((d, i) => d.classList.toggle('on', i === step));
    prevBtn.hidden = step === 0;
    restoreBtn.hidden = news || step !== 0;
    if (langBtn) langBtn.lastChild.textContent = isEn() ? 'English' : '中文';
    nextBtn.textContent = step < STEPS.length - 1 ? t('下一步') : news ? t('知道了') : t('开始使用');
    binding.refreshDynamic();
    ro.disconnect();
    ro.observe(body);
    ro.observe(body.firstElementChild);
    edges();
    if (st.ping && s.pingEnabled) for (const id of s.engineOrder.filter((x) => s.engineEnabled[x] !== false)) pingEngine(id, s.pingTimeout);
  }

  let finishing = false;
  async function finish() {
    if (finishing) return; // 关闭动画期间再按 Esc、连点最后一个按钮
    finishing = true;
    // 走完欢迎页的新用户已经见过这些功能，「新功能」提示直接记为看过
    await updateSettings(news ? { newsSeen: NEWS } : { onboarded: true, newsSeen: NEWS });
    binding.destroy();
    const anim = dialog.animate(
      [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateY(16px) scale(0.98)' },
      ],
      { duration: 220, easing: 'cubic-bezier(0.3, 0, 0.8, 0.15)' },
    );
    // 页面在后台时动画不会推进，最多等 400ms 就直接关闭
    await Promise.race([anim.finished.catch(() => {}), new Promise((r) => setTimeout(r, 400))]);
    ro.disconnect();
    refreshAccess = null;
    ac.abort();
    dialog.close();
    dialog.innerHTML = '';
  }

  dialog.addEventListener('click', (e) => {
    const a = e.target.closest('[data-wl]');
    if (!a) return;
    if (a.dataset.wl === 'skip') finish();
    else if (a.dataset.wl === 'lang') {
      // 换语言后起始页会整页重新载入，欢迎页从第一步重新开始
      const cur = settings().language;
      openMenu(
        a,
        LANGUAGE_OPTIONS().map(([v, label]) => ({ label, checked: v === cur, onSelect: () => v !== cur && updateSettings({ language: v }) })),
      );
    } else if (a.dataset.wl === 'restore') {
      // 恢复后 onboarded 为 true，重新载入后不再显示欢迎页
      pickBackup({ onDone: () => location.reload() });
    }
    else if (a.dataset.wl === 'prev' && step > 0) {
      step--;
      render(-1);
    } else if (a.dataset.wl === 'next') {
      if (step < STEPS.length - 1) {
        step++;
        render(1);
      } else {
        finish();
      }
    }
  }, { signal: ac.signal });
  storage.onChanged((area, key, value) => {
    if (area !== 'local' || ac.signal.aborted) return;
    if (key === 'quotes') quotes = value || '';
    if (key === 'secrets') secrets = { ...(value || {}) };
  });

  // 欢迎页不因 Esc 意外关闭；需要时点“跳过”。「新功能」可以按 Esc 关掉，和点「知道了」一样
  dialog.addEventListener(
    'cancel',
    (e) => {
      e.preventDefault();
      if (news) finish();
    },
    { signal: ac.signal },
  );

  render(1);
  dialog.showModal();
  wl.focus({ preventScroll: true });
}
