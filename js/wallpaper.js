// 壁纸：无 / 必应每日一图 / 本地图片 / 图片链接。
// - 原图存在 IndexedDB；另存一张小尺寸预览到 localStorage，boot.js 在首帧前就把它铺上，打开新标签页不闪烁；
// - 分析图片：提取主题色（可关闭），并按时间、日期所在区域的亮度决定文字用浅色还是深色。
// 壁纸只存在本机（storage.local），不随账号同步。
import { storage, xfetch } from './platform.js';
import { rgbToLch, yToLstar, srgbToLinear, hexToLch, tone } from './theme.js';
import { t, isEn } from './i18n.js';

export const WP_DEFAULTS = Object.freeze({
  type: 'none', // none | bing | upload | url
  url: '',
  dim: 20, // 暗化 0–70（%）
  blur: 0, // 模糊 0–30（px）
  adapt: true, // 根据壁纸自动配色
  seed: null, // 提取出的主题色（#rrggbb 或 'mono'）
  heroY: null, // 时间区域的平均相对亮度（0–1）
  stored: false, // 图片是否已存入 IndexedDB
  ver: 0,
  meta: null, // 必应：{ key, title, copyright, link, checked }
});

const BOOT_KEY = 'ext:wp';
const FILE = 'wallpaper';
const PREVIEW = 'wallpaper:preview';
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

let state = normalize(null);

function normalize(raw) {
  const s = { ...WP_DEFAULTS, ...(raw || {}) };
  s.dim = clamp(Number(s.dim) || 0, 0, 70);
  s.blur = clamp(Number(s.blur) || 0, 0, 30);
  if (!['none', 'bing', 'upload', 'url'].includes(s.type)) s.type = 'none';
  return s;
}

export async function loadWallpaper() {
  state = normalize(await storage.get('local', 'wallpaper'));
  return state;
}

export const wallpaper = () => state;
export const hasWallpaper = (w = state) => w.type !== 'none' && (w.stored || (w.type === 'url' && !!w.url));

const listeners = new Set();
let watching = false;
const emit = (external) => listeners.forEach((cb) => cb(state, { external }));

async function save(patch) {
  state = normalize({ ...state, ...patch });
  await storage.set('local', 'wallpaper', state);
  await writeBoot();
  emit(false);
  return state;
}

/** cb(state, { external })：external 为 false 表示是本页自己改的。 */
export function onWallpaperChanged(cb) {
  listeners.add(cb);
  if (watching) return;
  watching = true;
  storage.onChanged((area, key, value) => {
    if (area !== 'local' || key !== 'wallpaper') return;
    const next = normalize(value);
    if (JSON.stringify(next) === JSON.stringify(state)) return;
    state = next;
    emit(true);
  });
}

/** 主题色：开启“根据壁纸配色”且分析成功时用壁纸的颜色，否则用设置里选的。 */
export function themeSeed(settings, w = state) {
  return hasWallpaper(w) && w.adapt && w.seed ? w.seed : settings.seedColor;
}

/** 文字颜色：浅色（白字）还是深色（黑字）。考虑了暗化遮罩。 */
export function inkOf(w = state) {
  if (w.heroY == null) return 'light';
  const y = w.heroY * (1 - w.dim / 100);
  return yToLstar(y) > 66 ? 'dark' : 'light';
}

function inkVars(w) {
  const ink = inkOf(w);
  let main = ink === 'light' ? '#ffffff' : '#14161a';
  if (w.adapt && w.seed && w.seed !== 'mono') {
    const [, , h] = hexToLch(w.seed);
    main = ink === 'light' ? tone(h, 6, 99) : tone(h, 10, 10);
  }
  return {
    '--hero-ink': main,
    '--hero-ink-2': `color-mix(in srgb, ${main} ${ink === 'light' ? 84 : 74}%, transparent)`,
    '--hero-shadow':
      ink === 'light'
        ? '0 1px 2px rgb(0 0 0 / 0.28), 0 2px 22px rgb(0 0 0 / 0.26)'
        : '0 0 1px rgb(255 255 255 / 0.4), 0 0 22px rgb(255 255 255 / 0.32)',
  };
}

// ------------------------------------------------------------------ IndexedDB
let dbPromise = null;
function openDb() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open('externalst', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('files');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const trx = db.transaction('files', mode);
    const req = fn(trx.objectStore('files'));
    trx.oncomplete = () => resolve(req?.result);
    trx.onerror = () => reject(trx.error);
    trx.onabort = () => reject(trx.error);
  });
}
const putFile = (key, value) => tx('readwrite', (st) => st.put(value, key));
const getFile = (key) => tx('readonly', (st) => st.get(key));
const delFile = (key) => tx('readwrite', (st) => st.delete(key));

