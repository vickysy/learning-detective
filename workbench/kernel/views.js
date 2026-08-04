// 六种视图：表格 / 看板 / 时间线 / 日历 / 画廊 / 清单
import { el, renderValue, titleOf, parseDate, relDate, toArray, api, toast,
         isImage, fileURL, pad } from './util.js';
import { store } from './store.js';
import { openRecord } from './form.js';

const ctx = { linkName: (t, id) => store.linkName(t, id) };

function fieldOf(obj, key) { return (obj.fields || []).find((f) => f.key === key); }

/** 这张表主要看哪个日期：view 指定 > 第一个 date/datetime 字段 > 创建时间 */
export function mainDateField(obj, view) {
  if (view?.dateField) return view.dateField;
  const f = (obj.fields || []).find((x) => x.type === 'date' || x.type === 'datetime');
  return f ? f.key : '_created';
}

function emptyState(obj, onNew) {
  return el('div', { class: 'empty' },
    el('span', { class: 'big', text: obj.icon || '📄' }),
    `还没有${obj.label}`, el('br'),
    el('button', { class: 'primary-btn', style: { marginTop: '14px' },
      text: '＋ 新建第一条', onclick: onNew }));
}

/* ---------------- 表格 ---------------- */
export function renderTable(box, obj, view, records, refresh) {
  if (!records.length) return box.append(emptyState(obj, () => openRecord(obj, null, { onSaved: refresh })));

  const cols = (view.columns?.length ? view.columns : (obj.fields || []).map((f) => f.key))
    .map((k) => fieldOf(obj, k)).filter(Boolean).slice(0, 8);

  const state = box._sort || (box._sort = { key: null, dir: 1 });
  let rows = [...records];
  if (state.key) {
    rows.sort((a, b) => {
      const av = a[state.key] ?? '', bv = b[state.key] ?? '';
      return (av > bv ? 1 : av < bv ? -1 : 0) * state.dir;
    });
  }

  const thead = el('tr', {}, ...cols.map((f) => el('th', {
    class: 'sortable', text: f.label + (state.key === f.key ? (state.dir > 0 ? ' ↑' : ' ↓') : ''),
    onclick: () => {
      if (state.key === f.key) state.dir *= -1; else { state.key = f.key; state.dir = 1; }
      refresh();
    },
  })));

  const tbody = el('tbody', {}, ...rows.map((r) => el('tr', {
    onclick: () => openRecord(obj, r, { onSaved: refresh }),
  }, ...cols.map((f) => el('td', {}, renderValue(f, r[f.key], ctx))))));

  box.append(el('div', { class: 'table-wrap' },
    el('table', { class: 'grid' }, el('thead', {}, thead), tbody)));
}

/* ---------------- 看板 ---------------- */
export function renderBoard(box, obj, view, records, refresh) {
  const gk = view.groupBy;
  const gf = fieldOf(obj, gk);
  if (!gf) { box.append(el('div', { class: 'empty', text: `看板缺少分组字段 ${gk}` })); return; }
  const groups = gf.options?.length ? [...gf.options] : [...new Set(records.map((r) => r[gk]).filter(Boolean))];
  if (!groups.includes('')) groups.push('');

  const board = el('div', { class: 'board' });

  for (const g of groups) {
    const items = records.filter((r) => (r[gk] || '') === g);
    if (g === '' && !items.length) continue;
    const col = el('div', { class: 'board-col' },
      el('h4', {}, g || '未分类', el('span', { text: items.length })));

    items.forEach((r) => {
      const dateKey = mainDateField(obj, view);
      const card = el('div', { class: 'card', draggable: 'true' },
        el('div', { class: 'card-t', text: titleOf(obj, r) }),
        el('div', { class: 'card-m' },
          r[dateKey] ? el('span', { text: relDate(r[dateKey]) }) : null,
          ...(obj.fields || []).filter((f) => f.showOnCard && f.key !== gk && r[f.key] !== '' && r[f.key] != null)
            .map((f) => el('span', { class: 'tag', text: f.type === 'progress' ? `${r[f.key]}%` : r[f.key] }))));
      card.onclick = () => openRecord(obj, r, { onSaved: refresh });
      card.ondragstart = (e) => { e.dataTransfer.setData('text/plain', r._id); card.classList.add('dragging'); };
      card.ondragend = () => card.classList.remove('dragging');
      col.append(card);
    });

    col.ondragover = (e) => { e.preventDefault(); col.classList.add('dragover'); };
    col.ondragleave = () => col.classList.remove('dragover');
    col.ondrop = async (e) => {
      e.preventDefault();
      col.classList.remove('dragover');
      const id = e.dataTransfer.getData('text/plain');
      const rec = records.find((r) => r._id === id);
      if (!rec || (rec[gk] || '') === g) return;
      try {
        await api.update(obj.key, id, { [gk]: g });
        store.invalidate(obj.key);
        toast(`已移到「${g || '未分类'}」`);
        refresh();
      } catch (err) { toast(err.message, true); }
    };
    board.append(col);
  }
  box.append(board);
}

