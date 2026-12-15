// 数据：导出备份、从备份导入、删除全部数据。设置页“常规”和欢迎页使用。
// 备份是一个 JSON 文件：{ app, format, version, exportedAt, data: { settings, notes, history, quotes, wallpaper, wallpaperImage?, secrets? } }
//   · history 是搜索记录（搜过的词、不再推荐的网站）；1.3.0 之前的备份里还有访问过的网站（sites），导入时丢掉；
//   · 缓存（天气、定位、一言、必应图片信息）不导出；
//   · 壁纸原图（本地上传 / 图片链接）以 data URL 写入，必应壁纸导入后重新下载；
//   · 密钥默认不导出，勾选后以明文写入。
import { icon } from './icons.js';
import { esc, snackbar, switchHtml } from './ui.js';
import { storage, isExt, ext, manifestVersion, releaseTopSitesAccess } from './platform.js';
import { wallpaper, wallpaperFile, restoreWallpaper, clearWallpaperFiles } from './wallpaper.js';
import { t, tc, lang } from './i18n.js';
import { settings } from './store.js';

const APP = 'externalst';
const FORMAT = 1;
const WIPE_WAIT = 30; // 删除全部数据前必须等待的秒数
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });

function dataUrlToBlob(url) {
  const m = /^data:([^;,]*)(;base64)?,/.exec(String(url || ''));
  if (!m) return null;
  const body = url.slice(m[0].length);
  const bin = m[2] ? atob(body) : decodeURIComponent(body);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] || 'application/octet-stream' });
}

export function formatSize(bytes) {
  if (bytes >= 1e6) return `${(bytes / 1e6).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1e3))} KB`;
}

// ------------------------------------------------------------------ 导出
export async function collectBackup({ image = true, secrets = false } = {}) {
  const [settings, notes, history, quotes, wp, keys] = await Promise.all([
    storage.get('sync', 'settings'),
    storage.get('local', 'notes'),
    storage.get('local', 'history'),
    storage.get('local', 'quotes'),
    storage.get('local', 'wallpaper'),
    secrets ? storage.get('local', 'secrets') : null,
  ]);
  const data = { settings, notes, history, quotes, wallpaper: wp };
  if (image) {
    const file = await wallpaperFile();
    if (file) data.wallpaperImage = await blobToDataUrl(file);
  }
  if (isObj(keys) && Object.values(keys).some(Boolean)) data.secrets = keys;
  return { app: APP, format: FORMAT, version: manifestVersion(), exportedAt: new Date().toISOString(), data };
}

function download(text, name) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

const pad = (n) => String(n).padStart(2, '0');
const stamp = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** 对话框外壳：返回 { dlg, form, done }，done 在对话框关闭后兑现为 dlg.returnValue。 */
function modal(html, className = '') {
  const dlg = document.createElement('dialog');
  dlg.className = `md-dialog site-dialog data-dialog ${className}`;
  dlg.innerHTML = `<form method="dialog" class="sd">${html}</form>`;
  document.body.append(dlg);
  const form = dlg.querySelector('form');
  for (const b of dlg.querySelectorAll('[value="cancel"]')) b.addEventListener('click', () => dlg.close('cancel'));
  const done = new Promise((resolve) => dlg.addEventListener('close', () => (dlg.remove(), resolve(dlg.returnValue)), { once: true }));
  dlg.showModal();
  return { dlg, form, done };
}

const optRow = (name, title, sub, checked) =>
  `<label class="row two">${icon(name === 'secrets' ? 'key' : 'image')}<span class="row-text"><span class="row-title">${esc(title)}</span><span class="row-sub">${esc(
    sub,
  )}</span></span>${switchHtml({ checked, label: title }).replace('role="switch"', `role="switch" name="${name}"`)}</label>`;

