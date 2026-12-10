// 农历：按国家标准《农历的编算和颁行》（GB/T 33661-2017）的规则，以北京时间（UTC+8）编排。
//   · 朔（新月）时刻：Meeus《天文算法》第 49 章；
//   · 太阳视黄经：截断的 VSOP87 地球黄经（Meeus 附录 III）加章动、光行差；
//   · 力学时与世界时之差 ΔT：Espenak & Meeus 的多项式。
// 与紫金山天文台发布的春节、闰月、节气日期一致；浏览器自带的 Intl 中国历在朔接近午夜时会差一天
// （例如 2027 年春节是 2 月 6 日，Intl 给出 2 月 7 日），所以这里自己算。校验见 tools/check-lunar.mjs。

// ------------------------------------------------------------------ 天文计算
const RAD = Math.PI / 180;
const sin = (d) => Math.sin(d * RAD);
const norm = (d) => ((d % 360) + 360) % 360;

/** 第 k 个新月（k=0 为 2000 年 1 月 6 日附近）的力学时儒略日 JDE。 */
function newMoonJDE(k) {
  const T = k / 1236.85;
  const T2 = T * T, T3 = T2 * T, T4 = T3 * T;
  let jde = 2451550.09766 + 29.530588861 * k + 0.00015437 * T2 - 0.00000015 * T3 + 0.00000000073 * T4;
  const E = 1 - 0.002516 * T - 0.0000074 * T2;
  const M = norm(2.5534 + 29.1053567 * k - 0.0000014 * T2 - 0.00000011 * T3);
  const Mp = norm(201.5643 + 385.81693528 * k + 0.0107582 * T2 + 0.00001238 * T3 - 0.000000058 * T4);
  const F = norm(160.7108 + 390.67050284 * k - 0.0016118 * T2 - 0.00000227 * T3 + 0.000000011 * T4);
  const Om = norm(124.7746 - 1.56375588 * k + 0.0020672 * T2 + 0.00000215 * T3);
  jde +=
    -0.4072 * sin(Mp) +
    0.17241 * E * sin(M) +
    0.01608 * sin(2 * Mp) +
    0.01039 * sin(2 * F) +
    0.00739 * E * sin(Mp - M) -
    0.00514 * E * sin(Mp + M) +
    0.00208 * E * E * sin(2 * M) -
    0.00111 * sin(Mp - 2 * F) -
    0.00057 * sin(Mp + 2 * F) +
    0.00056 * E * sin(2 * Mp + M) -
    0.00042 * sin(3 * Mp) +
    0.00042 * E * sin(M + 2 * F) +
    0.00038 * E * sin(M - 2 * F) -
    0.00024 * E * sin(2 * Mp - M) -
    0.00017 * sin(Om) -
    0.00007 * sin(Mp + 2 * M) +
    0.00004 * sin(2 * Mp - 2 * F) +
    0.00004 * sin(3 * M) +
    0.00003 * sin(Mp + M - 2 * F) +
    0.00003 * sin(2 * Mp + 2 * F) -
    0.00003 * sin(Mp + M + 2 * F) +
    0.00003 * sin(Mp - M + 2 * F) -
    0.00002 * sin(Mp - M - 2 * F) -
    0.00002 * sin(3 * Mp + M) +
    0.00002 * sin(4 * Mp);
  const A = [
    [299.77 + 0.107408 * k - 0.009173 * T2, 0.000325],
    [251.88 + 0.016321 * k, 0.000165],
    [251.83 + 26.651886 * k, 0.000164],
    [349.42 + 36.412478 * k, 0.000126],
    [84.66 + 18.206239 * k, 0.00011],
    [141.74 + 53.303771 * k, 0.000062],
    [207.14 + 2.453732 * k, 0.00006],
    [154.84 + 7.30686 * k, 0.000056],
    [34.52 + 27.261239 * k, 0.000047],
    [207.19 + 0.121824 * k, 0.000042],
    [291.34 + 1.844379 * k, 0.00004],
    [161.72 + 24.198154 * k, 0.000037],
    [239.56 + 25.513099 * k, 0.000035],
    [331.55 + 3.592518 * k, 0.000023],
  ];
  for (const [a, c] of A) jde += c * sin(a);
  return jde;
}

