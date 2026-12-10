// 搜索框里的计算与货币换算。
// 计算完全在本机进行（自己写的解析器，不用 eval）。汇率来自 ExchangeRate-API 的免费接口（open.er-api.com，每天更新一次）：
// 一次下载以美元为基准的全部汇率，缓存在本机；请求里不带你输入的任何内容。
import { cache } from './store.js';
import { t, isEn } from './i18n.js';

const locale = () => (isEn() ? 'en-US' : 'zh-CN');

// ------------------------------------------------------------------ 规范化：全角数字、全角符号
const FULL_WIDTH = { '（': '(', '）': ')', '＋': '+', '－': '-', '−': '-', '–': '-', '×': '*', '✕': '*', '÷': '/', '＊': '*', '／': '/', '＾': '^', '％': '%', '，': ',', '．': '.', '＝': '=', '！': '!', '？': '?', '　': ' ' }; // i18n-ignore

export function normalize(s) {
  return String(s || '')
    .replace(/[０-９Ａ-Ｚａ-ｚ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[（）＋－−–×✕÷＊／＾％，．＝！？　]/g, (c) => FULL_WIDTH[c]) // i18n-ignore
    .replace(/\s+/g, ' ')
    .trim();
}

// ------------------------------------------------------------------ 计算
const FUNCS = {
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  abs: Math.abs,
  exp: Math.exp,
  ln: Math.log,
  log: Math.log10,
  lg: Math.log10,
  log10: Math.log10,
  log2: Math.log2,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  arcsin: Math.asin,
  arccos: Math.acos,
  arctan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
};
const CONSTS = { pi: Math.PI, π: Math.PI, e: Math.E, tau: Math.PI * 2 };

class CalcError extends Error {}

function tokenize(src) {
  const toks = [];
  const NUM = /(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d*)?(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?/y;
  const IDENT = /[a-zπ]+\d*/y;
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ') {
      i++;
      continue;
    }
    NUM.lastIndex = i;
    let m = NUM.exec(src);
    if (m) {
      toks.push({ k: 'num', v: parseFloat(m[0].replace(/,/g, '')) });
      i += m[0].length;
      continue;
    }
    IDENT.lastIndex = i;
    m = IDENT.exec(src);
    if (m) {
      toks.push({ k: 'id', v: m[0] });
      i += m[0].length;
      continue;
    }
    if (src.startsWith('**', i)) {
      toks.push({ k: 'op', v: '^' });
      i += 2;
      continue;
    }
    if ('+-*/^%()!√°'.includes(c)) {
      toks.push({ k: 'op', v: c });
      i++;
      continue;
    }
    throw new CalcError(c);
  }
  return toks;
}

function factorial(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) return NaN;
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
}