/* ---------------- 时间线 ---------------- */
export function renderTimeline(box, obj, view, records, refresh) {
  if (!records.length) return box.append(emptyState(obj, () => openRecord(obj, null, { onSaved: refresh })));
  const dk = mainDateField(obj, view);
  const bodyField = (obj.fields || []).find((f) => f.type === 'longtext');
  const tagField = (obj.fields || []).find((f) => f.type === 'tags' || f.type === 'multiselect');

  const sorted = [...records].sort((a, b) => (parseDate(b[dk]) || 0) - (parseDate(a[dk]) || 0));
  const wrap = el('div', { class: 'timeline' });

  sorted.forEach((r) => {
    const imgs = (obj.fields || []).filter((f) => f.type === 'attachment')
      .flatMap((f) => toArray(r[f.key])).filter(isImage).slice(0, 4);
    wrap.append(el('div', { class: 'tl-item', onclick: () => openRecord(obj, r, { onSaved: refresh }) },
      el('div', { class: 'tl-date', text: (String(r[dk] ?? '').slice(0, 10) || '未填日期') + '　' + relDate(r[dk]) }),
      el('div', { class: 'tl-card' },
        el('h4', { text: titleOf(obj, r) }),
        bodyField && r[bodyField.key] ? el('p', { text: r[bodyField.key] }) : null,
        imgs.length ? el('div', { class: 'thumbs', style: { marginTop: '9px' } },
          ...imgs.map((p) => el('img', { src: fileURL(p), loading: 'lazy', alt: '' }))) : null,
        tagField && toArray(r[tagField.key]).length
          ? el('div', { class: 'tl-tags' }, ...toArray(r[tagField.key]).map((t) => el('span', { class: 'tag', text: t })))
          : null)));
  });
  box.append(wrap);
}

/* ---------------- 日历 ---------------- */
export function renderCalendar(box, obj, view, records, refresh) {
  const dk = mainDateField(obj, view);
  const state = box._cal || (box._cal = { y: new Date().getFullYear(), m: new Date().getMonth() });

  const head = el('div', { class: 'cal-head' },
    el('button', { class: 'sub-btn', text: '‹', onclick: () => { state.m--; if (state.m < 0) { state.m = 11; state.y--; } refresh(); } }),
    el('div', { class: 'm', text: `${state.y} 年 ${state.m + 1} 月` }),
    el('button', { class: 'sub-btn', text: '›', onclick: () => { state.m++; if (state.m > 11) { state.m = 0; state.y++; } refresh(); } }),
    el('button', { class: 'sub-btn', text: '今天', onclick: () => { const n = new Date(); state.y = n.getFullYear(); state.m = n.getMonth(); refresh(); } }));

  const first = new Date(state.y, state.m, 1);
  const start = new Date(first);
  start.setDate(1 - ((first.getDay() + 6) % 7));

  const byDay = {};
  records.forEach((r) => {
    const d = parseDate(r[dk]);
    if (!d) return;
    const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    (byDay[k] ||= []).push(r);
  });

  const grid = el('div', { class: 'cal' }, ...['一', '二', '三', '四', '五', '六', '日']
    .map((d) => el('div', { class: 'cal-dow', text: d })));

  const todayKey = (() => { const n = new Date(); return `${n.getFullYear()}-${pad(n.getMonth() + 1)}-${pad(n.getDate())}`; })();

  for (let i = 0; i < 42; i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const cell = el('div', {
      class: 'cal-cell' + (d.getMonth() !== state.m ? ' out' : '') + (k === todayKey ? ' today' : ''),
    }, el('div', { class: 'd', text: d.getDate() }));
    (byDay[k] || []).slice(0, 3).forEach((r) => cell.append(el('div', {
      class: 'cal-ev', text: titleOf(obj, r), title: titleOf(obj, r),
      onclick: (e) => { e.stopPropagation(); openRecord(obj, r, { onSaved: refresh }); },
    })));
    if ((byDay[k] || []).length > 3) cell.append(el('div', { class: 'readonly-meta', text: `还有 ${byDay[k].length - 3} 条` }));
    cell.onclick = () => openRecord(obj, null, { prefill: { [dk]: k }, onSaved: refresh });
    grid.append(cell);
  }
  box.append(head, grid);
}

/* ---------------- 画廊 ---------------- */
export function renderGallery(box, obj, view, records, refresh) {
  if (!records.length) return box.append(emptyState(obj, () => openRecord(obj, null, { onSaved: refresh })));
  const imgKey = view.imageField || (obj.fields || []).find((f) => f.type === 'attachment')?.key;
  const dk = mainDateField(obj, view);
  const g = el('div', { class: 'gallery' });
  records.forEach((r) => {
    const pics = toArray(r[imgKey]).filter(isImage);
    g.append(el('div', { class: 'g-card', onclick: () => openRecord(obj, r, { onSaved: refresh }) },
      el('div', { class: 'g-thumb', style: pics[0] ? { backgroundImage: `url("${fileURL(pics[0])}")` } : null },
        pics[0] ? '' : (obj.icon || '🖼')),
      el('div', { class: 'g-body' },
        el('div', { class: 't', text: titleOf(obj, r) }),
        el('div', { class: 'm', text: r[dk] ? relDate(r[dk]) : '' }))));
  });
  box.append(g);
}

/* ---------------- 清单 ---------------- */
export function renderList(box, obj, view, records, refresh) {
  if (!records.length) return box.append(emptyState(obj, () => openRecord(obj, null, { onSaved: refresh })));
  const dk = mainDateField(obj, view);
  const statusField = (obj.fields || []).find((f) => f.type === 'select');
  const wrap = el('div');
  records.forEach((r) => {
    wrap.append(el('div', { class: 'list-row', onclick: () => openRecord(obj, r, { onSaved: refresh }) },
      el('span', { class: 't', text: titleOf(obj, r) }),
      statusField && r[statusField.key] ? el('span', { class: 'tag accent', text: r[statusField.key] }) : null,
      el('span', { class: 'readonly-meta', text: r[dk] ? relDate(r[dk]) : '' })));
  });
  box.append(wrap);
}

export const VIEWS = {
  table: renderTable,
  board: renderBoard,
  timeline: renderTimeline,
  calendar: renderCalendar,
  gallery: renderGallery,
  list: renderList,
};