// VSOP87 地球日心黄经（Meeus 附录 III 的截断项），单位 1e-8 弧度：[A, B, C] → A cos(B + C τ)
const L0 = [
  [175347046, 0, 0], [3341656, 4.6692568, 6283.07585], [34894, 4.6261, 12566.1517], [3497, 2.7441, 5753.3849],
  [3418, 2.8289, 3.5231], [3136, 3.6277, 77713.7715], [2676, 4.4181, 7860.4194], [2343, 6.1352, 3930.2097],
  [1324, 0.7425, 11506.7698], [1273, 2.0371, 529.691], [1199, 1.1096, 1577.3435], [990, 5.233, 5884.927],
  [902, 2.045, 26.298], [857, 3.508, 398.149], [780, 1.179, 5223.694], [753, 2.533, 5507.553],
  [505, 4.583, 18849.228], [492, 4.205, 775.523], [357, 2.92, 0.067], [317, 5.849, 11790.629],
  [284, 1.899, 796.298], [271, 0.315, 10977.079], [243, 0.345, 5486.778], [206, 4.806, 2544.314],
  [205, 1.869, 5573.143], [202, 2.458, 6069.777], [156, 0.833, 213.299], [132, 3.411, 2942.463],
  [126, 1.083, 20.775], [115, 0.645, 0.98], [103, 0.636, 4694.003], [102, 0.976, 15720.839],
  [102, 4.267, 7.114], [99, 6.21, 2146.17], [98, 0.68, 155.42], [86, 5.98, 161000.69],
  [85, 1.3, 6275.96], [85, 3.67, 71430.7], [80, 1.81, 17260.15], [79, 3.04, 12036.46],
  [75, 1.76, 5088.63], [74, 3.5, 3154.69], [74, 4.68, 801.82], [70, 0.83, 9437.76],
  [62, 3.98, 8827.39], [61, 1.82, 7084.9], [57, 2.78, 6286.6], [56, 4.39, 14143.5],
  [56, 3.47, 6279.55], [52, 0.19, 12139.55], [52, 1.33, 1748.02], [51, 0.28, 5856.48],
  [49, 0.49, 1194.45], [41, 5.37, 8429.24], [41, 2.4, 19651.05], [39, 6.17, 10447.39],
  [37, 6.04, 10213.29], [37, 2.57, 1059.38], [36, 1.71, 2352.87], [36, 1.78, 6812.77],
  [33, 0.59, 17789.85], [30, 0.44, 83996.85], [30, 2.74, 1349.87], [25, 3.16, 4690.48],
];
const L1 = [
  [628331966747, 0, 0], [206059, 2.678235, 6283.07585], [4303, 2.6351, 12566.1517], [425, 1.59, 3.523],
  [119, 5.796, 26.298], [109, 2.966, 1577.344], [93, 2.59, 18849.23], [72, 1.14, 529.69],
  [68, 1.87, 398.15], [67, 4.41, 5507.55], [59, 2.89, 5223.69], [56, 2.17, 155.42],
  [45, 0.4, 796.3], [36, 0.47, 775.52], [29, 2.65, 7.11], [21, 5.34, 0.98],
  [19, 1.85, 5486.78], [19, 4.97, 213.3], [17, 2.99, 6275.96], [16, 0.03, 2544.31],
  [16, 1.43, 2146.17], [15, 1.21, 10977.08], [12, 2.83, 1748.02], [12, 3.26, 5088.63],
  [12, 5.27, 1194.45], [12, 2.08, 4694], [11, 0.77, 553.57], [10, 1.3, 6286.6],
  [10, 4.24, 1349.87], [9, 2.7, 242.73], [9, 5.64, 951.72], [8, 5.3, 2352.87],
  [6, 2.65, 9437.76], [6, 4.67, 4690.48],
];
const L2 = [
  [52919, 0, 0], [8720, 1.0721, 6283.0758], [309, 0.867, 12566.152], [27, 0.05, 3.52],
  [16, 5.19, 26.3], [16, 3.68, 155.42], [10, 0.76, 18849.23], [9, 2.06, 77713.77],
  [7, 0.83, 775.52], [5, 4.66, 1577.34], [4, 1.03, 7.11], [4, 3.44, 5573.14],
  [3, 5.14, 796.3], [3, 6.05, 5507.55], [3, 1.19, 242.73], [3, 6.12, 529.69],
  [3, 0.31, 398.15], [3, 2.28, 553.57], [2, 4.38, 5223.69], [2, 3.75, 0.98],
];
const L3 = [[289, 5.844, 6283.076], [35, 0, 0], [17, 5.49, 12566.15], [3, 5.2, 155.42], [1, 4.72, 3.52], [1, 5.3, 18849.23], [1, 5.97, 242.73]];
const L4 = [[114, 3.142, 0], [8, 4.13, 6283.08], [1, 3.84, 12566.15]];
const L5 = [[1, 3.14, 0]];
const R0 = [[100013989, 0, 0], [1670700, 3.0984635, 6283.07585], [13956, 3.05525, 12566.1517], [3084, 5.1985, 77713.7715], [1628, 1.1739, 5753.3849], [1576, 2.8469, 7860.4194]];
const R1 = [[103019, 1.10749, 6283.07585], [1721, 1.0644, 12566.1517]];
const series = (terms, tau) => terms.reduce((s, [a, b, c]) => s + a * Math.cos(b + c * tau), 0);