// ------------------------------------------------------------------ 图片处理与分析
const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

async function encode(bmp, w, h, quality) {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bmp, 0, 0, w, h);
  return c.convertToBlob({ type: 'image/webp', quality });
}

/** 按页面的 cover 方式裁切后，统计可见区域：主题色 + 时间区域亮度。 */
function analyze(bmp) {
  const w = 120;
  const h = Math.max(30, Math.round((w * bmp.height) / bmp.width));
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0, w, h);
  const { data } = ctx.getImageData(0, 0, w, h);

  // 屏幕上实际能看到的范围（background-size: cover，居中）
  const va = Math.max(0.5, (globalThis.innerWidth || 1600) / (globalThis.innerHeight || 1000));
  const ia = w / h;
  let x0 = 0;
  let x1 = w;
  let y0 = 0;
  let y1 = h;
  if (ia > va) {
    const vis = (h * va) / 2;
    x0 = w / 2 - vis;
    x1 = w / 2 + vis;
  } else {
    const vis = w / va / 2;
    y0 = h / 2 - vis;
    y1 = h / 2 + vis;
  }
  const vw = x1 - x0;
  const vh = y1 - y0;
  // 时间、日期、一言大致所在的区域
  const hx0 = x0 + vw * 0.2;
  const hx1 = x0 + vw * 0.8;
  const hy0 = y0 + vh * 0.1;
  const hy1 = y0 + vh * 0.62;

  const bins = 36;
  const score = new Float64Array(bins);
  const sx = new Float64Array(bins);
  const sy = new Float64Array(bins);
  const sc = new Float64Array(bins);
  let heroSum = 0;
  let heroN = 0;
  let chromatic = 0;
  let n = 0;
  for (let y = Math.floor(y0); y < Math.ceil(y1); y++) {
    for (let x = Math.floor(x0); x < Math.ceil(x1); x++) {
      const i = (y * w + x) * 4;
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      n++;
      if (x >= hx0 && x < hx1 && y >= hy0 && y < hy1) {
        heroSum += 0.2126 * srgbToLinear(r / 255) + 0.7152 * srgbToLinear(g / 255) + 0.0722 * srgbToLinear(b / 255);
        heroN++;
      }
      const [L, C, H] = rgbToLch(r, g, b);
      if (C < 14 || L < 16 || L > 94) continue;
      const wgt = C * (1 - Math.abs(L - 58) / 90);
      const bin = Math.floor(H / (360 / bins)) % bins;
      const rad = (H * Math.PI) / 180;
      score[bin] += wgt;
      sx[bin] += Math.cos(rad) * wgt;
      sy[bin] += Math.sin(rad) * wgt;
      sc[bin] += C * wgt;
      chromatic += wgt;
    }
  }
  const heroY = heroN ? heroSum / heroN : null;
  // 几乎没有彩色的图片（黑白照片、灰色调）用单色方案
  if (chromatic < n * 4) return { seed: 'mono', heroY };
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < bins; i++) {
    const s = score[(i + bins - 1) % bins] * 0.5 + score[i] + score[(i + 1) % bins] * 0.5;
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  }
  let X = 0;
  let Y = 0;
  let C = 0;
  let W = 0;
  for (const k of [best - 1, best, best + 1]) {
    const j = (k + bins) % bins;
    X += sx[j];
    Y += sy[j];
    C += sc[j];
    W += score[j];
  }
  const hue = ((Math.atan2(Y, X) * 180) / Math.PI + 360) % 360;
  const chroma = Math.max(30, Math.min(60, C / W));
  return { seed: tone(hue, chroma, 52), heroY };
}

/** 收下一张新图片：缩放到合适尺寸、生成预览、分析颜色，存入 IndexedDB。 */
async function ingest(blob) {
  const bmp = await createImageBitmap(blob);
  try {
    const dpr = globalThis.devicePixelRatio || 1;
    const target = Math.min(3840, Math.max(1920, Math.round((globalThis.screen?.width || 1920) * dpr)));
    const scale = Math.min(1, target / bmp.width);
    const fw = Math.round(bmp.width * scale);
    const fh = Math.round(bmp.height * scale);
    const full = scale < 1 || blob.size > 3e6 || !/^image\/(jpeg|webp|png|avif)$/.test(blob.type) ? await encode(bmp, fw, fh, 0.9) : blob;
    const pw = Math.min(960, bmp.width);
    const preview = await blobToDataUrl(await encode(bmp, pw, Math.round((bmp.height * pw) / bmp.width), 0.6));
    const info = analyze(bmp);
    await putFile(FILE, full);
    await putFile(PREVIEW, preview);
    return { ...info, preview };
  } finally {
    bmp.close();
  }
}

