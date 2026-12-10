// 天气：Open-Meteo（免费、无需注册）或和风天气（需要自己的 API Host 与 API KEY）。
// 两个来源的数据都整理成同一种结构，界面只认这一种：
// { provider, source, at, place, now{…}, today{max,min,sunrise,sunset}, hourly[{t,temp,icon,text,pop,isDay}], daily[{t,max,min,icon,text,pop}] }
import { cache, getSecret } from './store.js';
import { t, lang, isEn, uiError } from './i18n.js';

/** 和风天气接口与城市搜索的语言参数 */
const apiLang = () => (isEn() ? 'en' : 'zh');

export const PROVIDERS = [
  ['open-meteo', 'Open-Meteo'],
  ['qweather', '和风天气'],
];
const SOURCE = Object.fromEntries(PROVIDERS);

// ------------------------------------------------------------------ 天气现象
const WMO = {
  0: ['晴', 'sun'],
  1: ['晴间多云', 'partly'],
  2: ['多云', 'partly'],
  3: ['阴', 'cloud'],
  45: ['雾', 'fog'],
  48: ['雾凇', 'fog'],
  51: ['小毛毛雨', 'drizzle'],
  53: ['毛毛雨', 'drizzle'],
  55: ['大毛毛雨', 'drizzle'],
  56: ['冻毛毛雨', 'sleet'],
  57: ['冻毛毛雨', 'sleet'],
  61: ['小雨', 'rain'],
  63: ['中雨', 'rain'],
  65: ['大雨', 'rain'],
  66: ['冻雨', 'sleet'],
  67: ['冻雨', 'sleet'],
  71: ['小雪', 'snow'],
  73: ['中雪', 'snow'],
  75: ['大雪', 'snow'],
  77: ['米雪', 'snow'],
  80: ['阵雨', 'rain'],
  81: ['阵雨', 'rain'],
  82: ['强阵雨', 'rain'],
  85: ['阵雪', 'snow'],
  86: ['强阵雪', 'snow'],
  95: ['雷阵雨', 'storm'],
  96: ['雷阵雨伴冰雹', 'storm'],
  99: ['强雷暴伴冰雹', 'storm'],
};

const night = (icon, isDay) => {
  if (isDay !== false) return icon;
  if (icon === 'sun') return 'moon';
  if (icon === 'partly') return 'partlyNight';
  return icon;
};

function fromWmo(code, isDay) {
  const [text, icon] = WMO[code] || ['未知', 'cloud'];
  return { text: t(text), icon: night(icon, isDay) };
}

/** 和风天气的天气代码 → 图标（150–153 等夜间代码同样处理）。 */
function qwIcon(code, isDay) {
  const c = Number(code);
  let icon = 'cloud';
  if (c === 100 || c === 900) icon = 'sun';
  else if (c === 150) icon = 'moon';
  else if (c >= 101 && c <= 103) icon = 'partly';
  else if (c >= 151 && c <= 153) icon = 'partlyNight';
  else if (c === 104) icon = 'cloud';
  else if (c >= 302 && c <= 304) icon = 'storm';
  else if (c === 309 || c === 305) icon = 'drizzle';
  else if (c === 313) icon = 'sleet';
  else if (c >= 300 && c < 400) icon = 'rain';
  else if ((c >= 404 && c <= 406) || c === 456) icon = 'sleet';
  else if (c >= 400 && c < 500) icon = 'snow';
  else if ((c >= 502 && c <= 508) || (c >= 511 && c <= 513)) icon = 'haze';
  else if (c >= 500 && c < 600) icon = 'fog';
  return night(icon, isDay);
}

/** 兼容旧接口：起始页日期旁的小天气、设置预览。 */
export function describeWeather(w) {
  return { text: w?.now?.text || t('未知'), icon: w?.now?.icon || 'cloud' };
}

export const formatTemp = (v) => (v == null || Number.isNaN(v) ? '--' : `${Math.round(v)}°`);

const DIRS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
export const windDirText = (deg) =>
  deg == null || Number.isNaN(deg) ? '' : t('{dir}风', { dir: t(DIRS[Math.round(((deg % 360) + 360) % 360 / 45) % 8]) });

const BEAUFORT = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
export const beaufort = (kmh) => (kmh == null ? null : BEAUFORT.findIndex((v) => kmh < v) === -1 ? 12 : BEAUFORT.findIndex((v) => kmh < v));

