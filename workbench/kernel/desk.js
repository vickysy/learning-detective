/* 我的书桌 —— 首页顶部那块可以自己布置的地盘。
   贴纸和背景都是「我的书桌」表里的记录，图片是「我的数据/附件/图片」里的真实文件。
   位置、大小、旋转存回记录的 x / y / w / rot / z 字段，换台电脑连着文件夹拷走就还在。
   全程不联网，图片不会离开这台电脑。 */
import { el, api, fileURL, toArray, isImage, toast, confirmBox } from './util.js';
import { store } from './store.js';
import { openRecord } from './form.js';

const DESK_KEY = 'desk';
const F = { name: 'name', kind: 'kind', img: 'img', note: 'note', x: 'x', y: 'y', w: 'w', rot: 'rot', z: 'z' };

let arranging = false;   // 是否在「布置模式」

const num = (v, dft) => (v === '' || v === null || v === undefined || Number.isNaN(Number(v)) ? dft : Number(v));
const firstImage = (rec) => toArray(rec[F.img]).filter(isImage)[0] || '';

/** 没摆过位置的贴纸，给一个不重叠的初始位置 */
function autoPlace(i) {
  const spots = [[8, 12], [70, 10], [26, 52], [80, 46], [46, 20], [58, 62], [14, 70], [88, 74]];
  const [x, y] = spots[i % spots.length];
  return { x, y, w: 26, rot: (i % 2 ? 3 : -4), z: 10 + i };
}

export async function renderDesk(mount) {
  let recs = [];
  try { recs = await store.load(DESK_KEY, true); } catch { recs = []; }

  const bgRec = [...recs].reverse().find((r) => r[F.kind] === '背景' && firstImage(r));
  const stickers = recs.filter((r) => r[F.kind] !== '背景' && firstImage(r));

  const wrap = el('div', { class: 'desk' + (arranging ? ' arranging' : '') });
  if (bgRec) {
    wrap.style.backgroundImage = `url("${fileURL(firstImage(bgRec))}")`;
    wrap.classList.add('has-bg');
  }

  // 工具条
  const bar = el('div', { class: 'desk-bar' },
    el('span', { class: 'desk-title', text: '我的书桌' }),
    el('span', { class: 'desk-hint', text: arranging ? '拖动摆位置 · 双击转一下 · 右上角 × 撕掉' : '' }),
    el('button', {
      class: 'desk-btn' + (arranging ? ' on' : ''),
      text: arranging ? '摆好了' : '布置一下',
      onclick: () => { arranging = !arranging; redraw(mount); },
    }),
    el('button', {
      class: 'desk-btn',
      text: '＋ 贴一张',
      onclick: () => openRecord(store.obj(DESK_KEY), null, {
        prefill: { [F.kind]: '贴纸' },
        onSaved: () => { store.invalidate(DESK_KEY); redraw(mount); },
      }),
    }));
  wrap.append(bar);

  if (!stickers.length && !bgRec) {
    wrap.append(el('div', { class: 'desk-empty' },
      el('p', { text: '这块地方是你的。' }),
      el('p', { class: 'sub', text: '贴张照片、换个背景，想怎么布置都行。' })));
  }

  stickers.forEach((r, i) => {
    const dft = autoPlace(i);
    const st = {
      x: num(r[F.x], dft.x), y: num(r[F.y], dft.y),
      w: num(r[F.w], dft.w), rot: num(r[F.rot], dft.rot), z: num(r[F.z], dft.z),
    };
    const node = el('div', { class: 'sticker' });
    node.style.left = st.x + '%';
    node.style.top = st.y + '%';
    node.style.width = st.w + '%';
    node.style.transform = `rotate(${st.rot}deg)`;
    node.style.zIndex = String(st.z);

    node.append(el('img', { src: fileURL(firstImage(r)), alt: r[F.name] || '', draggable: 'false' }));
    if (r[F.note]) node.append(el('span', { class: 'sticker-note', text: r[F.note] }));

    // 布置模式：撕掉 + 缩放手柄
    node.append(el('button', {
      class: 'sticker-x', text: '×', title: '撕掉',
      onclick: async (e) => {
        e.stopPropagation();
        if (!(await confirmBox('撕掉这张？', '只是从书桌上拿掉，图片文件还在「我的数据/附件」里。', '撕掉'))) return;
        await api.remove(DESK_KEY, r._id);
        store.invalidate(DESK_KEY);
        redraw(mount);
      },
    }));
    const grip = el('span', { class: 'sticker-grip', title: '拖这里改大小' });
    node.append(grip);

    node.ondblclick = () => {
      if (!arranging) return;
      st.rot = Math.round((st.rot + 15) % 360);
      node.style.transform = `rotate(${st.rot}deg)`;
      save(r._id, { [F.rot]: st.rot });
    };

    dragMove(node, wrap, st, (patch) => save(r._id, patch));
    dragSize(grip, node, wrap, st, (patch) => save(r._id, patch));
    wrap.append(node);
  });

  mount.innerHTML = '';
  mount.append(wrap);
}

function redraw(mount) { renderDesk(mount); }

let saveTimer = null;
const pending = {};
function save(id, patch) {
  pending[id] = { ...(pending[id] || {}), ...patch };
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    const jobs = Object.entries(pending);
    for (const k of Object.keys(pending)) delete pending[k];
    for (const [rid, fields] of jobs) {
      try { await api.update(DESK_KEY, rid, fields); } catch { toast('位置没存上', true); }
    }
    store.invalidate(DESK_KEY);
  }, 500);
}

/* 拖动摆位置 */
function dragMove(node, wrap, st, onEnd) {
  node.addEventListener('pointerdown', (e) => {
    if (!arranging || e.target.closest('.sticker-x, .sticker-grip')) return;
    e.preventDefault();
    node.setPointerCapture(e.pointerId);
    node.classList.add('dragging');
    const box = wrap.getBoundingClientRect();
    const sx = e.clientX, sy = e.clientY, ox = st.x, oy = st.y;
    const move = (ev) => {
      st.x = Math.max(-4, Math.min(96, ox + ((ev.clientX - sx) / box.width) * 100));
      st.y = Math.max(-2, Math.min(92, oy + ((ev.clientY - sy) / box.height) * 100));
      node.style.left = st.x + '%';
      node.style.top = st.y + '%';
    };
    const up = () => {
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.classList.remove('dragging');
      onEnd({ x: Math.round(st.x * 10) / 10, y: Math.round(st.y * 10) / 10 });
    };
    node.addEventListener('pointermove', move);
    node.addEventListener('pointerup', up);
  });
}

/* 拖右下角改大小 */
function dragSize(grip, node, wrap, st, onEnd) {
  grip.addEventListener('pointerdown', (e) => {
    if (!arranging) return;
    e.preventDefault(); e.stopPropagation();
    grip.setPointerCapture(e.pointerId);
    const box = wrap.getBoundingClientRect();
    const sx = e.clientX, ow = st.w;
    const move = (ev) => {
      st.w = Math.max(8, Math.min(90, ow + ((ev.clientX - sx) / box.width) * 100));
      node.style.width = st.w + '%';
    };
    const up = () => {
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      onEnd({ w: Math.round(st.w * 10) / 10 });
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
  });
}