/** 太阳视黄经（度），JDE 为力学时儒略日。 */
function sunApparentLongitude(jde) {
  const tau = (jde - 2451545) / 365250;
  const T = tau * 10;
  const L = (series(L0, tau) + series(L1, tau) * tau + series(L2, tau) * tau ** 2 + series(L3, tau) * tau ** 3 + series(L4, tau) * tau ** 4 + series(L5, tau) * tau ** 5) / 1e8;
  const R = (series(R0, tau) + series(R1, tau) * tau) / 1e8;
  let sun = norm(L / RAD + 180); // 地心太阳几何黄经
  sun -= 0.09033 / 3600; // 转到 FK5
  const Om = 125.04452 - 1934.136261 * T;
  const Ls = 280.4665 + 36000.7698 * T;
  const Lm = 218.3165 + 481267.8813 * T;
  const dPsi = (-17.2 * sin(Om) - 1.32 * sin(2 * Ls) - 0.23 * sin(2 * Lm) + 0.21 * sin(2 * Om)) / 3600;
  const aberr = -20.4898 / 3600 / R;
  return norm(sun + dPsi + aberr);
}

/** 太阳视黄经到达 deg 度的时刻（JDE），从 jde0 附近开始迭代。 */
function sunLongitudeTime(deg, jde0) {
  let jde = jde0;
  for (let i = 0; i < 30; i++) {
    let d = deg - sunApparentLongitude(jde);
    d = ((d + 540) % 360) - 180; // 取最近的方向
    const step = (d / 360) * 365.2422;
    jde += step;
    if (Math.abs(step) < 1e-7) break;
  }
  return jde;
}