// ------------------------------------------------------------------ 首帧缓存（boot.js 读取）
async function writeBoot(preview) {
  try {
    if (!hasWallpaper()) {
      localStorage.removeItem(BOOT_KEY);
      return;
    }
    let img = preview;
    if (!img) {
      const prev = JSON.parse(localStorage.getItem(BOOT_KEY) || 'null');
      if (prev?.ver === state.ver && prev.img) img = prev.img;
      else if (state.stored) img = (await getFile(PREVIEW)) || '';
      else img = state.url;
    }
    const data = { ver: state.ver, img, ink: inkOf(), dim: state.dim, blur: state.blur, vars: inkVars(state) };
    localStorage.setItem(BOOT_KEY, JSON.stringify(data));
  } catch {
    /* 存储已满或不可用：只是首帧会晚一点出现壁纸 */
  }
}

// ------------------------------------------------------------------ 设置壁纸
export async function setNone() {
  await delFile(FILE).catch(() => {});
  await delFile(PREVIEW).catch(() => {});
  return save({ type: 'none', url: '', stored: false, seed: null, heroY: null, meta: null, ver: state.ver + 1 });
}

export async function setUpload(file) {
  if (!file?.type?.startsWith('image/')) throw new Error(t('请选择图片文件'));
  const info = await ingest(file);
  const next = await save({ type: 'upload', url: '', stored: true, seed: info.seed, heroY: info.heroY, meta: null, ver: state.ver + 1 });
  await writeBoot(info.preview);
  return next;
}

/** 图片链接：能读到像素就存到本机并分析；网站不允许跨域读取时，仍可显示，但无法自动配色。 */
export async function setUrl(url) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error(t('只支持 http / https 链接'));
  try {
    const r = await fetch(u, { credentials: 'omit', signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const blob = await r.blob();
    const info = await ingest(blob);
    const next = await save({ type: 'url', url: u.href, stored: true, seed: info.seed, heroY: info.heroY, meta: null, ver: state.ver + 1 });
    await writeBoot(info.preview);
    return { state: next, analyzed: true };
  } catch (err) {
    // 先确认图片本身能显示
    await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = resolve;
      img.onerror = () => reject(new Error(t('无法加载这张图片')));
      img.src = u.href;
    }).catch((e) => {
      throw err instanceof TypeError ? e : err;
    });
    await delFile(FILE).catch(() => {});
    const next = await save({ type: 'url', url: u.href, stored: false, seed: null, heroY: null, meta: null, ver: state.ver + 1 });
    return { state: next, analyzed: false };
  }
}