/** 递归下降：加减 < 乘除（含隐式乘法、取余、of）< 正负号 < 乘方（右结合）< 后缀（! % °）< 括号、函数、常数 */
function parse(toks) {
  let p = 0;
  let ops = 0; // 运算符或函数的个数：一个都没有就不算算式
  const isOp = (v) => toks[p]?.k === 'op' && toks[p].v === v;
  const isId = (v) => toks[p]?.k === 'id' && toks[p].v === v;
  const operand = (tk) => !!tk && (tk.k === 'num' || (tk.k === 'id' && tk.v !== 'of' && tk.v !== 'deg') || (tk.k === 'op' && (tk.v === '(' || tk.v === '√')));

  function expr() {
    let left = term();
    while (isOp('+') || isOp('-')) {
      const op = toks[p++].v;
      ops++;
      const right = term();
      // 200 + 10% = 220：加减百分数时按左边的百分比计算
      const r = right.pct ? left.v * right.v : right.v;
      left = { v: op === '+' ? left.v + r : left.v - r };
    }
    return left;
  }
  function term() {
    let left = unary();
    for (;;) {
      if (isOp('*') || isOp('/')) {
        const op = toks[p++].v;
        ops++;
        const right = unary();
        left = { v: op === '*' ? left.v * right.v : left.v / right.v };
      } else if (isOp('%') && operand(toks[p + 1])) {
        p++; // 10 % 3：取余
        ops++;
        left = { v: left.v % unary().v };
      } else if (isId('of')) {
        p++; // 15% of 80
        ops++;
        left = { v: left.v * unary().v };
      } else if (operand(toks[p]) && toks[p].k !== 'num') {
        ops++; // 隐式乘法：2π、2(3+4)、3 sqrt 2；两个数字挨着不算
        left = { v: left.v * unary().v };
      } else break;
    }
    return left;
  }
  function unary() {
    if (isOp('-')) {
      p++;
      return { v: -unary().v };
    }
    if (isOp('+')) {
      p++;
      return unary();
    }
    return power();
  }
  function power() {
    const base = postfix();
    if (isOp('^')) {
      p++;
      ops++;
      return { v: Math.pow(base.v, unary().v) };
    }
    return base;
  }
  function postfix() {
    let x = primary();
    for (;;) {
      if (isOp('!')) {
        p++;
        ops++;
        x = { v: factorial(x.v) };
      } else if (isOp('%') && !operand(toks[p + 1])) {
        p++;
        ops++;
        x = { v: x.v / 100, pct: true };
      } else if (isOp('°') || isId('deg')) {
        p++;
        ops++;
        x = { v: (x.v * Math.PI) / 180 };
      } else break;
    }
    return x;
  }
  function primary() {
    const tk = toks[p];
    if (!tk) throw new CalcError('end');
    if (tk.k === 'num') {
      p++;
      return { v: tk.v };
    }
    if (tk.k === 'op' && tk.v === '(') {
      p++;
      const x = expr();
      if (!isOp(')')) throw new CalcError(')');
      p++;
      return { v: x.v };
    }
    if (tk.k === 'op' && tk.v === '√') {
      p++;
      ops++;
      return { v: Math.sqrt(postfix().v) };
    }
    if (tk.k === 'id' && tk.v in FUNCS) {
      p++;
      ops++;
      // 参数：括号，或紧跟的一个数（sin 30°、sqrt 2）
      const arg = isOp('(') ? primary() : postfix();
      return { v: FUNCS[tk.v](arg.v) };
    }
    if (tk.k === 'id' && tk.v in CONSTS) {
      p++;
      return { v: CONSTS[tk.v] };
    }
    throw new CalcError(String(tk.v));
  }

  const out = expr();
  if (p < toks.length) throw new CalcError('trailing');
  return { value: out.v, ops };
}