const num = (x) => {
  if (x == null || x === '') return null;
  const v = typeof x === 'object' ? x.value : x;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const pct = (x) => {
  const n = num(x);
  if (n == null) return null;
  return n <= 1 ? Math.round(n * 100) : Math.round(n);
};
const toF = (c) => (c == null ? null : (c * 9) / 5 + 32);

// ------------------------------------------------------------------ Open-Meteo
async function fetchOpenMeteo({ lat, lon }, unit) {
  const u = new URL('https://api.open-meteo.com/v1/forecast');
  u.search = new URLSearchParams({
    latitude: Number(lat).toFixed(3),
    longitude: Number(lon).toFixed(3),
    current:
      'temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation,uv_index',
    hourly: 'temperature_2m,weather_code,precipitation_probability,is_day',
    daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset',
    timezone: 'auto',
    forecast_days: '7',
    forecast_hours: '25',
    timeformat: 'unixtime',
    wind_speed_unit: 'kmh',
    temperature_unit: unit === 'f' ? 'fahrenheit' : 'celsius',
  }).toString();
  const r = await fetch(u, { credentials: 'omit', signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`Open-Meteo ${r.status}`);
  const j = await r.json();
  const c = j.current || {};
  const isDay = c.is_day == null ? true : !!c.is_day;
  const h = j.hourly || {};
  const d = j.daily || {};
  const hourly = (h.time || []).map((sec, i) => {
    const day = h.is_day?.[i] == null ? true : !!h.is_day[i];
    return { t: sec * 1000, temp: h.temperature_2m?.[i], pop: h.precipitation_probability?.[i] ?? null, isDay: day, ...fromWmo(h.weather_code?.[i], day) };
  });
  const daily = (d.time || []).map((sec, i) => ({
    t: sec * 1000,
    max: d.temperature_2m_max?.[i],
    min: d.temperature_2m_min?.[i],
    pop: d.precipitation_probability_max?.[i] ?? null,
    ...fromWmo(d.weather_code?.[i], true),
  }));
  return {
    provider: 'open-meteo',
    now: {
      temp: c.temperature_2m,
      feels: c.apparent_temperature,
      isDay,
      humidity: c.relative_humidity_2m ?? null,
      windDeg: c.wind_direction_10m ?? null,
      windKmh: c.wind_speed_10m ?? null,
      windScale: beaufort(c.wind_speed_10m),
      precip: c.precipitation ?? null,
      uv: c.uv_index ?? null,
      pop: hourly[0]?.pop ?? null,
      ...fromWmo(c.weather_code, isDay),
    },
    today: {
      max: daily[0]?.max,
      min: daily[0]?.min,
      sunrise: d.sunrise?.[0] ? d.sunrise[0] * 1000 : null,
      sunset: d.sunset?.[0] ? d.sunset[0] * 1000 : null,
    },
    hourly,
    daily,
  };
}

// ------------------------------------------------------------------ 和风天气
const QW_ERRORS = {
  'invalid-host': 'API Host 不正确',
  unauthorized: 'API KEY 无效或未授权',
  'no-credit': '账户余额不足',
  overdue: '账户已欠费',
  'security-restriction': '请求被 KEY 的安全限制拦截',
  'account-suspension': '账户已被暂停',
  deprecated: '接口已停用',
  forbidden: '没有访问权限',
  'too-many-requests': '请求过于频繁，请稍后再试',
  'over-monthly-limit': '本月请求次数已用完',
  'no-such-location': '找不到这个位置',
  'data-not-available': '这个位置暂时没有数据',
  'invalid-parameters': '请求参数不正确',
  'missing-parameters': '缺少请求参数',
};
const QW_V7_CODES = { 204: '这个位置暂时没有数据', 400: '请求参数不正确', 401: 'API KEY 无效或未授权', 402: '本月请求次数已用完或余额不足', 403: '没有访问权限', 404: '找不到数据', 429: '请求过于频繁，请稍后再试' };

/** 天气接口的错误；message 是给用户看的（已翻译）。 */
export class WeatherError extends Error {
  constructor(message, { status = 0, retry = false } = {}) {
    super(t(message));
    this.status = status;
    this.retry = retry;
    this.ui = true;
  }
}

/** 规范化用户填写的 API Host：去掉协议与路径，只留主机名。 */
export function cleanHost(host) {
  const h = String(host || '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/[/?#].*$/, '')
    .toLowerCase();
  return /^[a-z0-9.-]+\.[a-z]{2,}(:\d+)?$/.test(h) ? h : '';
}

async function qwGet(url, key, signal) {
  let r;
  try {
    r = await fetch(url, { headers: { 'X-QW-Api-Key': key }, credentials: 'omit', signal });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new WeatherError('无法连接和风天气，请检查 API Host', { retry: true });
  }
  let j = null;
  try {
    j = await r.json();
  } catch {
    /* 非 JSON */
  }
  if (!r.ok) {
    const type = String(j?.error?.type || '').split('#').pop();
    const msg = QW_ERRORS[type] || (r.status === 401 ? QW_ERRORS.unauthorized : r.status === 429 ? QW_ERRORS['too-many-requests'] : t('和风天气返回错误 {code}', { code: r.status }));
    throw new WeatherError(msg, { status: r.status });
  }
  if (j?.code && j.code !== '200') {
    throw new WeatherError(QW_V7_CODES[j.code] || t('和风天气返回错误 {code}', { code: j.code }), { status: Number(j.code) || 0 });
  }
  if (!j) throw new WeatherError('和风天气返回了无法识别的数据');
  return j;
}

/** 根据当天日出日落判断白天黑夜；没有数据时按 6–18 点。 */
function dayFn(daily) {
  return (ms) => {
    const day = daily.find((d) => d.sunrise && d.sunset && ms >= d.t && ms < d.t + 864e5);
    if (day) return ms >= day.sunrise && ms < day.sunset;
    const h = new Date(ms).getHours();
    return h >= 6 && h < 18;
  };
}

async function fetchQWeatherV1(base, lat, lon, key, signal) {
  const ll = `${Number(lat).toFixed(2)}/${Number(lon).toFixed(2)}`;
  const [cur, hr, dy] = await Promise.all([
    qwGet(`${base}/weather/v1/current/${ll}?lang=${apiLang()}`, key, signal),
    qwGet(`${base}/weather/v1/hourly/${ll}?hours=24&lang=${apiLang()}`, key, signal).catch(() => null),
    qwGet(`${base}/weather/v1/daily/${ll}?days=7&lang=${apiLang()}`, key, signal).catch(() => null),
  ]);
  const daily = (dy?.days || []).map((d) => {
    const dayPop = pct(d.daytime?.precipitation?.probability);
    const nightPop = pct(d.nighttime?.precipitation?.probability);
    const start = Date.parse(d.forecastStartTime || d.date || '');
    return {
      t: Number.isFinite(start) ? start : null,
      max: num(d.temperatureMax ?? d.daytime?.temperatureMax),
      min: num(d.temperatureMin ?? d.nighttime?.temperatureMin),
      pop: dayPop == null && nightPop == null ? null : Math.max(dayPop ?? 0, nightPop ?? 0),
      code: d.daytime?.condition?.code,
      text: d.daytime?.condition?.text || '',
      sunrise: Date.parse(d.astro?.sunrise || '') || null,
      sunset: Date.parse(d.astro?.sunset || '') || null,
    };
  });
  const isDayAt = dayFn(daily);
  const nowT = Date.parse(cur.validTime || '') || Date.now();
  const isDay = isDayAt(nowT);
  const windUnit = String(cur.wind?.speed?.unit || 'km/h');
  const windRaw = num(cur.wind?.speed);
  const windKmh = windRaw == null ? null : /m\/s/i.test(windUnit) ? windRaw * 3.6 : windRaw;
  const hourly = (hr?.hours || []).map((h) => {
    const ms = Date.parse(h.forecastTime || '');
    const day = isDayAt(ms);
    return { t: ms, temp: num(h.temperature), pop: pct(h.precipitation?.probability), isDay: day, text: h.condition?.text || '', icon: qwIcon(h.condition?.code, day) };
  });
  return {
    now: {
      temp: num(cur.temperature),
      feels: num(cur.feelsLike),
      isDay,
      humidity: pct(cur.humidity),
      windDeg: num(cur.wind?.direction?.degree),
      windKmh,
      windScale: cur.wind?.scale ?? beaufort(windKmh),
      precip: num(cur.precipitation?.amount),
      uv: num(cur.uvIndex),
      pop: hourly[0]?.pop ?? null,
      text: cur.condition?.text || '',
      icon: qwIcon(cur.condition?.code, isDay),
    },
    today: { max: daily[0]?.max, min: daily[0]?.min, sunrise: daily[0]?.sunrise, sunset: daily[0]?.sunset },
    hourly: hourly.filter((h) => Number.isFinite(h.t)),
    daily: daily.filter((d) => d.t != null).map(({ code, sunrise, sunset, ...d }) => ({ ...d, icon: qwIcon(code, true) })),
    api: 'v1',
  };
}

/** 旧版 v7 接口：新接口不可用（404）时自动改用。 */
async function fetchQWeatherV7(base, lat, lon, key, signal) {
  const loc = `${Number(lon).toFixed(2)},${Number(lat).toFixed(2)}`;
  const q = `location=${encodeURIComponent(loc)}&lang=${apiLang()}`;
  const [cur, hr, dy] = await Promise.all([
    qwGet(`${base}/v7/weather/now?${q}`, key, signal),
    qwGet(`${base}/v7/weather/24h?${q}`, key, signal).catch(() => null),
    qwGet(`${base}/v7/weather/7d?${q}`, key, signal).catch(() => null),
  ]);
  const daily = (dy?.daily || []).map((d) => {
    const ms = Date.parse(`${d.fxDate}T00:00:00`);
    return {
      t: ms,
      max: num(d.tempMax),
      min: num(d.tempMin),
      pop: null,
      text: d.textDay || '',
      icon: qwIcon(d.iconDay, true),
      sunrise: d.sunrise ? Date.parse(`${d.fxDate}T${d.sunrise}:00`) : null,
      sunset: d.sunset ? Date.parse(`${d.fxDate}T${d.sunset}:00`) : null,
    };
  });
  const isDayAt = dayFn(daily);
  const n = cur.now || {};
  const isDay = isDayAt(Date.parse(n.obsTime || '') || Date.now());
  const hourly = (hr?.hourly || []).map((h) => {
    const ms = Date.parse(h.fxTime || '');
    const day = isDayAt(ms);
    return { t: ms, temp: num(h.temp), pop: num(h.pop), isDay: day, text: h.text || '', icon: qwIcon(h.icon, day) };
  });
  return {
    now: {
      temp: num(n.temp),
      feels: num(n.feelsLike),
      isDay,
      humidity: num(n.humidity),
      windDeg: num(n.wind360),
      windKmh: num(n.windSpeed),
      windScale: n.windScale ?? null,
      precip: num(n.precip),
      uv: num(dy?.daily?.[0]?.uvIndex),
      pop: hourly[0]?.pop ?? null,
      text: n.text || '',
      icon: qwIcon(n.icon, isDay),
    },
    today: { max: daily[0]?.max, min: daily[0]?.min, sunrise: daily[0]?.sunrise, sunset: daily[0]?.sunset },
    hourly: hourly.filter((h) => Number.isFinite(h.t)),
    daily: daily.map(({ sunrise, sunset, ...d }) => d),
    api: 'v7',
  };
}

async function qwCreds() {
  const [host, key] = await Promise.all([getSecret('qwHost'), getSecret('qwKey')]);
  return { host: cleanHost(host), key: String(key || '').trim() };
}

export async function hasQWeather() {
  const { host, key } = await qwCreds();
  return !!(host && key);
}

async function fetchQWeather({ lat, lon }, unit, creds) {
  const { host, key } = creds || (await qwCreds());
  if (!host || !key) throw new WeatherError('请先填写和风天气的 API Host 和 API KEY');
  const base = `https://${host}`;
  const signal = AbortSignal.timeout(10000);
  let data;
  try {
    data = await fetchQWeatherV1(base, lat, lon, key, signal);
  } catch (err) {
    if (err?.status !== 404) throw err;
    data = await fetchQWeatherV7(base, lat, lon, key, signal);
  }
  if (unit === 'f') {
    for (const k of ['temp', 'feels']) data.now[k] = toF(data.now[k]);
    for (const k of ['max', 'min']) data.today[k] = toF(data.today[k]);
    for (const h of data.hourly) h.temp = toF(h.temp);
    for (const d of data.daily) {
      d.max = toF(d.max);
      d.min = toF(d.min);
    }
  }
  return { provider: 'qweather', ...data };
}

/** 设置页“测试连接”：用给定的凭据取一次实时天气。 */
export async function testQWeather({ host, key }, loc) {
  const h = cleanHost(host);
  if (!h) throw new WeatherError('API Host 格式不正确，应类似 abc123xyz.re.qweatherapi.com');
  if (!key) throw new WeatherError('请填写 API KEY');
  const target = loc?.lat != null ? loc : { lat: 39.9, lon: 116.4 };
  const w = await fetchQWeather(target, 'c', { host: h, key: key.trim() });
  return w;
}

// ------------------------------------------------------------------ 位置
/** 浏览器定位（会弹出浏览器自己的授权提示），坐标缓存 6 小时。 */
export async function locate({ force = false } = {}) {
  const saved = await cache.get('geo');
  if (!force && saved && Date.now() - saved.at < 6 * 3600e3) return saved;
  if (!navigator.geolocation) throw uiError(t('当前浏览器不支持定位'));
  const pos = await new Promise((resolve, reject) =>
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      timeout: 12000,
      maximumAge: 3600e3,
      enableHighAccuracy: false,
    }),
  );
  const v = { lat: pos.coords.latitude, lon: pos.coords.longitude, at: Date.now() };
  await cache.set('geo', v);
  return v;
}

const baseName = (name) => String(name || '').replace(/(特别行政区|自治区|自治州|地区|市|省|区|县|盟)$/, '');

function detailOf(name, parts) {
  const seen = new Set([baseName(name)]);
  return parts
    .filter((part) => {
      if (!part || seen.has(baseName(part))) return false;
      seen.add(baseName(part));
      return true;
    })
    .join(' · ');
}

/** 城市搜索：已配置和风天气时用它的城市搜索（国内覆盖到区县），否则用 Open-Meteo。 */
export async function geocode(name, provider = 'open-meteo') {
  if (provider === 'qweather') {
    const { host, key } = await qwCreds();
    if (host && key) {
      const j = await qwGet(
        `https://${host}/geo/v2/city/lookup?location=${encodeURIComponent(name)}&number=8&lang=${apiLang()}`,
        key,
        AbortSignal.timeout(8000),
      );
      return (j.location || []).map((x) => ({
        name: x.name,
        detail: detailOf(x.name, [x.adm2, x.adm1, x.country]),
        lat: Number(x.lat),
        lon: Number(x.lon),
        id: x.id,
      }));
    }
  }
  const u = new URL('https://geocoding-api.open-meteo.com/v1/search');
  u.search = new URLSearchParams({ name, count: '8', language: apiLang(), format: 'json' }).toString();
  const r = await fetch(u, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`geocode ${r.status}`);
  const j = await r.json();
  return (j.results || []).map((x) => ({
    name: x.name,
    detail: detailOf(x.name, [x.admin2, x.admin1, x.country]),
    lat: x.latitude,
    lon: x.longitude,
  }));
}

// ------------------------------------------------------------------ 读取（带缓存）
const TTL = 30 * 60e3;

/**
 * 读取天气（30 分钟缓存）。返回 null 表示未开启或未设置位置。
 * 和风天气未配置时退回 Open-Meteo，并在结果里标出（fallback）。
 */
export async function getWeather(s, { force = false } = {}) {
  let loc = s.weatherLocation;
  if (!s.weatherEnabled || !loc) return null;
  // “当前位置”存的是中文原文，显示时按界面语言翻译
  const place = loc.auto ? t('当前位置') : loc.name;
  if (loc.auto) {
    const g = await locate();
    loc = { ...loc, lat: g.lat, lon: g.lon };
  }
  let provider = s.weatherProvider === 'qweather' ? 'qweather' : 'open-meteo';
  let fallback = false;
  if (provider === 'qweather' && !(await hasQWeather())) {
    provider = 'open-meteo';
    fallback = true;
  }
  // 天气描述按界面语言生成，换语言后重新获取
  const key = `${provider}|${Number(loc.lat).toFixed(2)},${Number(loc.lon).toFixed(2)}|${s.weatherUnit}|${lang()}`;
  const saved = await cache.get('weather2');
  const fresh = saved?.key === key && Date.now() - saved.data.at < TTL;
  const backoff = saved?.key === key && saved.retryAt && Date.now() < saved.retryAt;
  if (!force && (fresh || backoff) && saved.data) {
    return { ...saved.data, place, fallback };
  }
  try {
    const raw = provider === 'qweather' ? await fetchQWeather(loc, s.weatherUnit) : await fetchOpenMeteo(loc, s.weatherUnit);
    const data = { ...raw, source: t(SOURCE[provider]), at: Date.now() };
    await cache.set('weather2', { key, data });
    return { ...data, place, fallback };
  } catch (err) {
    // 请求太频繁：先用旧数据，2 小时后再试
    if (err?.status === 429 && saved?.key === key && saved.data) {
      await cache.set('weather2', { ...saved, retryAt: Date.now() + 2 * 3600e3 });
      return { ...saved.data, place, fallback, stale: true };
    }
    if (saved?.key === key && saved.data && Date.now() - saved.data.at < 6 * 3600e3) {
      return { ...saved.data, place, fallback, stale: true };
    }
    throw err;
  }
}
