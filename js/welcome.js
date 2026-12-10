// 首次打开时的欢迎页：选择外观与壁纸、选择天气来源、决定一言与面板，再设置搜索优先级。
import { settings, updateSettings } from './store.js';
import { icon } from './icons.js';
import { openMenu } from './ui.js';
import { pickBackup } from './data.js';
import { LANGUAGE_OPTIONS } from './settings-ui.js';
import { isEn, t } from './i18n.js';
import { pingEngine } from './engines.js';
import { storage } from './platform.js';
import { loadCustomQuotes } from './widgets.js';
import {
  cardTheme,
  cardWallpaper,
  cardHitokoto,
  cardWeather,
  cardPanels,
  cardPing,
  cardEngines,
  cardSmart,
  bindSettings,
  loadSecrets,
} from './settings-ui.js';

let secrets = {};
let quotes = '';

const STEPS = [
  {
    title: '你好。',
    lead: '这里打开时只有时间、日期和一个搜索框。<br>其余的一切，都由你决定。先选一个你喜欢的样子。',
    body: (s) => cardWallpaper() + cardTheme(s),
    // 应用商店要求在扩展自己的界面里说明会处理哪些数据
    note: '数据都保存在你的浏览器里，不会发给开发者。输入的搜索词会发给搜索引擎获取联想，开启翻译时英文还会发给翻译服务；开启天气后，所在城市或位置会发给天气服务。',
  },
  {
    title: '今天天气怎么样？',
    lead: '天气默认关闭。先选一个数据来源：<b>Open-Meteo</b> 免费、无需注册，打开就能用；<b>和风天气</b>需要注册一个免费账号，国内的数据更细致。选好城市后，天气会自动打开。',
    body: (s) => cardWeather(s, secrets, { guide: true }),
  },
  {
    title: '再多一点点。',
    lead: '一言会安静地待在日期下方，也可以换成你自己写的句子。聚焦搜索框时，下方会出现常用网站、天气、待办与便签——顺序和去留都由你定。',
    body: (s) => cardHitokoto(s, quotes) + cardPanels(s),
  },
  {
    title: '搜索，按你的方式。',
    lead: '默认使用浏览器设置里的搜索引擎。打开 ConConnect，按下回车的那一刻会检测各引擎能否连通，按你排好的顺序选用第一个能连通的。',
    body: (s) => cardPing(s, { compact: true }) + cardEngines(s, { compact: true }) + cardSmart(s),
  },
];

export function openWelcome(dialog) {
  if (dialog.open) return;
  let step = 0;

  // 打开时把焦点放在对话框本身（而不是“下一步”），避免一打开就出现焦点框；键盘用户按 Tab 进入各控件
  dialog.innerHTML = `<div class="wl" tabindex="-1" autofocus>
    <header class="wl-head">
      <div class="wl-dots" aria-hidden="true">${STEPS.map(() => '<i></i>').join('')}</div>
      <button type="button" class="btn text state wl-lang" data-wl="lang" aria-haspopup="menu">${icon('globe')}<span></span></button>
      <button type="button" class="btn text state" data-wl="skip">${t('跳过')}</button>
    </header>
    <div class="wl-body"></div>
    <footer class="wl-foot">
      <button type="button" class="btn text state" data-wl="prev">${t('上一步')}</button>
      <button type="button" class="btn text state" data-wl="restore">${icon('upload')}${t('从备份恢复')}</button>
      <span class="spacer"></span>
      <button type="button" class="btn filled state" data-wl="next">${t('下一步')}</button>
    </footer>
  </div>`;

  const body = dialog.querySelector('.wl-body');
  Promise.all([loadSecrets(), loadCustomQuotes()]).then(([a, b]) => {
    secrets = a;
    quotes = b;
  });
  const prevBtn = dialog.querySelector('[data-wl="prev"]');
  const restoreBtn = dialog.querySelector('[data-wl="restore"]');
  const langBtn = dialog.querySelector('[data-wl="lang"]');
  const nextBtn = dialog.querySelector('[data-wl="next"]');
  const binding = bindSettings(body, { rerender: () => render(0) });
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
    restoreBtn.hidden = step !== 0;
    langBtn.lastChild.textContent = isEn() ? 'English' : '中文';
    nextBtn.textContent = step === STEPS.length - 1 ? t('开始使用') : t('下一步');
    binding.refreshDynamic();
    ro.disconnect();
    ro.observe(body);
    ro.observe(body.firstElementChild);
    edges();
    if (step === STEPS.length - 1 && s.pingEnabled) for (const id of s.engineOrder.filter((x) => s.engineEnabled[x] !== false)) pingEngine(id, s.pingTimeout);
  }

  async function finish() {
    await updateSettings({ onboarded: true });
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
  });
  storage.onChanged((area, key, value) => {
    if (area !== 'local') return;
    if (key === 'quotes') quotes = value || '';
    if (key === 'secrets') secrets = { ...(value || {}) };
  });

  // 欢迎页不因 Esc 意外关闭；需要时点“跳过”
  dialog.addEventListener('cancel', (e) => e.preventDefault());

  render(1);
  dialog.showModal();
  wl.focus({ preventScroll: true });
}