/** ΔT = TT − UT（秒），Espenak & Meeus 2006 多项式。 */
function deltaT(year) {
  const y = year;
  if (y >= 2005 && y < 2050) { const t = y - 2000; return 62.92 + 0.32217 * t + 0.005589 * t * t; }
  if (y >= 2050 && y < 2150) return -20 + 32 * ((y - 1820) / 100) ** 2 - 0.5628 * (2150 - y);
  if (y >= 1986 && y < 2005) { const t = y - 2000; return 63.86 + 0.3345 * t - 0.060374 * t ** 2 + 0.0017275 * t ** 3 + 0.000651814 * t ** 4 + 0.00002373599 * t ** 5; }
  if (y >= 1961 && y < 1986) { const t = y - 1975; return 45.45 + 1.067 * t - t * t / 260 - t ** 3 / 718; }
  if (y >= 1941 && y < 1961) { const t = y - 1950; return 29.07 + 0.407 * t - t * t / 233 + t ** 3 / 2547; }
  if (y >= 1920 && y < 1941) { const t = y - 1920; return 21.2 + 0.84493 * t - 0.0761 * t * t + 0.0020936 * t ** 3; }
  if (y >= 1900 && y < 1920) { const t = y - 1900; return -2.79 + 1.494119 * t - 0.0598939 * t * t + 0.0061966 * t ** 3 - 0.000197 * t ** 4; }
  const u = (y - 1820) / 100;
  return -20 + 32 * u * u;
}

// ------------------------------------------------------------------ 编排
const BJ = 8 / 24;
const yearOfJD = (jd) => 2000 + (jd - 2451545) / 365.2425;
/** 力学时 JDE 对应的北京日期（儒略日数）。 */
const bjDay = (jde) => Math.floor(jde - deltaT(yearOfJD(jde)) / 86400 + 0.5 + BJ);
/** 公历日期 → 儒略日数。 */
const dayNumber = (y, m, d) => Math.floor(Date.UTC(y, m - 1, d) / 86400000) + 2440588;

const newMoonDays = new Map();
function nmDay(k) {
  if (!newMoonDays.has(k)) newMoonDays.set(k, bjDay(newMoonJDE(k)));
  return newMoonDays.get(k);
}
/** 包含 day 这一天的朔望月序号 k（这个月的第一天是 nmDay(k)）。 */
function lunationOf(day) {
  let k = Math.floor((day - 2451550.1) / 29.530588861);
  while (nmDay(k + 1) <= day) k++;
  while (nmDay(k) > day) k--;
  return k;
}

const termDays = new Map();
/** 公历 year 年里太阳视黄经到达 deg 度（15 的倍数）那一天（北京日期的儒略日数）。 */
function solarTermDay(year, deg) {
  const key = `${year}:${deg}`;
  if (!termDays.has(key)) {
    const spring = dayNumber(year, 3, 20) - 0.5;
    const guess = spring + ((deg >= 285 ? deg - 360 : deg) / 360) * 365.2422;
    termDays.set(key, bjDay(sunLongitudeTime(deg, guess)));
  }
  return termDays.get(key);
}

const suis = new Map();
/**
 * 从公历 y 年冬至所在的月（十一月）到下一年冬至所在的月之前（一个“岁”）的各月。
 * 岁里有 13 个月时，冬至月之后第一个不含中气的月是闰月。
 * 返回 [{ start, days, month, leap, year }]，year 是该月所属的农历年（以正月初一换年）。
 */
function sui(y) {
  if (suis.has(y)) return suis.get(y);
  const k0 = lunationOf(solarTermDay(y, 270));
  const n = lunationOf(solarTermDay(y + 1, 270)) - k0;
  let leapAt = -1;
  if (n === 13) {
    // 冬至之后的 11 个中气（大寒 … 小雪）都在公历 y+1 年
    const zhongqi = [];
    for (let i = 1; i <= 11; i++) zhongqi.push(solarTermDay(y + 1, (270 + 30 * i) % 360));
    for (let i = 1; i < 13 && leapAt < 0; i++) {
      const a = nmDay(k0 + i);
      const b = nmDay(k0 + i + 1);
      if (!zhongqi.some((d) => d >= a && d < b)) leapAt = i;
    }
  }
  const months = [];
  let month = 11;
  let year = y;
  for (let i = 0; i < n; i++) {
    const leap = i === leapAt;
    if (i > 0 && !leap) month = (month % 12) + 1;
    if (month === 1 && !leap) year = y + 1;
    months.push({ start: nmDay(k0 + i), days: nmDay(k0 + i + 1) - nmDay(k0 + i), month, leap, year });
  }
  suis.set(y, months);
  return months;
}

