// 时间与日期。每一位数字单独渲染，变化时旧数字向上滚出、新数字从下方滚入。
import { t, tc, lang, isEn } from './i18n.js';
import { lunarInfo, ZODIAC } from './lunar.js';

const pad = (n) => String(n).padStart(2, '0');
const fmts = new Map();
const fmt = (opts) => {
  const key = lang() + JSON.stringify(opts);
  if (!fmts.has(key)) fmts.set(key, new Intl.DateTimeFormat(lang(), opts));
  return fmts.get(key);
};

/** “12月10日 星期四” / “Thursday, December 10” */
export function formatDate(d = new Date()) {
  if (isEn()) return fmt({ weekday: 'long', month: 'long', day: 'numeric' }).format(d);
  return `${fmt({ month: 'long', day: 'numeric' }).format(d)} ${fmt({ weekday: 'long' }).format(d)}`;
}

/** 农历：“冬月初二”，逢节日、节气时附上名称；title 是完整的说法（含干支纪年）。 */
export function formatLunar(d = new Date()) {
  const info = lunarInfo(d);
  if (!info) return null;
  const extra = [info.festival && t(info.festival), info.term && tc('节气', info.term)].filter(Boolean);
  const zodiac = t(`${ZODIAC[info.zodiac]}年`); // i18n-ignore（鼠年 … 猪年都有译文）
  if (isEn()) {
    const md = `${info.leap ? 'leap ' : ''}${info.month}/${info.day}`;
    const full = `${info.leap ? 'leap ' : ''}month ${info.month}, day ${info.day}`;
    return { text: [t('农历 {md}', { md }), ...extra].join(', '), title: t('农历{ganzhi}年（{zodiac}）{date}', { ganzhi: info.ganzhi, zodiac, date: full }) };
  }
  const date = info.monthName + info.dayName;
  return { text: [date, ...extra].join(' '), title: t('农历{ganzhi}年（{zodiac}）{date}', { ganzhi: info.ganzhi, zodiac, date }) };
}

const reduceMotion = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const EASE = 'cubic-bezier(0.2, 0, 0, 1)';

/** 把一位数字换成新值；animate 为 false 时直接替换。 */
function roll(slot, next, animate) {
  const cur = slot.firstElementChild;
  if (cur.textContent === next) return;
  const prev = cur.textContent;
  cur.textContent = next;
  if (!animate || !cur.animate) return;
  for (const stale of slot.querySelectorAll('.old')) stale.remove();
  const old = document.createElement('span');
  old.className = 'old';
  old.textContent = prev;
  old.setAttribute('aria-hidden', 'true');
  slot.append(old);
  if (reduceMotion?.matches) {
    cur.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 220, easing: 'linear' });
    old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, easing: 'linear', fill: 'forwards' }).finished.then(
      () => old.remove(),
      () => old.remove(),
    );
    return;
  }
  cur.animate(
    [
      { transform: 'translateY(62%)', opacity: 0, filter: 'blur(2px)' },
      { transform: 'none', opacity: 1, filter: 'blur(0)' },
    ],
    { duration: 620, easing: EASE },
  );
  old
    .animate(
      [
        { transform: 'none', opacity: 1, filter: 'blur(0)' },
        { opacity: 0, offset: 0.7 },
        { transform: 'translateY(-62%)', opacity: 0, filter: 'blur(2px)' },
      ],
      { duration: 520, easing: EASE, fill: 'forwards' },
    )
    .finished.then(
      () => old.remove(),
      () => old.remove(),
    );
}

const digits = (s) => [...s].map((d) => `<span class="dg"><span class="cur">${d}</span></span>`).join('');
function clockDigits(hh, mm, ss) {
  const hm = `<span class="hm"><span class="hh">${digits(hh)}</span><span class="colon">:</span><span class="mm">${digits(mm)}</span></span>`;
  return ss ? `${hm}<span class="ss"><span class="sec"><span class="colon">:</span>${digits(ss)}</span></span>` : hm;
}

// 设置里的缩略图沿用真实时钟的排版，不启动计时器。
export const clockPreview = (showSeconds) => clockDigits('08', '15', showSeconds ? '42' : '');

export function createClock({ timeEl, dateEl, lunarEl, getOpts, onTick }) {
  let timer = 0;
  let lastDate = '';
  let lastLunar = '';
  let shape = '';
  let slots = [];

  function build(hh, mm, ss, ampm) {
    // 中文“上午 9:41”，英文“9:41 AM”
    const ap = ampm ? `<span class="ampm${isEn() ? ' after' : ''}">${ampm}</span>` : '';
    timeEl.innerHTML = (isEn() ? '' : ap) + clockDigits(hh, mm, ss) + (isEn() ? ap : '');
    slots = [...timeEl.querySelectorAll('.dg')];
  }

  function render(animate) {
    const now = new Date();
    const { clockTheme, clock24h, showSeconds, showLunar } = getOpts();
    if (timeEl.dataset.clockTheme !== clockTheme) timeEl.dataset.clockTheme = clockTheme;
    let h = now.getHours();
    let ampm = '';
    if (!clock24h) {
      ampm = h < 12 ? t('上午') : t('下午');
      h = h % 12 || 12;
    }
    const hh = clock24h ? pad(h) : String(h);
    const mm = pad(now.getMinutes());
    const ss = showSeconds ? pad(now.getSeconds()) : '';
    const nextShape = `${hh.length}|${ampm ? 1 : 0}|${showSeconds ? 1 : 0}|${lang()}`;
    if (nextShape !== shape) {
      shape = nextShape;
      build(hh, mm, ss, ampm);
    } else {
      const ap = timeEl.querySelector('.ampm');
      if (ap && ap.textContent !== ampm) ap.textContent = ampm;
      const chars = [...(hh + mm + ss)];
      const live = animate && !document.hidden;
      slots.forEach((slot, i) => roll(slot, chars[i], live));
    }
    timeEl.dateTime = now.toISOString();
    timeEl.setAttribute('aria-label', now.toLocaleTimeString(lang(), { hour: 'numeric', minute: '2-digit', hour12: !clock24h }));
    const date = formatDate(now);
    if (date !== lastDate) {
      lastDate = date;
      dateEl.textContent = date;
    }
    if (lunarEl) {
      // 农历只在日期变化或开关切换时重算
      const key = showLunar ? `${date}|${lang()}` : '';
      if (key !== lastLunar) {
        lastLunar = key;
        const l = showLunar ? formatLunar(now) : null;
        lunarEl.hidden = !l;
        lunarEl.textContent = l?.text || '';
        if (l) lunarEl.title = l.title;
        else lunarEl.removeAttribute('title');
      }
    }
    onTick?.();
  }

  function tick(animate = true) {
    render(animate);
    const now = Date.now();
    const delay = getOpts().showSeconds ? 1000 - (now % 1000) : 60000 - (now % 60000);
    timer = setTimeout(tick, delay + 8);
  }

  function refresh() {
    clearTimeout(timer);
    tick(false);
  }

  tick(false);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refresh();
  });

  return { refresh };
}