export async function openExportDialog() {
  const file = await wallpaperFile().catch(() => null);
  const keys = (await storage.get('local', 'secrets')) || {};
  const hasKeys = Object.values(keys).some(Boolean);
  const { form, dlg } = modal(`
    <h2 class="sd-title">${t('导出数据')}</h2>
    <p class="sd-text">${t('把设置、待办与便签、搜索记录、自定义句子和壁纸保存为一个备份文件，可以在其他电脑或重装后导入。')}</p>
    ${file || hasKeys ? '<div class="sd-opts">' : ''}
    ${file ? optRow('image', t('包含壁纸图片'), t('本机保存的壁纸原图，约 {size}', { size: formatSize(file.size) }), true) : ''}
    ${hasKeys ? optRow('secrets', t('包含密钥'), t('和风天气、必应翻译的密钥会以明文写入备份文件'), false) : ''}
    ${file || hasKeys ? '</div>' : ''}
    <div class="sd-actions"><button type="button" class="btn text state" value="cancel">${t('取消')}</button><button type="submit" class="btn filled state" value="ok">${icon('download')}${t('导出')}</button></div>`);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    btn.disabled = true;
    try {
      const backup = await collectBackup({ image: !!form.elements.image?.checked, secrets: !!form.elements.secrets?.checked });
      download(JSON.stringify(backup, null, 1), `externalst-backup-${stamp()}.json`);
      dlg.close('ok');
      snackbar(t('已导出备份'));
    } catch (err) {
      btn.disabled = false;
      snackbar(t('导出失败：{reason}', { reason: err?.message || err }));
    }
  });
}

// ------------------------------------------------------------------ 导入
/** 读取备份文件的内容；旧版“导出设置”得到的纯设置文件也能导入。 */
export function parseBackup(text) {
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new Error(t('无法读取这个文件：不是有效的 JSON'));
  }
  if (obj?.app === APP && isObj(obj.data)) {
    if (obj.format > FORMAT) throw new Error(t('这个备份来自更新的版本，请先更新扩展'));
    return obj;
  }
  if (isObj(obj) && ('engineOrder' in obj || 'themeMode' in obj)) return { app: APP, format: 0, data: { settings: obj } };
  throw new Error(t('这不是起始页的备份文件'));
}

export function backupSummary({ data: d }) {
  const out = [];
  if (isObj(d.settings)) out.push(t('设置（含搜索引擎、常用网站、近义词）'));
  const todos = Array.isArray(d.notes?.todos) ? d.notes.todos.length : 0;
  const notes = Array.isArray(d.notes?.notes) ? d.notes.notes.length : 0;
  if (isObj(d.notes)) out.push(t('{todos} 条待办、{notes} 条便签', { todos, notes }));
  if (isObj(d.history)) {
    const queries = Object.keys(d.history.queries || {}).length;
    out.push(t('搜索记录：{queries} 个搜索词', { queries }));
  }
  if (typeof d.quotes === 'string' && d.quotes.trim()) out.push(t('自定义句子'));
  if (isObj(d.wallpaper) && d.wallpaper.type !== 'none') out.push(d.wallpaperImage ? t('壁纸（含图片）') : t('壁纸设置'));
  if (isObj(d.secrets)) out.push(tc('备份', '密钥'));
  return out;
}

export async function restoreBackup({ data: d }) {
  if (isObj(d.settings)) {
    // 旧备份里没有 newsSeen：已经关掉的「新功能」提示不因恢复旧备份再出现
    const newsSeen = Math.max(Number(d.settings.newsSeen) || 0, settings()?.newsSeen || 0);
    await storage.set('sync', 'settings', { ...d.settings, onboarded: true, newsSeen });
  }
  if (isObj(d.notes)) await storage.set('local', 'notes', d.notes);
  if (isObj(d.history)) {
    const { sites, ...history } = d.history; // 旧版备份里的访问记录不再使用
    await storage.set('local', 'history', history);
  }
  if (typeof d.quotes === 'string') await storage.set('local', 'quotes', d.quotes);
  if (isObj(d.secrets)) {
    const keys = Object.fromEntries(Object.entries(d.secrets).filter(([, v]) => typeof v === 'string' && v));
    await storage.set('local', 'secrets', keys);
  }
  if (isObj(d.wallpaper)) await restoreWallpaper(d.wallpaper, d.wallpaperImage ? dataUrlToBlob(d.wallpaperImage) : null);
}

/** 选择备份文件 → 确认 → 导入；成功后 onDone()（默认重新载入页面）。 */
export function pickBackup({ onDone = () => location.reload() } = {}) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'application/json,.json';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    let backup;
    try {
      backup = parseBackup(await file.text());
    } catch (err) {
      snackbar(err.message);
      return;
    }
    openImportDialog(backup, onDone);
  });
  input.click();
}

