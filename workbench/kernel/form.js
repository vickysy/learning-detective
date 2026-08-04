// 记录编辑弹窗：新建 / 查看 / 修改 / 删除
import { el, api, toast, openModal, closeModal, confirmBox, toArray, titleOf,
         todayStr, nowStr, isImage, fileURL, MULTI_SEP } from './util.js';
import { store } from './store.js';

const DEFAULT_TOKENS = { '@today': todayStr, '@now': nowStr, '@me': () => store.workbench.owner || '' };

function resolveDefault(v) {
  if (typeof v === 'string' && DEFAULT_TOKENS[v]) return DEFAULT_TOKENS[v]();
  return v;
}

/** 新建时的初始值：字段 default → 对象 defaults → prefill */
function initialValues(obj, prefill = {}) {
  const v = {};
  for (const f of obj.fields || []) {
    if (f.default !== undefined) v[f.key] = resolveDefault(f.default);
    if (!v[f.key] && (f.type === 'date' || f.type === 'datetime') && f.autoToday !== false) {
      // 记录类的日期字段默认填今天，少一步操作
      if (obj.kind === 'record' || obj.kind === 'review') v[f.key] = f.type === 'date' ? todayStr() : nowStr();
    }
  }
  for (const [k, val] of Object.entries(obj.defaults || {})) v[k] = resolveDefault(val);
  for (const [k, val] of Object.entries(prefill || {})) v[k] = resolveDefault(val);
  return v;
}

/* ---------------- 单个字段的编辑控件 ---------------- */
function widget(field, value, onChange) {
  const t = field.type;
  const set = (v) => onChange(v);

  if (t === 'longtext') {
    return el('textarea', { class: 'inp', placeholder: field.placeholder || '',
      oninput: (e) => set(e.target.value) }, value ?? '');
  }
  if (t === 'select') {
    const opts = field.options || [];
    const wrap = el('div', { class: 'chips' });
    let cur = value ?? '';
    const paint = () => [...wrap.children].forEach((c) => c.classList.toggle('on', c.dataset.v === cur));
    opts.forEach((o) => wrap.append(el('div', {
      class: 'chip', dataset: { v: o }, text: o,
      onclick: () => { cur = cur === o ? '' : o; set(cur); paint(); },
    })));
    paint();
    return wrap;
  }
  if (t === 'multiselect') {
    const opts = field.options || [];
    const wrap = el('div', { class: 'chips' });
    let cur = toArray(value);
    const paint = () => [...wrap.children].forEach((c) => c.classList.toggle('on', cur.includes(c.dataset.v)));
    opts.forEach((o) => wrap.append(el('div', {
      class: 'chip', dataset: { v: o }, text: o,
      onclick: () => { cur = cur.includes(o) ? cur.filter((x) => x !== o) : [...cur, o]; set(cur); paint(); },
    })));
    paint();
    return wrap;
  }
  if (t === 'tags') {
    return el('input', { class: 'inp', type: 'text', value: toArray(value).join(MULTI_SEP),
      placeholder: `多个用 ${MULTI_SEP} 隔开`,
      oninput: (e) => set(toArray(e.target.value)) });
  }
  if (t === 'checkbox') {
    const box = el('input', { type: 'checkbox', style: { width: '18px', height: '18px' },
      onchange: (e) => set(e.target.checked) });
    box.checked = value === true || value === '是' || value === 'true';
    return el('label', { style: { display: 'flex', gap: '8px', alignItems: 'center', cursor: 'pointer' } },
      box, el('span', { text: field.checkboxLabel || '是' }));
  }
  if (t === 'date' || t === 'datetime') {
    const isDT = t === 'datetime';
    const v = String(value ?? '');
    return el('input', {
      class: 'inp', type: isDT ? 'datetime-local' : 'date',
      value: isDT ? v.slice(0, 16).replace(' ', 'T') : v.slice(0, 10),
      onchange: (e) => set(isDT ? e.target.value.replace('T', ' ') : e.target.value),
    });
  }
  if (t === 'number' || t === 'currency' || t === 'progress' || t === 'rating') {
    const attrs = { class: 'inp', type: 'number', value: value ?? '',
      oninput: (e) => set(e.target.value === '' ? '' : Number(e.target.value)) };
    if (t === 'progress') { attrs.min = 0; attrs.max = 100; attrs.step = 5; }
    if (t === 'rating') { attrs.min = 0; attrs.max = 5; attrs.step = 1; }
    return el('input', attrs);
  }
  if (t === 'link') {
    const target = store.obj(field.target);
    const recs = store.cache[field.target] || [];
    const multiple = field.multiple === true;
    const cur = toArray(value);
    const sel = el('select', { class: 'inp', multiple: multiple || null,
      style: multiple ? { minHeight: '120px' } : null,
      onchange: (e) => {
        const picked = [...e.target.selectedOptions].map((o) => o.value).filter(Boolean);
        set(multiple ? picked : (picked[0] || ''));
      } });
    if (!multiple) sel.append(el('option', { value: '', text: '（未选择）' }));
    recs.forEach((r) => {
      const o = el('option', { value: r._id, text: target ? titleOf(target, r) : r._id });
      if (cur.includes(r._id)) o.selected = true;
      sel.append(o);
    });
    if (!recs.length) {
      return el('div', { class: 'hint', text: `「${target?.label || field.target}」里还没有记录，先去那边建一条。` });
    }
    return sel;
  }
  if (t === 'attachment') {
    const wrap = el('div');
    let cur = toArray(value);
    const list = el('div', { class: 'file-list' });
    const paint = () => {
      list.innerHTML = '';
      cur.forEach((p, i) => {
        const thumb = isImage(p)
          ? el('img', { src: fileURL(p), alt: '' })
          : el('div', { class: 'doc', text: '📎' });
        list.append(el('div', { class: 'file-item', title: p }, thumb,
          el('button', { class: 'x', type: 'button', text: '×',
            onclick: () => { cur = cur.filter((_, j) => j !== i); set(cur); paint(); } })));
      });
    };
    paint();
    const input = el('input', { type: 'file', multiple: true, style: { display: 'none' },
      onchange: async (e) => {
        const files = e.target.files;
        if (!files.length) return;
        try {
          toast('正在保存文件…');
          const r = await api.upload(files);
          cur = [...cur, ...r.files.map((f) => f.path)];
          set(cur); paint();
          toast('已保存到「附件」文件夹');
        } catch (err) { toast(err.message, true); }
        e.target.value = '';
      } });
    wrap.append(
      el('button', { class: 'sub-btn', type: 'button', text: '＋ 选择文件', onclick: () => input.click() }),
      input, list);
    return wrap;
  }
  // text / url / 其它
  return el('input', { class: 'inp', type: t === 'url' ? 'url' : 'text', value: value ?? '',
    placeholder: field.placeholder || '', oninput: (e) => set(e.target.value) });
}

