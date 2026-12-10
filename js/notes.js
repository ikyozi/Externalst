// 待办与便签：只保存在本机（storage.local），不上传、不同步。
import { storage } from './platform.js';

const KEY = 'notes';
export const NOTE_COLORS = ['plain', 'primary', 'secondary', 'tertiary'];

let data = { todos: [], notes: [] };

function normalize(raw) {
  return {
    todos: Array.isArray(raw?.todos) ? raw.todos.filter((t) => t && t.id) : [],
    notes: Array.isArray(raw?.notes) ? raw.notes.filter((n) => n && n.id) : [],
  };
}

export async function loadNotes() {
  data = normalize(await storage.get('local', KEY));
  return data;
}

export const notesData = () => data;

export function onNotesChanged(cb) {
  storage.onChanged((area, key, value) => {
    if (area === 'local' && key === KEY) {
      data = normalize(value);
      cb(data);
    }
  });
}

/** 读-改-写，几个新标签页同时打开时不会互相覆盖。 */
// 同一页面里的写入排队依次执行，避免并发的读-改-写互相覆盖（例如一次撤销恢复多条待办）
let queue = Promise.resolve();
function mutate(fn) {
  const run = queue.then(async () => {
    data = normalize(await storage.get('local', KEY));
    const out = fn(data);
    await storage.set('local', KEY, data);
    return out;
  });
  queue = run.catch(() => {});
  return run;
}

// ------------------------------------------------------------------ 便签的富文本
// 便签内容保存为一小段 HTML，只保留下面这些排版标签，并去掉所有属性；同时保存纯文本（用于预览与搜索）。
const ALLOWED = new Set(['B', 'STRONG', 'I', 'EM', 'U', 'S', 'STRIKE', 'DEL', 'BR', 'DIV', 'P', 'UL', 'OL', 'LI', 'H3', 'BLOCKQUOTE']);
const DROP = new Set(['SCRIPT', 'STYLE', 'TEMPLATE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'IMG', 'VIDEO', 'AUDIO', 'LINK', 'META', 'BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'FORM']);
const BLOCKS = new Set(['DIV', 'P', 'LI', 'H3', 'BLOCKQUOTE', 'UL', 'OL']);

function parse(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = String(html || '');
  return tpl.content;
}

export function sanitizeNoteHtml(html) {
  const root = parse(html);
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) continue;
      if (child.nodeType !== Node.ELEMENT_NODE || DROP.has(child.tagName)) {
        child.remove();
        continue;
      }
      walk(child);
      if (ALLOWED.has(child.tagName)) for (const a of [...child.attributes]) child.removeAttribute(a.name);
      else child.replaceWith(...child.childNodes);
    }
  };
  walk(root);
  const box = document.createElement('div');
  box.append(root);
  return box.innerHTML;
}

export function htmlToText(html) {
  let out = '';
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) out += child.nodeValue;
      else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.tagName === 'BR') {
          out += '\n';
          continue;
        }
        if (BLOCKS.has(child.tagName) && out && !out.endsWith('\n')) out += '\n';
        walk(child);
        if (BLOCKS.has(child.tagName) && !out.endsWith('\n')) out += '\n';
      }
    }
  };
  walk(parse(html));
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

const escText = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
export const textToHtml = (text) => String(text || '').split('\n').map(escText).join('<br>');

/** 便签的 HTML：旧版本只有纯文本，这里统一转换。 */
export const noteHtmlOf = (n) => (n.html != null ? sanitizeNoteHtml(n.html) : textToHtml(n.text));

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const clip = (s, n) => String(s || '').slice(0, n);

/** 未完成的在前（新建的在最上面），已完成的按完成时间排在后面。 */
export function sortedTodos(list = data.todos) {
  const open = list.filter((t) => !t.done).sort((a, b) => b.at - a.at);
  const done = list.filter((t) => t.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0));
  return [...open, ...done];
}

export const addTodo = (text) =>
  mutate((d) => {
    const t = { id: uid(), text: clip(text.trim(), 300), done: false, at: Date.now(), doneAt: null };
    d.todos.push(t);
    return t;
  });

export const toggleTodo = (id) =>
  mutate((d) => {
    const t = d.todos.find((x) => x.id === id);
    if (!t) return;
    t.done = !t.done;
    t.doneAt = t.done ? Date.now() : null;
  });

export const editTodo = (id, text) =>
  mutate((d) => {
    const t = d.todos.find((x) => x.id === id);
    if (t) t.text = clip(text.trim(), 300);
  });

export const removeTodo = (id) => mutate((d) => (d.todos = d.todos.filter((x) => x.id !== id)));
export const clearDone = () => mutate((d) => (d.todos = d.todos.filter((x) => !x.done)));

export const addNote = (text = '', color = 'plain') =>
  mutate((d) => {
    const n = { id: uid(), text: clip(text, 4000), color, at: Date.now(), updated: Date.now() };
    d.notes.unshift(n);
    return n;
  });

export const editNote = (id, patch) =>
  mutate((d) => {
    const n = d.notes.find((x) => x.id === id);
    if (!n) return;
    if ('html' in patch) {
      n.html = sanitizeNoteHtml(patch.html).slice(0, 20000);
      n.text = clip(htmlToText(n.html), 4000);
    } else if ('text' in patch) {
      n.text = clip(patch.text, 4000);
      n.html = textToHtml(n.text);
    }
    if ('color' in patch && NOTE_COLORS.includes(patch.color)) n.color = patch.color;
    n.updated = Date.now();
  });

export const removeNote = (id) => mutate((d) => (d.notes = d.notes.filter((x) => x.id !== id)));

/** 批量删除便签。返回被删除的便签及其原来的位置，供撤销时放回原处。 */
export const removeNotes = (ids) =>
  mutate((d) => {
    const set = new Set(ids);
    const removed = d.notes.map((n, i) => ({ n, i })).filter(({ n }) => set.has(n.id));
    d.notes = d.notes.filter((x) => !set.has(x.id));
    return removed;
  });
/** 撤销批量删除：按原来的顺序与位置放回（已存在的不重复添加）。 */
export const restoreNotes = (removed) =>
  mutate((d) => {
    for (const { n, i } of [...removed].sort((a, b) => a.i - b.i))
      if (!d.notes.some((x) => x.id === n.id)) d.notes.splice(Math.min(i, d.notes.length), 0, n);
  });

/** 恢复误删：把整条记录放回去。 */
export const restoreTodo = (t) => mutate((d) => void (d.todos.some((x) => x.id === t.id) || d.todos.push(t)));
export const restoreNote = (n) => mutate((d) => void (d.notes.some((x) => x.id === n.id) || d.notes.unshift(n)));