export function openImportDialog(backup, onDone = () => location.reload()) {
  const when = backup.exportedAt ? new Date(backup.exportedAt) : null;
  const time =
    when && !Number.isNaN(+when)
      ? new Intl.DateTimeFormat(lang(), { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(when)
      : '';
  const items = backupSummary(backup);
  const { form, dlg } = modal(`
    <h2 class="sd-title">${t('导入数据')}</h2>
    ${time ? `<p class="sd-text">${esc(t('备份于 {time}', { time }))}</p>` : ''}
    <ul class="bk-list">${items.map((x) => `<li>${icon('check', 'sm')}${esc(x)}</li>`).join('')}</ul>
    <p class="sd-text">${t('导入后，以上内容会替换掉当前的数据，无法撤销。')}</p>
    <p class="sd-error" hidden></p>
    <div class="sd-actions"><button type="button" class="btn text state" value="cancel">${t('取消')}</button><button type="submit" class="btn filled state" value="ok">${icon('upload')}${t('导入')}</button></div>`);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type="submit"]');
    const err = form.querySelector('.sd-error');
    btn.disabled = true;
    btn.lastChild.textContent = t('正在导入…');
    try {
      await restoreBackup(backup);
      dlg.close('ok');
      onDone();
    } catch (ex) {
      btn.disabled = false;
      btn.lastChild.textContent = t('导入');
      err.textContent = t('导入失败：{reason}', { reason: ex?.message || ex });
      err.hidden = false;
    }
  });
}

// ------------------------------------------------------------------ 删除全部数据
export async function wipeAll() {
  if (isExt) {
    await Promise.all([ext.storage.sync.clear(), ext.storage.local.clear(), ext.storage.session?.clear?.()]);
  }
  await clearWallpaperFiles().catch(() => {});
  // 回到初次使用时的样子：读取最常访问列表的权限也交还，要用时再问
  await releaseTopSitesAccess();
  // 首帧缓存（配色、壁纸预览、语言）；本地预览时这里也存着全部数据
  for (const k of Object.keys(localStorage)) if (k.startsWith('ext:')) localStorage.removeItem(k);
}

/** 二次确认：删除按钮要等 30 秒才能点，防止误删。 */
export function openWipeDialog({ onDone = () => location.replace('newtab.html') } = {}) {
  const { form, dlg, done } = modal(
    `
    <div class="sd-hero">${icon('warning')}</div>
    <h2 class="sd-title">${t('删除全部数据？')}</h2>
    <p class="sd-text">${t('将永久删除起始页保存的所有数据：设置（包括同步到其他设备的设置）、待办与便签、搜索记录、壁纸、自定义句子、密钥和缓存。')}</p>
    <p class="sd-text">${t('删除后无法恢复，起始页会回到初次使用时的样子。如果以后还想用这些数据，请先导出备份。')}</p>
    <div class="sd-actions">
      <button type="button" class="btn text state lead" data-act="export">${icon('download')}${t('导出备份')}</button>
      <button type="button" class="btn text state" value="cancel" autofocus>${t('取消')}</button>
      <button type="submit" class="btn filled danger state" value="ok" disabled><span class="wipe-fill" aria-hidden="true"></span><span class="wipe-label"></span></button>
    </div>`,
    'wipe-dialog',
  );
  const btn = form.querySelector('[type="submit"]');
  const label = btn.querySelector('.wipe-label');
  const fill = btn.querySelector('.wipe-fill');
  const until = performance.now() + WIPE_WAIT * 1000;
  let timer = 0;
  const tick = () => {
    const left = Math.max(0, until - performance.now());
    const sec = Math.ceil(left / 1000);
    fill.style.transform = `scaleX(${1 - left / (WIPE_WAIT * 1000)})`;
    if (left > 0) {
      label.textContent = t('{n} 秒后可删除', { n: sec });
      timer = setTimeout(tick, Math.min(250, left));
      return;
    }
    btn.disabled = false;
    btn.classList.add('ready');
    label.textContent = t('删除全部数据');
  };
  tick();
  form.querySelector('[data-act="export"]').addEventListener('click', () => openExportDialog());
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (btn.disabled) return;
    btn.disabled = true;
    label.textContent = t('正在删除…');
    try {
      await wipeAll();
      dlg.close('ok');
      onDone();
    } catch (err) {
      btn.disabled = false;
      label.textContent = t('删除全部数据');
      snackbar(t('删除失败：{reason}', { reason: err?.message || err }));
    }
  });
  done.then(() => clearTimeout(timer));
}
