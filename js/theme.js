// Material 3 配色：由一个种子色生成整套色调盘与配色角色。
// 以 CIELAB 的 L* 作为“色调 (Tone)”，与 M3 的 HCT 色调定义一致；色相/彩度取 LCh(ab)，超出 sRGB 时逐步降低彩度。

const D65 = [0.95047, 1, 1.08883];
const EPS = 216 / 24389;
const KAPPA = 24389 / 27;
const clamp01 = (v) => Math.min(1, Math.max(0, v));
const toLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const fromLin = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const f = (t) => (t > EPS ? Math.cbrt(t) : (KAPPA * t + 16) / 116);
const fInv = (t) => (t ** 3 > EPS ? t ** 3 : (116 * t - 16) / KAPPA);

function hexToRgb(hex) {
  let h = String(hex).replace('#', '').trim();
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  const n = parseInt(h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
}

function rgbToHex(rgb) {
  return '#' + rgb.map((v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0')).join('');
}

function linToXyz([r, g, b]) {
  return [
    0.4124564 * r + 0.3575761 * g + 0.1804375 * b,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    0.0193339 * r + 0.119192 * g + 0.9503041 * b,
  ];
}

function xyzToLin([x, y, z]) {
  return [
    3.2404542 * x - 1.5371385 * y - 0.4985314 * z,
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
    0.0556434 * x - 0.2040259 * y + 1.0572252 * z,
  ];
}

export function hexToLch(hex) {
  const [x, y, z] = linToXyz(hexToRgb(hex).map(toLin));
  const fx = f(x / D65[0]);
  const fy = f(y / D65[1]);
  const fz = f(z / D65[2]);
  const a = 500 * (fx - fy);
  const b = 200 * (fy - fz);
  return [116 * fy - 16, Math.hypot(a, b), ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360];
}

/** 0–255 的 sRGB → [L*, C, h]，用于分析壁纸像素。 */
export function rgbToLch(r, g, b) {
  const [x, y, z] = linToXyz([toLin(r / 255), toLin(g / 255), toLin(b / 255)]);
  const fx = f(x / D65[0]);
  const fy = f(y / D65[1]);
  const fz = f(z / D65[2]);
  const a = 500 * (fx - fy);
  const bb = 200 * (fy - fz);
  return [116 * fy - 16, Math.hypot(a, bb), ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360];
}

/** 相对亮度 Y（0–1）→ L*（0–100） */
export const yToLstar = (y) => 116 * f(y) - 16;
export const srgbToLinear = (c) => toLin(c);

function lchToLin(L, C, H) {
  const hr = (H * Math.PI) / 180;
  const fy = (L + 16) / 116;
  const fx = fy + (C * Math.cos(hr)) / 500;
  const fz = fy - (C * Math.sin(hr)) / 200;
  const y = L > KAPPA * EPS ? fy ** 3 : L / KAPPA;
  return xyzToLin([fInv(fx) * D65[0], y * D65[1], fInv(fz) * D65[2]]);
}

const inGamut = (rgb) => rgb.every((v) => v >= -1e-5 && v <= 1 + 1e-5);

/** 指定色相、目标彩度与色调，返回 sRGB 内最接近的颜色。 */
export function tone(hue, chroma, t) {
  if (t <= 0) return '#000000';
  if (t >= 100) return '#ffffff';
  let best = lchToLin(t, 0, hue);
  const full = lchToLin(t, chroma, hue);
  if (inGamut(full)) {
    best = full;
  } else {
    let lo = 0;
    let hi = chroma;
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2;
      const rgb = lchToLin(t, mid, hue);
      if (inGamut(rgb)) {
        lo = mid;
        best = rgb;
      } else {
        hi = mid;
      }
    }
  }
  return rgbToHex(best.map((v) => fromLin(clamp01(v))));
}

// 角色 → [色调盘, 浅色色调, 深色色调]
const ROLES = {
  primary: ['p', 40, 80],
  'on-primary': ['p', 100, 20],
  'primary-container': ['p', 90, 30],
  'on-primary-container': ['p', 10, 90],
  secondary: ['s', 40, 80],
  'on-secondary': ['s', 100, 20],
  'secondary-container': ['s', 90, 30],
  'on-secondary-container': ['s', 10, 90],
  tertiary: ['t', 40, 80],
  'on-tertiary': ['t', 100, 20],
  'tertiary-container': ['t', 90, 30],
  'on-tertiary-container': ['t', 10, 90],
  error: ['e', 40, 80],
  'on-error': ['e', 100, 20],
  'error-container': ['e', 90, 30],
  'on-error-container': ['e', 10, 90],
  surface: ['n', 98, 6],
  'surface-dim': ['n', 87, 6],
  'surface-bright': ['n', 98, 24],
  'surface-container-lowest': ['n', 100, 4],
  'surface-container-low': ['n', 96, 10],
  'surface-container': ['n', 94, 12],
  'surface-container-high': ['n', 92, 17],
  'surface-container-highest': ['n', 90, 22],
  'on-surface': ['n', 10, 90],
  'surface-variant': ['nv', 90, 30],
  'on-surface-variant': ['nv', 30, 80],
  outline: ['nv', 50, 60],
  'outline-variant': ['nv', 80, 30],
  'inverse-surface': ['n', 20, 90],
  'inverse-on-surface': ['n', 95, 20],
  'inverse-primary': ['p', 80, 40],
  scrim: ['n', 0, 0],
  shadow: ['n', 0, 0],
};

// 单色方案：主色取近黑 / 近白，更克制
const MONO_OVERRIDES = {
  primary: ['n', 10, 90],
  'on-primary': ['n', 100, 10],
  'primary-container': ['n', 88, 28],
  'on-primary-container': ['n', 10, 92],
  'inverse-primary': ['n', 90, 20],
};

const ERROR_HUE = hexToLch('#B3261E')[2];

export function buildScheme(seed) {
  const mono = seed === 'mono';
  const [, c0, h] = hexToLch(mono ? '#808080' : seed);
  const pal = {
    p: [h, mono ? 0 : Math.min(Math.max(c0, 36), 52)],
    s: [h, mono ? 0 : 16],
    t: [(h + 60) % 360, mono ? 0 : 26],
    n: [h, mono ? 0 : 4],
    nv: [h, mono ? 0 : 8],
    e: [ERROR_HUE, 62],
  };
  const roles = mono ? { ...ROLES, ...MONO_OVERRIDES } : ROLES;
  const light = {};
  const dark = {};
  for (const [name, [p, lt, dt]] of Object.entries(roles)) {
    const [hue, chroma] = pal[p];
    light[`--md-sys-color-${name}`] = tone(hue, chroma, lt);
    dark[`--md-sys-color-${name}`] = tone(hue, chroma, dt);
  }
  return { light, dark };
}

export const SEED_PRESETS = [
  { id: '#5b7db1', name: '雾蓝' },
  { id: '#3f8f7a', name: '松绿' },
  { id: '#7c66b0', name: '藤紫' },
  { id: '#b5655b', name: '陶土' },
  { id: '#a68a3c', name: '麦黄' },
  { id: '#e53935', name: '朱红' },
  { id: 'mono', name: '单色' },
];

const darkQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: dark)') : null;

export function isDark(mode) {
  return mode === 'dark' || (mode === 'system' && !!darkQuery?.matches);
}

let currentScheme = null;
let currentKey = '';

/** 把配色写到 :root，并缓存到 localStorage，供下次打开时 boot.js 在首帧前应用。 */
export function applyTheme({ themeMode, seedColor }) {
  const key = seedColor;
  if (key !== currentKey) {
    currentScheme = buildScheme(seedColor);
    currentKey = key;
  }
  const dark = isDark(themeMode);
  const vars = dark ? currentScheme.dark : currentScheme.light;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
  root.dataset.theme = dark ? 'dark' : 'light';
  root.style.colorScheme = dark ? 'dark' : 'light';
  try {
    localStorage.setItem(
      'ext:boot',
      JSON.stringify({ mode: themeMode, light: currentScheme.light, dark: currentScheme.dark }),
    );
  } catch {
    /* 存储不可用时忽略 */
  }
}

export function watchSystemTheme(getSettings) {
  darkQuery?.addEventListener('change', () => {
    const s = getSettings();
    if (s.themeMode === 'system') applyTheme(s);
  });
}
