// 通用界面工具：涟漪、提示条、菜单、开关等。
// 开关的 label、分段按钮与菜单项的文字、提示条的文字与按钮都会经过 t()：调用处直接写中文原文即可；
// 带变量的文字由调用处先 t('…{n}', { n }) 再传进来（已翻译的文字再经过 t() 不会变）。
import { icon } from './icons.js';
import { t } from './i18n.js';

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export function debounce(fn, ms) {
  let timer;
  const d = (...a) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...a), ms);
  };
  d.cancel = () => clearTimeout(timer);
  return d;
}

export function switchHtml({ id = '', key = '', checked = false, label = '', disabled = false } = {}) {
  return `<span class="switch"><input type="checkbox" role="switch"${id ? ` id="${esc(id)}"` : ''}${
    key ? ` data-key="${esc(key)}"` : ''
  }${checked ? ' checked' : ''}${disabled ? ' disabled' : ''} aria-label="${esc(
    t(label),
  )}"><span class="track"></span><span class="handle"><svg viewBox="0 0 24 24"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"/></svg></span></span>`;
}

export function segHtml(name, options, value) {
  return `<div class="seg" role="group" data-seg="${esc(name)}">${options
    .map(
      ([v, label]) =>
        `<button type="button" class="state" data-value="${esc(v)}" aria-pressed="${String(
          String(v) === String(value),
        )}">${esc(t(label))}</button>`,
    )
    .join('')}</div>`;
}

// ---------------------------------------------------------------- 涟漪
export function initRipple(root = document) {
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const host = e.target.closest('.state');
    if (!host || host.disabled || host.getAttribute('aria-disabled') === 'true') return;
    const r = host.getBoundingClientRect();
    const size = Math.hypot(r.width, r.height) * 2;
    const span = document.createElement('span');
    span.className = 'ripple';
    span.style.width = span.style.height = `${size}px`;
    span.style.left = `${e.clientX - r.left - size / 2}px`;
    span.style.top = `${e.clientY - r.top - size / 2}px`;
    host.append(span);
    const release = () => {
      span.classList.add('out');
      setTimeout(() => span.remove(), 550);
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
  });
}

// 模态对话框（欢迎页、导入导出等）处在浏览器的顶层，挂在 body 上的菜单和提示条会被它盖住，
// 所以有模态对话框时改挂到对话框里面（position: fixed 照样相对窗口定位）
function layerHost(anchor) {
  return anchor?.closest?.('dialog:modal') || [...document.querySelectorAll('dialog:modal')].pop() || document.body;
}

// ---------------------------------------------------------------- 提示条
let snackTimer = 0;
export function snackbar(message, { action, onAction, duration = 4000 } = {}) {
  let el = document.getElementById('snackbar');
  if (!el) {
    el = document.createElement('div');
    el.id = 'snackbar';
    el.className = 'snackbar';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
  }
  const host = layerHost();
  if (el.parentElement !== host) host.append(el);
  const hide = () => el.classList.remove('show');
  el.innerHTML = `<span class="msg">${esc(t(message))}</span>${
    action ? `<button class="btn text state" type="button">${esc(t(action))}</button>` : ''
  }`;
  if (action) {
    el.querySelector('button').addEventListener('click', () => {
      hide();
      onAction?.();
    });
  }
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(snackTimer);
  snackTimer = setTimeout(hide, duration);
  return hide;
}

// ---------------------------------------------------------------- 菜单
let openMenuEl = null;
let menuCleanup = null;
// 最近一次按下鼠标 / 触摸的时间：用来区分菜单是用鼠标还是用键盘打开的
let pointerAt = -Infinity;
if (typeof document !== 'undefined') document.addEventListener('pointerdown', () => (pointerAt = performance.now()), true);

export function closeMenu() {
  menuCleanup?.();
  openMenuEl?.remove();
  openMenuEl = null;
  menuCleanup = null;
}

/**
 * items: [{ label, icon, trail, checked, onSelect } | '-']
 */
/** under：菜单放在这个元素的下方（默认放在 anchor 下方），右侧与 anchor 对齐。 */
export function openMenu(anchor, items, { placement = 'below', under = null, className = '' } = {}) {
  closeMenu();
  const m = document.createElement('div');
  m.className = `menu${className ? ` ${className}` : ''}`;
  m.setAttribute('role', 'menu');
  m.innerHTML = items
    .map((it, i) =>
      it === '-'
        ? '<div class="menu-sep" role="separator"></div>'
        : `<button type="button" class="menu-item state" role="menuitem" data-i="${i}"${
            it.checked != null ? ` aria-checked="${it.checked}"` : ''
          }>${it.lead || (it.icon ? icon(it.icon) : '')}<span class="grow">${esc(t(it.label))}</span>${it.trail || ''}</button>`,
    )
    .join('');
  layerHost(anchor).append(m);
  const a = anchor.getBoundingClientRect();
  const mr = m.getBoundingClientRect();
  const below = under ? under.getBoundingClientRect().bottom : a.bottom;
  let top = placement === 'above' ? a.top - mr.height - 8 : below + 8;
  if (top + mr.height > innerHeight - 8) top = Math.max(8, a.top - mr.height - 8);
  const left = Math.min(Math.max(8, a.right - mr.width), innerWidth - mr.width - 8);
  m.style.top = `${top}px`;
  m.style.left = `${left}px`;
  m.addEventListener('click', (e) => {
    const b = e.target.closest('.menu-item');
    if (!b) return;
    const it = items[Number(b.dataset.i)];
    closeMenu();
    it.onSelect?.();
  });
  const onDown = (e) => {
    if (!m.contains(e.target) && !anchor.contains(e.target)) closeMenu();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      closeMenu();
      anchor.focus?.();
    }
  };
  setTimeout(() => document.addEventListener('pointerdown', onDown, true));
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', closeMenu, { once: true });
  menuCleanup = () => {
    document.removeEventListener('pointerdown', onDown, true);
    document.removeEventListener('keydown', onKey, true);
  };
  openMenuEl = m;
  // 键盘打开时焦点放在第一项（显示焦点框）；鼠标打开时放在菜单本身，不显示焦点框，按 Tab 仍可进入各项。
  // 直接聚焦第一项的话，焦点从搜索框（输入框总是显示焦点框）移过来，浏览器会沿用焦点框
  if (performance.now() - pointerAt < 1000) {
    m.tabIndex = -1;
    m.focus({ preventScroll: true });
  } else {
    m.querySelector('.menu-item')?.focus({ preventScroll: true });
  }
  return m;
}

export function isMenuOpen() {
  return !!openMenuEl;
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.append(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}