/* ---------------- 弹窗主体 ---------------- */
/**
 * @param {object} obj    对象定义
 * @param {object|null} rec 已有记录（null = 新建）
 * @param {object} opts   { prefill, onSaved }
 */
export async function openRecord(obj, rec = null, opts = {}) {
  await store.loadLinkTargets(obj);

  const isNew = !rec;
  const values = isNew ? initialValues(obj, opts.prefill) : { ...rec };
  const errors = el('div', { class: 'hint', style: { color: 'var(--danger)', marginBottom: '10px' } });

  const body = el('div', { class: 'modal-body' }, errors);

  for (const f of obj.fields || []) {
    if (f.hidden) continue;
    const row = el('div', { class: 'field' },
      el('label', {}, f.label, f.required ? el('span', { class: 'req', text: '*' }) : null),
      widget(f, values[f.key], (v) => { values[f.key] = v; }),
      f.hint ? el('div', { class: 'hint', text: f.hint }) : null);
    body.append(row);
  }

  if (!isNew) {
    body.append(el('div', { class: 'readonly-meta', style: { marginTop: '18px', lineHeight: '1.8' } },
      `记录ID ${rec._id}`, el('br'), `创建于 ${rec._created || '—'}　更新于 ${rec._updated || '—'}`));
  }

  const btnSave = el('button', { class: 'primary-btn', text: isNew ? '保存' : '保存修改' });

  const modal = el('div', { class: 'modal' },
    el('div', { class: 'modal-head' },
      el('h3', { text: isNew ? (obj.newLabel || '新建' + obj.label) : titleOf(obj, rec) }),
      el('button', { class: 'icon-btn', text: '✕', onclick: closeModal })),
    body,
    el('div', { class: 'modal-foot' },
      isNew ? null : el('button', {
        class: 'danger-btn', text: '删除这条',
        onclick: async () => {
          if (!await confirmBox('删除这条记录？', `「${titleOf(obj, rec)}」删掉之后不能撤销。如果只是暂时不用，建议改状态而不是删除。`, '确认删除')) return;
          try {
            await api.remove(obj.key, rec._id);
            store.invalidate(obj.key);
            closeModal();
            toast('已删除');
            opts.onSaved?.();
          } catch (e) { toast(e.message, true); }
        },
      }),
      el('span', { class: 'spacer' }),
      el('button', { class: 'sub-btn', text: '取消', onclick: closeModal }),
      btnSave));

  btnSave.onclick = async () => {
    const missing = (obj.fields || []).filter((f) => f.required &&
      (values[f.key] === undefined || values[f.key] === '' || values[f.key] === null ||
       (Array.isArray(values[f.key]) && !values[f.key].length)));
    if (missing.length) {
      errors.textContent = '还有必填没写：' + missing.map((f) => f.label).join('、');
      body.scrollTop = 0;
      return;
    }
    errors.textContent = '';
    btnSave.disabled = true;
    btnSave.textContent = '保存中…';
    try {
      const payload = {};
      for (const f of obj.fields || []) if (values[f.key] !== undefined) payload[f.key] = values[f.key];
      if (isNew) await api.create(obj.key, payload);
      else await api.update(obj.key, rec._id, payload);
      store.invalidate(obj.key);
      closeModal();
      toast(isNew ? '已保存' : '已更新');
      opts.onSaved?.();
    } catch (e) {
      btnSave.disabled = false;
      btnSave.textContent = isNew ? '保存' : '保存修改';
      errors.textContent = e.message;
      toast(e.message, true);
    }
  };

  openModal(modal);
  const firstInput = modal.querySelector('.modal-body input:not([type=file]), .modal-body textarea');
  if (isNew && firstInput) setTimeout(() => firstInput.focus(), 60);
}