/** 求值；不是合法算式时抛出 CalcError。 */
function calcValue(src) {
  const s = normalize(src)
    .toLowerCase()
    .replace(/(\d)\s*x\s*(?=[\d.(])/g, '$1*'); // 3 x 4
  return parse(tokenize(s));
}

const SUP = { '-': '⁻', 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹' };

/** 显示用：千分位，最多 12 位有效数字；很大或很小的数用科学计数法。 */
export function displayNumber(x) {
  const ax = Math.abs(x);
  if (ax >= 1e15 || (ax !== 0 && ax < 1e-6)) {
    const [m, e] = x.toExponential(9).split('e');
    return `${String(Number(m))} × 10${String(Number(e)).replace(/[-\d]/g, (c) => SUP[c])}`;
  }
  return new Intl.NumberFormat(locale(), { maximumSignificantDigits: 12 }).format(x);
}

/** 复制用：不带千分位。 */
export function plainNumber(x) {
  const ax = Math.abs(x);
  if (ax >= 1e21 || (ax !== 0 && ax < 1e-6)) return x.toExponential(9).replace(/\.?0+e/, 'e');
  return String(Number(x.toPrecision(12)));
}

/**
 * 输入是算式时返回 { value, display, plain, expr }，否则返回 null。
 * 一个数、日期、电话号码这样的输入不算算式。
 */
export function evaluate(input) {
  const s = normalize(input).replace(/\s*=\s*\??$/, ''); // “2+3=”“2+3=?”
  if (!s || s.length > 200) return null;
  if (/^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}$/.test(s) || /^\d+(?:-\d+){2,}$/.test(s)) return null;
  try {
    const { value, ops } = calcValue(s);
    if (!ops || !Number.isFinite(value)) return null;
    return { value, display: displayNumber(value), plain: plainNumber(value), expr: s.replace(/\*/g, '×').replace(/\//g, '÷') };
  } catch {
    return null;
  }
}

// ------------------------------------------------------------------ 货币
// 汇率接口支持的货币代码
const CODES = new Set(
  'AED AFN ALL AMD ANG AOA ARS AUD AWG AZN BAM BBD BDT BGN BHD BIF BMD BND BOB BRL BSD BTN BWP BYN BZD CAD CDF CHF CLF CLP CNH CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP ERN ETB EUR FJD FKP FOK GBP GEL GGP GHS GIP GMD GNF GTQ GYD HKD HNL HRK HTG HUF IDR ILS IMP INR IQD IRR ISK JEP JMD JOD JPY KES KGS KHR KID KMF KRW KWD KYD KZT LAK LBP LKR LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD SCR SDG SEK SGD SHP SLE SLL SOS SRD SSP STN SYP SZL THB TJS TMT TND TOP TRY TTD TVD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XDR XOF XPF YER ZAR ZMW ZWG ZWL'.split(' '),
);
// 常用货币的小写代码也认（100 usd）；其余代码要大写，免得把 all、top、cup、try 这样的英文单词当成货币
const COMMON = new Set('usd eur cny rmb jpy gbp hkd twd mop krw aud cad sgd chf nzd inr rub thb myr idr vnd sek nok dkk pln czk huf brl mxn zar aed sar ils egp ngn pkr bdt lkr uah kzt clp cop ars pen'.split(' '));

// 货币的中英文名称与符号（按长度从长到短匹配，“日元”优先于“元”）
const NAMES = {
  美元: 'USD', 美金: 'USD', 美刀: 'USD', 刀: 'USD', 人民币: 'CNY', 元: 'CNY', 块钱: 'CNY', 块: 'CNY', // i18n-ignore
  欧元: 'EUR', 日元: 'JPY', 日币: 'JPY', 円: 'JPY', 英镑: 'GBP', 港币: 'HKD', 港元: 'HKD', 港纸: 'HKD', // i18n-ignore
  新台币: 'TWD', 台币: 'TWD', 澳门元: 'MOP', 澳门币: 'MOP', 澳元: 'AUD', 澳币: 'AUD', 韩元: 'KRW', 韩币: 'KRW', // i18n-ignore
  加元: 'CAD', 加币: 'CAD', 新加坡元: 'SGD', 新加坡币: 'SGD', 新币: 'SGD', 瑞士法郎: 'CHF', 瑞郎: 'CHF', 新西兰元: 'NZD', 纽币: 'NZD', // i18n-ignore
  卢布: 'RUB', 俄罗斯卢布: 'RUB', 印度卢比: 'INR', 卢比: 'INR', 泰铢: 'THB', 越南盾: 'VND', 林吉特: 'MYR', 马币: 'MYR', // i18n-ignore
  印尼盾: 'IDR', 菲律宾比索: 'PHP', 墨西哥比索: 'MXN', 巴西雷亚尔: 'BRL', 南非兰特: 'ZAR', 兰特: 'ZAR', 土耳其里拉: 'TRY', 里拉: 'TRY', // i18n-ignore
  瑞典克朗: 'SEK', 挪威克朗: 'NOK', 丹麦克朗: 'DKK', 兹罗提: 'PLN', 迪拉姆: 'AED', 沙特里亚尔: 'SAR', 谢克尔: 'ILS', 埃及镑: 'EGP', // i18n-ignore
  阿根廷比索: 'ARS', 智利比索: 'CLP', 坚戈: 'KZT', 格里夫纳: 'UAH', 巴基斯坦卢比: 'PKR', 塔卡: 'BDT', 图格里克: 'MNT', // i18n-ignore
  'us dollar': 'USD', 'us dollars': 'USD', dollar: 'USD', dollars: 'USD', buck: 'USD', bucks: 'USD',
  euro: 'EUR', euros: 'EUR', yen: 'JPY', yuan: 'CNY', renminbi: 'CNY', pound: 'GBP', pounds: 'GBP', quid: 'GBP', sterling: 'GBP',
  won: 'KRW', rupee: 'INR', rupees: 'INR', ruble: 'RUB', rubles: 'RUB', rouble: 'RUB', roubles: 'RUB', baht: 'THB',
  'swiss franc': 'CHF', 'swiss francs': 'CHF', 'hong kong dollar': 'HKD', 'hong kong dollars': 'HKD', 'taiwan dollar': 'TWD', 'taiwan dollars': 'TWD',
  'canadian dollar': 'CAD', 'canadian dollars': 'CAD', 'australian dollar': 'AUD', 'australian dollars': 'AUD',
  'singapore dollar': 'SGD', 'singapore dollars': 'SGD', 'new zealand dollar': 'NZD', 'new zealand dollars': 'NZD',
  lira: 'TRY', rand: 'ZAR', dong: 'VND', ringgit: 'MYR', rupiah: 'IDR', dirham: 'AED', dirhams: 'AED', riyal: 'SAR', shekel: 'ILS', shekels: 'ILS',
  'us$': 'USD', $: 'USD', '€': 'EUR', '£': 'GBP', '₩': 'KRW', '₹': 'INR', '₽': 'RUB', '฿': 'THB', '₫': 'VND', '₺': 'TRY', '₪': 'ILS',
  'hk$': 'HKD', 'nt$': 'TWD', 'a$': 'AUD', 'au$': 'AUD', 'c$': 'CAD', 'ca$': 'CAD', 's$': 'SGD', 'r$': 'BRL', 'mop$': 'MOP', 'cn¥': 'CNY',
};
// ¥ 在中文界面里多指人民币，英文界面里多指日元
const yenSign = () => (isEn() ? 'JPY' : 'CNY');

const ALIASES = (() => {
  const list = Object.entries(NAMES).map(([name, code]) => ({ name, code }));
  list.push({ name: '¥', code: null }, { name: '￥', code: null }); // i18n-ignore
  for (const code of CODES) list.push({ name: code.toLowerCase(), code, upper: !COMMON.has(code.toLowerCase()) });
  list.push({ name: 'rmb', code: 'CNY' });
  return list.sort((a, b) => b.name.length - a.name.length);
})();

const latin = (c) => !!c && /[a-z]/i.test(c);

// 金额后面的倍数：1.5万、3k、2 million
const MULTIPLIERS = [
  ['千万', 1e7], ['百万', 1e6], ['亿', 1e8], ['万', 1e4], ['千', 1e3], // i18n-ignore
  ['billion', 1e9], ['million', 1e6], ['bn', 1e9], ['mn', 1e6], ['k', 1e3], ['w', 1e4], ['m', 1e6], ['b', 1e9],
];

/** 金额：可以是算式（100*3），可以带倍数；空字符串返回 null，不合法返回 undefined。 */
function parseAmount(str) {
  let s = str.trim();
  if (!s) return null;
  let factor = 1;
  const low = s.toLowerCase();
  for (const [suffix, f] of MULTIPLIERS) {
    if (low.endsWith(suffix) && /[\d.)\s]$/.test(s.slice(0, -suffix.length))) {
      s = s.slice(0, -suffix.length);
      factor = f;
      break;
    }
  }
  try {
    const v = calcValue(s).value * factor;
    return Number.isFinite(v) && v >= 0 ? v : undefined;
  } catch {
    return undefined;
  }
}

/** “金额 + 货币”或“货币 + 金额”，也可以只有货币。返回 { amount, code } 或 null。 */
function amountAndCurrency(orig) {
  const s = orig.trim();
  const low = s.toLowerCase();
  for (const a of ALIASES) {
    const n = a.name.length;
    const code = a.code || yenSign();
    if (low.endsWith(a.name) && !(latin(a.name[0]) && latin(low[low.length - n - 1]))) {
      if (a.upper && s.slice(-n) !== s.slice(-n).toUpperCase()) continue;
      const amount = parseAmount(s.slice(0, -n));
      if (amount !== undefined) return { amount, code };
    }
    if (low.startsWith(a.name) && !(latin(a.name[n - 1]) && latin(low[n]))) {
      if (a.upper && s.slice(0, n) !== s.slice(0, n).toUpperCase()) continue;
      const amount = parseAmount(s.slice(n));
      if (amount !== undefined) return { amount, code };
    }
  }
  return null;
}

/** 只是一个货币名称（换算的目标）。 */
function currencyOnly(orig) {
  const r = amountAndCurrency(orig);
  return r && r.amount === null ? r.code : null;
}

// 繁体写法（萬、日圓、港幣、兌換、匯率……）先换成简体再识别
const TRAD = '萬万億亿幣币圓元換换兌兑轉转於于匯汇塊块錢钱對对臺台門门韓韩紐纽盧卢銖铢馬马鎊镑歐欧羅罗蘭兰麥麦爾尔亞亚謝谢納纳圖图茲兹堅坚賓宾'; // i18n-ignore
const TRAD_MAP = new Map(Array.from({ length: TRAD.length / 2 }, (_, i) => [TRAD[i * 2], TRAD[i * 2 + 1]]));
const simplify = (s) => s.replace(/[^\x00-\x7f]/g, (c) => TRAD_MAP.get(c) || c);

const CONNECT = /^(.+?)\s*(?:\s(?:to|in|into)\s|=|->|→|兑换成|兑换|兑|换成|换算成|换算|换|转换成|转换|转成|等于多少|等于|是多少|合多少|折合|多少|对)\s*(.+?)$/i; // i18n-ignore
const RATE_WORDS = /\s*(?:汇率|的汇率|exchange rates?|rates?)$/i; // i18n-ignore
const TAIL_WORDS = /\s*(?:\?|是多少|多少钱|多少|呢|钱)+$/; // i18n-ignore

/** 自动：浏览器语言所在地区的货币（zh-CN → 人民币，en-GB → 英镑……），找不到时中文用人民币、其他用美元。 */
const REGION_CURRENCY = {
  US: 'USD', GB: 'GBP', JP: 'JPY', CN: 'CNY', TW: 'TWD', HK: 'HKD', MO: 'MOP', KR: 'KRW', SG: 'SGD', AU: 'AUD', CA: 'CAD', NZ: 'NZD',
  IN: 'INR', RU: 'RUB', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', TR: 'TRY', BR: 'BRL', MX: 'MXN',
  AR: 'ARS', CL: 'CLP', CO: 'COP', ZA: 'ZAR', IL: 'ILS', AE: 'AED', SA: 'SAR', TH: 'THB', VN: 'VND', MY: 'MYR', ID: 'IDR', PH: 'PHP',
  PK: 'PKR', BD: 'BDT', EG: 'EGP', NG: 'NGN', UA: 'UAH', KZ: 'KZT',
};
const EURO = new Set('AT BE CY DE EE ES FI FR GR HR IE IT LT LU LV MT NL PT SI SK'.split(' '));
export function autoCurrency() {
  let region = '';
  try {
    region = new Intl.Locale(navigator.language || 'en-US').maximize().region || '';
  } catch {}
  if (EURO.has(region)) return 'EUR';
  return REGION_CURRENCY[region] || (/^zh/i.test(navigator.language || '') ? 'CNY' : 'USD');
}

export const TARGET_CURRENCIES = ['CNY', 'USD', 'EUR', 'JPY', 'GBP', 'HKD', 'TWD', 'MOP', 'KRW', 'SGD', 'AUD', 'CAD', 'NZD', 'CHF', 'INR', 'RUB', 'THB', 'MYR', 'IDR', 'VND', 'PHP', 'AED', 'SAR', 'TRY', 'BRL', 'MXN', 'ZAR', 'SEK', 'NOK', 'DKK', 'PLN'];

function defaultTarget(from, pref) {
  const first = pref && pref !== 'auto' ? pref : autoCurrency();
  return [first, 'USD', 'EUR', 'CNY'].find((c) => c !== from);
}

/**
 * 识别换算请求：“100 usd”“100美元换人民币”“€50 in jpy”“usd/cny”“美元汇率”。
 * 返回 { amount, from, to, key } 或 null。
 */
export function parseCurrency(input, { target = 'auto' } = {}) {
  let s = simplify(normalize(input)).replace(TAIL_WORDS, '');
  if (!s || s.length > 60) return null;
  const done = (amount, from, to) => (from && to && from !== to ? { amount, from, to, key: `${amount}|${from}|${to}` } : null);

  const pair = /^([a-z]{3})\s*\/\s*([a-z]{3})$/i.exec(s); // USD/CNY
  if (pair) {
    const [from, to] = [pair[1].toUpperCase(), pair[2].toUpperCase()];
    return CODES.has(from) && CODES.has(to) ? done(1, from, to) : null;
  }
  const rateQuery = RATE_WORDS.test(s);
  if (rateQuery) s = s.replace(RATE_WORDS, '');

  const m = CONNECT.exec(s);
  if (m) {
    const left = amountAndCurrency(m[1]);
    const to = currencyOnly(m[2].replace(/\?/g, '').replace(TAIL_WORDS, '').trim());
    if (left && to) return done(left.amount ?? 1, left.code, to);
  }
  const one = amountAndCurrency(s);
  if (!one) return null;
  // 只有货币名称（“美元”）不换算；“美元汇率”“100 美元”才换算
  if (one.amount === null && !rateQuery) return null;
  return done(one.amount ?? 1, one.code, defaultTarget(one.code, target));
}

// ------------------------------------------------------------------ 汇率
const FX_URL = 'https://open.er-api.com/v6/latest/USD';
let fxMem = null;
let fxLoading = null;
let fxFailAt = 0;

/** 内存里已有的、未过期的汇率（没有就返回 null，不发请求）。 */
export function ratesNow() {
  return fxMem && Date.now() < fxMem.next ? fxMem : null;
}

/** 以美元为基准的汇率：先用本机缓存，过了接口给出的下次更新时间（最长 24 小时）才重新下载。 */
export async function getRates() {
  if (ratesNow()) return fxMem;
  if (!fxMem) {
    const saved = await cache.get('fx').catch(() => null);
    if (saved?.rates) fxMem = saved;
    if (ratesNow()) return fxMem;
  }
  if (Date.now() - fxFailAt < 60_000) {
    if (fxMem) return { ...fxMem, stale: true };
    throw new Error('fx unavailable');
  }
  fxLoading ??= (async () => {
    try {
      const r = await fetch(FX_URL, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(8000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = await r.json();
      if (d.result !== 'success' || !d.rates?.USD) throw new Error('bad response');
      const now = Date.now();
      const next = Math.min(Math.max(Number(d.time_next_update_unix) * 1000 || 0, now + 3600e3), now + 24 * 3600e3);
      fxMem = { rates: d.rates, updated: Number(d.time_last_update_unix) * 1000 || now, next, at: now };
      cache.set('fx', fxMem).catch(() => {});
      return fxMem;
    } catch (err) {
      fxFailAt = Date.now();
      if (fxMem) return { ...fxMem, stale: true };
      throw err;
    } finally {
      fxLoading = null;
    }
  })();
  return fxLoading;
}

export function currencyName(code) {
  try {
    return new Intl.DisplayNames([locale()], { type: 'currency' }).of(code) || code;
  } catch {
    return code;
  }
}

function money(x) {
  const opts = Math.abs(x) >= 1 || x === 0 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 4 };
  return new Intl.NumberFormat(locale(), opts).format(x);
}
const moneyPlain = (x) => (Math.abs(x) >= 1 || x === 0 ? String(Math.round(x * 100) / 100) : String(Number(x.toPrecision(4))));

/** 换算结果：{ title, sub, plain, value, rate, stale } */
export function convert(req, fx) {
  const rf = fx?.rates?.[req.from];
  const rt = fx?.rates?.[req.to];
  if (!rf || !rt) return null;
  const rate = rt / rf;
  const value = req.amount * rate;
  const label = (code) => (isEn() ? code : currencyName(code));
  const rateText = `1 ${label(req.from)} = ${new Intl.NumberFormat(locale(), { maximumSignificantDigits: 6 }).format(rate)} ${label(req.to)}`;
  const date = new Intl.DateTimeFormat(locale(), { month: 'short', day: 'numeric' }).format(new Date(fx.updated));
  const source = t('汇率更新于 {date} · ExchangeRate-API', { date });
  // 问汇率（“美元汇率”“usd/cny”）时标题就是汇率，多保留几位
  const isRate = req.amount === 1;
  return {
    ...req,
    value,
    rate,
    stale: !!fx.stale,
    title: isRate ? rateText : `${money(req.amount)} ${label(req.from)} = ${money(value)} ${label(req.to)}`,
    sub: isRate ? source : `${rateText} · ${source}`,
    plain: isRate ? String(Number(rate.toPrecision(6))) : moneyPlain(value),
  };
}
