// 网站图标：读取浏览器缓存的图标（_favicon）；没有缓存时用字母徽标代替。
import { faviconUrl } from './platform.js';
import { siteKey } from './history.js';
import { esc } from './ui.js';
import { ENGINES } from './engines.js';
import { icon } from './icons.js';

// 浏览器没有缓存某个网站的图标时，_favicon 会返回一个通用的地球图标；
// 与“不存在的网站”的图标比对，相同就改用首字母。
const sigCache = new Map();
async function iconSig(src) {
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = new OffscreenCanvas(16, 16);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, 16, 16);
  const d = ctx.getImageData(0, 0, 16, 16).data;
  let h = 0;
  for (let i = 0; i < d.length; i += 4) h = (h * 31 + (d[i] >> 3) * 7 + (d[i + 1] >> 3) * 3 + (d[i + 2] >> 3) + (d[i + 3] >> 4)) >>> 0;
  return h;
}
export async function realFavicon(url, size = 64) {
  const src = faviconUrl(url, size);
  if (!src) return '';
  const key = `${size}|${siteKey(url)}`;
  if (sigCache.has(key)) return sigCache.get(key);
  const p = (async () => {
    const defKey = `default|${size}`;
    if (!sigCache.has(defKey)) sigCache.set(defKey, iconSig(faviconUrl('https://favicon-default.invalid/', size)).catch(() => -1));
    try {
      const [sig, def] = await Promise.all([iconSig(src), sigCache.get(defKey)]);
      return sig === def ? '' : src;
    } catch {
      return '';
    }
  })();
  sigCache.set(key, p);
  return p;
}


// ================================================================== 搜索引擎图标
/**
 * 内置引擎直接用随扩展附带的官网图标；自定义引擎先显示首字母徽标，
 * 浏览器里有该网站的图标时再换成图标（见 hydrateEngineIcons）。
 * 浏览器默认引擎不知道具体是哪个，用放大镜表示。
 */
export function engineIconHtml(id, cls = '') {
  const e = ENGINES[id];
  if (!e) return `<span class="eng-ic ${cls}"><span class="eng-mark">?</span></span>`;
  if (e.native) return `<span class="eng-ic native ${cls}" data-eng="${esc(id)}" data-done="1">${icon('search')}</span>`;
  const mark = `<span class="eng-mark">${esc(e.mark || [...e.name][0])}</span>`;
  if (e.icon)
    return `<span class="eng-ic official ${cls}" data-eng="${esc(id)}" data-done="1" style="--eng:${esc(e.color || '#777')}">${mark}<img src="${esc(e.icon)}" alt="" decoding="async" draggable="false"></span>`;
  return `<span class="eng-ic ${cls}" data-eng="${esc(id)}" style="--eng:${esc(e.color || '#777')}">${mark}</span>`;
}

// 官网图标加载失败时（例如文件缺失）退回首字母徽标。error 事件不冒泡，在捕获阶段统一处理。
if (typeof document !== 'undefined')
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || !img.parentElement?.classList.contains('official')) return;
      img.parentElement.classList.remove('official');
      img.remove();
    },
    true,
  );

export function hydrateEngineIcons(root) {
  for (const el of root.querySelectorAll('.eng-ic[data-eng]:not([data-done])')) {
    el.dataset.done = '1';
    const e = ENGINES[el.dataset.eng];
    if (!e?.home) continue;
    realFavicon(e.home, 64).then((src) => {
      if (!src || !el.isConnected) return;
      const img = document.createElement('img');
      img.alt = '';
      img.src = src;
      img.onload = () => el.classList.add('has-img');
      el.append(img);
    });
  }
}
