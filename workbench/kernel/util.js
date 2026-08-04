// 通用工具：DOM、日期、字段渲染、API、弹窗、提示
// 记录对象统一形状：{ _id, _created, _updated, ...按字段 key 存的值 }

/* ---------------- DOM ---------------- */
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function el(tag, attrs = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k === 'text') n.textContent = v;
    else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(n.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(n.style, v);
    else n.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid === null || kid === undefined || kid === false) continue;
    n.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return n;
}

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------------- 日期 ---------------- */
export const pad = (n) => String(n).padStart(2, '0');

export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function nowStr() {
  const d = new Date();
  return `${todayStr()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
/** 把任意存储值解析成 Date；解析不了返回 null */
export function parseDate(v) {
  if (!v) return null;
  const s = String(v).trim().replace(/\//g, '-');
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  if (!m) { const d = new Date(s); return isNaN(d) ? null : d; }
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0));
}
export function dayStart(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
/** 周一为一周之始 */
export function weekStart(d) {
  const x = dayStart(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
export function monthStart(d) { const x = dayStart(d); x.setDate(1); return x; }

export function inRange(dateVal, range) {
  if (range === 'all' || !range) return true;
  const d = parseDate(dateVal);
  if (!d) return false;
  const now = new Date();
  if (range === 'today') return dayStart(d).getTime() === dayStart(now).getTime();
  if (range === 'thisWeek') return d >= weekStart(now);
  if (range === 'thisMonth') return d >= monthStart(now);
  return true;
}

export function relDate(v) {
  const d = parseDate(v);
  if (!d) return String(v ?? '');
  const diff = Math.round((dayStart(new Date()) - dayStart(d)) / 86400000);
  if (diff === 0) return '今天';
  if (diff === 1) return '昨天';
  if (diff === 2) return '前天';
  if (diff === -1) return '明天';
  if (diff > 0 && diff < 7) return `${diff}天前`;
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

/* ---------------- 值 ---------------- */
export const MULTI_SEP = '、';

export function toArray(v) {
  if (v === null || v === undefined || v === '') return [];
  if (Array.isArray(v)) return v.filter((x) => x !== '' && x !== null && x !== undefined);
  return String(v).split(/[、,，;；]/).map((s) => s.trim()).filter(Boolean);
}

export const isMulti = (t) => t === 'multiselect' || t === 'tags' || t === 'attachment';

/** 一条记录用什么标题显示 */
export function titleOf(obj, rec) {
  if (!rec) return '';
  const v = rec[obj.titleField];
  if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  const first = (obj.fields || []).find((f) => rec[f.key]);
  return first ? String(rec[first.key]).slice(0, 40) : '(未命名)';
}

/** 把字段值渲染成一个可插入 DOM 的节点，用于表格/卡片 */
export function renderValue(field, value, ctx = {}) {
  const t = field.type;
  if (value === null || value === undefined || value === '') return el('span', { class: 'readonly-meta', text: '—' });

  if (t === 'checkbox') return document.createTextNode(value === true || value === '是' || value === 'true' ? '✅' : '⬜️');
  if (t === 'progress') {
    const n = Math.max(0, Math.min(100, Number(value) || 0));
    return el('div', { style: { display: 'flex', alignItems: 'center', gap: '7px' } },
      el('span', { class: 'bar' }, el('i', { style: { width: n + '%' } })),
      el('span', { class: 'readonly-meta', text: n + '%' }));
  }
  if (t === 'rating') {
    const n = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
    return el('span', { class: 'stars', text: '★'.repeat(n) + '☆'.repeat(5 - n) });
  }
  if (t === 'currency') return document.createTextNode('¥' + Number(value).toLocaleString('zh-CN'));
  if (t === 'url') return el('a', { href: value, target: '_blank', rel: 'noopener', text: '打开 ↗',
    onclick: (e) => e.stopPropagation() });
  if (t === 'select') return el('span', { class: 'tag accent', text: value });
  if (t === 'multiselect' || t === 'tags') {
    return el('span', { class: 'thumbs' }, ...toArray(value).map((x) => el('span', { class: 'tag', text: x })));
  }
  if (t === 'attachment') {
    const files = toArray(value);
    return el('span', { class: 'thumbs' }, ...files.slice(0, 4).map((p) =>
      isImage(p) ? el('img', { src: fileURL(p), loading: 'lazy', alt: '' })
                 : el('span', { class: 'tag', text: '📎' })));
  }
  if (t === 'link') {
    const names = toArray(value).map((id) => ctx.linkName?.(field.target, id) ?? id);
    return el('span', { class: 'thumbs' }, ...names.map((n) => el('span', { class: 'tag', text: n })));
  }
  if (t === 'date') return document.createTextNode(String(value).slice(0, 10));
  if (t === 'datetime') return document.createTextNode(String(value).slice(0, 16));
  if (t === 'longtext') return el('span', { class: 'cell-clip', text: String(value).replace(/\s+/g, ' ') });
  return document.createTextNode(String(value));
}

export const isImage = (p) => /\.(png|jpe?g|gif|webp|bmp|heic|svg)$/i.test(String(p));
export const fileURL = (p) => {
  const s = String(p);
  if (/^https?:\/\//.test(s)) return s;
  return '/files/' + s.split('/').map(encodeURIComponent).join('/');
};

/* ---------------- API ---------------- */
async function req(path, opts = {}) {
  const res = await fetch(path, {
    headers: opts.body instanceof FormData ? {} : { 'Content-Type': 'application/json' },
    ...opts,
  });
  let data = null;
  const text = await res.text();
  try { data = text ? JSON.parse(text) : null; } catch { data = { error: text }; }
  if (!res.ok) throw new Error(data?.error || `请求失败 (${res.status})`);
  return data;
}

export const api = {
  meta: () => req('/api/meta'),
  list: (object) => req('/api/records?object=' + encodeURIComponent(object)),
  create: (object, fields) => req('/api/records', { method: 'POST', body: JSON.stringify({ object, fields }) }),
  update: (object, id, fields) => req('/api/records', { method: 'PATCH', body: JSON.stringify({ object, id, fields }) }),
  remove: (object, id) => req('/api/records', { method: 'DELETE', body: JSON.stringify({ object, id }) }),
  upload: (files) => {
    const fd = new FormData();
    [...files].forEach((f) => fd.append('file', f, f.name));
    return req('/api/attachments', { method: 'POST', body: fd });
  },
  backup: () => req('/api/backup', { method: 'POST' }),
  plan: () => req('/api/plan'),
  savePlan: (plan) => req('/api/plan', { method: 'PUT', body: JSON.stringify({ plan }) }),
};

/* ---------------- 提示 & 弹窗 ---------------- */
let toastTimer = null;
export function toast(msg, bad = false) {
  const t = $('#toast');
  t.textContent = msg;
  t.className = 'toast' + (bad ? ' bad' : '');
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 4200 : 2200);
}

let escHandler = null;
export function openModal(node) {
  const root = $('#modalRoot');
  root.innerHTML = '';
  root.append(node);
  root.hidden = false;
  root.onclick = (e) => { if (e.target === root) closeModal(); };
  escHandler = (e) => { if (e.key === 'Escape') closeModal(); };
  document.addEventListener('keydown', escHandler);
}
export function closeModal() {
  const root = $('#modalRoot');
  root.hidden = true;
  root.innerHTML = '';
  if (escHandler) document.removeEventListener('keydown', escHandler);
  escHandler = null;
}

export function confirmBox(title, body, okText = '确定') {
  return new Promise((resolve) => {
    const done = (v) => { closeModal(); resolve(v); };
    openModal(el('div', { class: 'modal', style: { maxWidth: '420px' } },
      el('div', { class: 'modal-head' }, el('h3', { text: title })),
      el('div', { class: 'modal-body' }, el('p', { style: { margin: 0, lineHeight: '1.8' }, text: body })),
      el('div', { class: 'modal-foot' },
        el('span', { class: 'spacer' }),
        el('button', { class: 'sub-btn', onclick: () => done(false), text: '取消' }),
        el('button', { class: 'primary-btn', onclick: () => done(true), text: okText }))));
  });
}