/** 公历 y-m-d → 农历 { year, month, day, leap, days（本月天数）}。 */
export function toLunar(y, m, d) {
  const day = dayNumber(y, m, d);
  for (const s of [y, y - 1]) {
    const months = sui(s);
    if (day < months[0].start) continue;
    for (let i = months.length - 1; i >= 0; i--) {
      const mo = months[i];
      if (day >= mo.start && day < mo.start + mo.days) {
        return { year: mo.year, month: mo.month, day: day - mo.start + 1, leap: mo.leap, days: mo.days };
      }
    }
  }
  return null;
}

/** 二十四节气，下标 = 太阳视黄经 / 15°（0 = 春分）。 */
export const SOLAR_TERMS = ['春分', '清明', '谷雨', '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑', '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至', '小寒', '大寒', '立春', '雨水', '惊蛰'];

/** 公历 y-m-d（北京日期）当天交节气时返回节气名，否则返回空字符串。 */
export function solarTermOn(y, m, d) {
  const start = dayNumber(y, m, d) - 0.5 - BJ; // 北京时间当天 0 点（世界时儒略日）
  const dt = deltaT(yearOfJD(start)) / 86400;
  const a = Math.floor(sunApparentLongitude(start + dt) / 15);
  const b = Math.floor(sunApparentLongitude(start + 1 + dt) / 15);
  return a === b ? '' : SOLAR_TERMS[b % 24];
}

const LUNAR_FESTIVALS = {
  '1-1': '春节',
  '1-15': '元宵节',
  '2-2': '龙抬头',
  '5-5': '端午节',
  '7-7': '七夕',
  '7-15': '中元节',
  '8-15': '中秋节',
  '9-9': '重阳节',
  '12-8': '腊八节',
  '12-23': '小年',
};

const STEMS = '甲乙丙丁戊己庚辛壬癸';
const BRANCHES = '子丑寅卯辰巳午未申酉戌亥';
export const ZODIAC = ['鼠', '牛', '虎', '兔', '龙', '蛇', '马', '羊', '猴', '鸡', '狗', '猪'];
export const MONTH_NAMES = ['正月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '冬月', '腊月'];
const DIGITS = '一二三四五六七八九十';
export function dayName(d) {
  if (d === 10) return '初十';
  if (d === 20) return '二十';
  if (d === 30) return '三十';
  const tens = ['初', '十', '廿', '三'][Math.floor(d / 10)];
  return tens + DIGITS[(d % 10) - 1];
}

/**
 * 某个公历日期（按本地日期）的农历信息：
 * { year, month, day, leap, ganzhi（干支纪年）, zodiac（生肖序号）, monthName, dayName, festival, term }。
 */
export function lunarInfo(date = new Date()) {
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const l = toLunar(y, m, d);
  if (!l) return null;
  let festival = l.leap ? '' : LUNAR_FESTIVALS[`${l.month}-${l.day}`] || '';
  if (!festival && l.month === 12 && !l.leap && l.day === l.days) {
    // 除夕：腊月的最后一天（下个月是正月时）
    const next = new Date(y, m - 1, d + 1);
    const n = toLunar(next.getFullYear(), next.getMonth() + 1, next.getDate());
    if (n?.month === 1 && n.day === 1) festival = '除夕';
  }
  const cyc = (((l.year - 4) % 60) + 60) % 60;
  return {
    ...l,
    ganzhi: STEMS[cyc % 10] + BRANCHES[cyc % 12],
    zodiac: cyc % 12,
    monthName: (l.leap ? '闰' : '') + MONTH_NAMES[l.month - 1],
    dayName: dayName(l.day),
    festival,
    term: solarTermOn(y, m, d),
  };
}