async function bingInfo() {
  // 图片说明的语言跟随界面语言（不同地区的每日一图也可能不同）
  const r = await xfetch(`https://www.bing.com/HPImageArchive.aspx?format=js&idx=0&n=1&mkt=${isEn() ? 'en-US' : 'zh-CN'}`, {
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`bing ${r.status}`);
  const im = (await r.json())?.images?.[0];
  if (!im?.urlbase) throw new Error('bing empty');
  const wide = (globalThis.screen?.width || 1920) * (globalThis.devicePixelRatio || 1) > 2400;
  return {
    key: im.fullstartdate || im.startdate || im.urlbase,
    url: `https://www.bing.com${im.urlbase}${wide ? '_UHD.jpg' : '_1920x1080.jpg'}`,
    title: im.title || '',
    copyright: im.copyright || '',
    link: im.copyrightlink || '',
  };
}

/** 必应每日一图：force 为 true 时立即检查；否则每 3 小时最多检查一次，图片变了才下载。 */
export async function setBing({ force = true } = {}) {
  const meta = state.type === 'bing' ? state.meta : null;
  if (!force && meta?.checked && Date.now() - meta.checked < 3 * 3600e3) return state;
  const info = await bingInfo();
  if (state.type === 'bing' && state.stored && meta?.key === info.key) {
    return save({ meta: { ...meta, checked: Date.now() } });
  }
  const r = await xfetch(info.url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`bing image ${r.status}`);
  const res = await ingest(await r.blob());
  const next = await save({
    type: 'bing',
    url: '',
    stored: true,
    seed: res.seed,
    heroY: res.heroY,
    meta: { key: info.key, title: info.title, copyright: info.copyright, link: info.link, checked: Date.now() },
    ver: state.ver + 1,
  });
  await writeBoot(res.preview);
  return next;
}

// ------------------------------------------------------------------ 备份与恢复（data.js）
/** 存在本机的壁纸原图（本地上传或图片链接下载的那张）；没有返回 null。 */
export async function wallpaperFile(w = state) {
  if (!w.stored || !['upload', 'url'].includes(w.type)) return null;
  return (await getFile(FILE).catch(() => null)) || null;
}

/** 从备份恢复壁纸：带了图片就重新存入并分析；必应壁纸在下次打开起始页时重新下载。 */
export async function restoreWallpaper(saved, image) {
  const base = normalize(saved);
  const ver = state.ver + 1;
  await delFile(FILE).catch(() => {});
  await delFile(PREVIEW).catch(() => {});
  if (image && ['upload', 'url'].includes(base.type)) {
    const info = await ingest(image);
    const next = await save({ ...base, stored: true, seed: info.seed, heroY: info.heroY, ver });
    await writeBoot(info.preview);
    return next;
  }
  const look = { dim: base.dim, blur: base.blur, adapt: base.adapt };
  if (base.type === 'bing') return save({ ...WP_DEFAULTS, ...look, type: 'bing', meta: null, ver });
  if (base.type === 'url' && base.url) return save({ ...WP_DEFAULTS, ...look, type: 'url', url: base.url, ver });
  return save({ ...WP_DEFAULTS, ...look, ver });
}

/** 删除全部数据时调用：清空 IndexedDB 里的壁纸文件。 */
export async function clearWallpaperFiles() {
  await tx('readwrite', (st) => st.clear());
}

/** 新标签页打开时调用：必应壁纸到了新的一天就换。 */
export function refreshWallpaper() {
  if (state.type === 'bing') return setBing({ force: false }).catch(() => state);
  return Promise.resolve(state);
}

export function setLook(patch) {
  const allowed = {};
  for (const k of ['dim', 'blur', 'adapt']) if (k in patch) allowed[k] = patch[k];
  return save(allowed);
}

/** 当前壁纸的 URL（blob: 或远程地址），用于页面和设置里的预览；没有返回 ''。 */
export async function wallpaperSrc(w = state) {
  if (!hasWallpaper(w)) return '';
  if (w.stored) {
    const blob = await getFile(FILE).catch(() => null);
    return blob ? URL.createObjectURL(blob) : '';
  }
  return w.url;
}

export async function previewSrc(w = state) {
  if (!hasWallpaper(w)) return '';
  if (w.stored) return (await getFile(PREVIEW).catch(() => '')) || '';
  return w.url;
}

// ------------------------------------------------------------------ 显示在起始页
let currentSrc = '';
let mountedVer = -1;

/** el：#wallpaper 容器，内含 .wp-base（首帧预览）与 .wp-full（原图）。 */
export async function mountWallpaper(el) {
  const root = document.documentElement;
  const w = state;
  if (!hasWallpaper(w)) {
    delete root.dataset.wp;
    for (const k of ['--hero-ink', '--hero-ink-2', '--hero-shadow', '--wp-img', '--wp-blur-n']) root.style.removeProperty(k);
    el.querySelector('.wp-full').style.backgroundImage = '';
    el.querySelector('.wp-full').classList.remove('ready');
    if (currentSrc.startsWith('blob:')) URL.revokeObjectURL(currentSrc);
    currentSrc = '';
    mountedVer = -1;
    return;
  }
  root.dataset.wp = inkOf(w);
  root.style.setProperty('--wp-dim', String(w.dim / 100));
  root.style.setProperty('--wp-blur', `${w.blur}px`);
  root.style.setProperty('--wp-blur-n', String(w.blur)); // 卡片据此决定底色深浅（模糊弱时更实）
  for (const [k, v] of Object.entries(inkVars(w))) root.style.setProperty(k, v);
  if (mountedVer === w.ver) return;
  mountedVer = w.ver;
  const src = await wallpaperSrc(w);
  if (mountedVer !== w.ver || !src) return;
  const full = el.querySelector('.wp-full');
  const img = new Image();
  img.src = src;
  try {
    await img.decode();
  } catch {
    return;
  }
  if (mountedVer !== w.ver) return;
  const old = currentSrc;
  currentSrc = src;
  full.classList.remove('ready');
  full.style.backgroundImage = `url("${src}")`;
  requestAnimationFrame(() => full.classList.add('ready'));
  if (old.startsWith('blob:')) setTimeout(() => URL.revokeObjectURL(old), 1000);
  // 首帧预览已完成使命；换图时也同步更新，避免旧预览透出
  const base = await previewSrc(w);
  if (base && mountedVer === w.ver) root.style.setProperty('--wp-img', `url("${base}")`);
}
