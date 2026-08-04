// 工作台内核入口：启动、导航、路由、首页
import { $, el, api, toast, openModal, closeModal, confirmBox, titleOf,
         inRange, relDate, parseDate } from './util.js';
import { store } from './store.js';
import { renderDesk } from './desk.js';
import { VIEWS, mainDateField } from './views.js';
import { openRecord } from './form.js';
import { renderPractice, practiceConfig, todaySummary } from './practice.js';

const KIND_GROUP = { object: '我关注的', action: '要做的事', record: '记下来的', review: '回头看' };
const KIND_ORDER = ['action', 'record', 'object', 'review'];

const ui = {};
let route = { page: 'home' };

/* ================= 启动 ================= */
async function boot() {
  try {
    await store.init();
  } catch (e) {
    $('#bootMsg').className = 'fail';
    $('#bootMsg').textContent =
      `工作台没能打开：${e.message}\n\n多半是没通过「打开工作台」启动，或者 系统文件/schema.json 有问题。\n把这句话整段发给 AI，它能帮你修。`;
    return;
  }

  const wb = store.workbench;
  document.title = wb.name || '工作台';
  $('#brandName').textContent = wb.name || '工作台';
  $('#brandSub').textContent = wb.subtitle || '';
  $('#storageTag').textContent = store.meta.storage === 'feishu'
    ? '数据在：飞书多维表格' : '数据在：我的数据文件夹';
  if (wb.theme) $('#themeLink').href = `./themes/${wb.theme}.css`;

  ui.nav = $('#nav'); ui.content = $('#content'); ui.title = $('#pageTitle');
  ui.viewbar = $('#viewbar'); ui.search = $('#search'); ui.btnNew = $('#btnNew');

  buildNav();

  $('#btnMenu').onclick = toggleSidebar;
  $('#scrim').onclick = toggleSidebar;
  $('#btnAbout').onclick = showAbout;
  $('#btnBackup').onclick = doBackup;
  ui.search.oninput = () => render();
  window.addEventListener('hashchange', readRoute);

  $('#boot').hidden = true;
  $('#app').hidden = false;
  readRoute();
}

function toggleSidebar() {
  $('#sidebar').classList.toggle('open');
  $('#scrim').classList.toggle('on');
}
function closeSidebar() {
  $('#sidebar').classList.remove('open');
  $('#scrim').classList.remove('on');
}

/* ================= 导航 ================= */
function buildNav() {
  ui.nav.innerHTML = '';
  ui.nav.append(el('button', {
    class: 'nav-item', dataset: { key: '__home' },
    onclick: () => go('#/'),
  }, el('span', { class: 'ic', text: '🏠' }), '首页'));

  if (practiceConfig()) {
    ui.nav.append(el('button', {
      class: 'nav-item', dataset: { key: '__practice' },
      onclick: () => go('#/practice'),
    }, el('span', { class: 'ic', text: '✍️' }), '今天要练'));
  }

  const byKind = {};
  for (const o of store.objectList) (byKind[o.kind] ||= []).push(o);

  for (const kind of KIND_ORDER) {
    const list = byKind[kind];
    if (!list?.length) continue;
    ui.nav.append(el('div', { class: 'nav-group', text: KIND_GROUP[kind] || '' }));
    for (const o of list) {
      ui.nav.append(el('button', {
        class: 'nav-item', dataset: { key: o.key },
        onclick: () => go(`#/o/${o.key}/0`),
      }, el('span', { class: 'ic', text: o.icon || '•' }), o.label));
    }
  }
}

function markNav(key) {
  for (const b of ui.nav.children) {
    if (b.dataset) b.classList?.toggle('on', b.dataset.key === key);
  }
}

const go = (hash) => { location.hash = hash; };

function readRoute() {
  const h = location.hash.replace(/^#/, '');
  const m = h.match(/^\/o\/([^/]+)\/?(\d+)?/);
  route = m ? { page: 'object', key: decodeURIComponent(m[1]), view: +(m[2] || 0) }
        : h.startsWith('/practice') ? { page: 'practice' }
        : { page: 'home' };
  closeModal();            // 换页时把上一页开着的弹窗收掉，否则会挂在新页面上
  closeSidebar();
  ui.search.value = '';
  render();
}

/* ================= 渲染分发 ================= */
async function render() {
  if (route.page === 'home') return renderHome();
  if (route.page === 'practice') return renderPracticePage();
  return renderObject();
}

async function renderPracticePage() {
  markNav('__practice');
  ui.title.textContent = '今天要练';
  ui.viewbar.hidden = true;
  ui.search.hidden = true;
  ui.btnNew.hidden = true;
  ui.content.innerHTML = '';
  await renderPractice(ui.content, () => { store.invalidate(); renderPracticePage(); });
}

/* ================= 首页 ================= */
async function renderHome() {
  markNav('__home');
  ui.title.textContent = '首页';
  ui.viewbar.hidden = true;
  ui.search.hidden = true;
  ui.btnNew.hidden = true;
  const box = ui.content;
  box.innerHTML = '';

  const home = store.schema.home || {};
  const wb = store.workbench;

  box.append(el('div', { class: 'hero' },
    el('h2', { text: home.greeting || wb.name || '今天做点什么？' }),
    home.subtitle ? el('p', { text: home.subtitle }) : null));

  // 我的书桌（schema 里有 desk 表才出现）
  if (store.obj('desk')) {
    const deskSlot = el('div', { class: 'desk-slot' });
    box.append(deskSlot);
    renderDesk(deskSlot);
  }

  // 今天要练（配了学科练习才有）
  if (practiceConfig()) {
    const slot = el('div');
    box.append(slot);
    todaySummary().then((s) => {
      if (!s) return;
      slot.append(el('div', { class: 'today-card', onclick: () => go('#/practice') },
        el('div', { class: 'tc-l' },
          el('div', { class: 'tc-t', text: s.count ? `今天要练 ${s.count} 篇` : '今天的都练完了 🎉' }),
          el('div', { class: 'tc-s', text: s.count
            ? `${s.plan.yesterday.length} 篇昨天的　${s.plan.due.length} 篇该复习　${s.plan.fresh.length} 篇新的`
            : '明天会自动排新的' })),
        el('span', { class: 'primary-btn', text: s.count ? '开始' : '再练几篇' })));
    });
  }

  // 快捷记录
  if (home.quickActions?.length) {
    const row = el('div', { class: 'quick-row' });
    for (const qa of home.quickActions) {
      const o = store.obj(qa.object);
      if (!o) continue;
      row.append(el('button', {
        class: 'quick-btn',
        onclick: () => openRecord(o, null, { prefill: qa.prefill, onSaved: renderHome }),
      }, el('span', { class: 'ic', text: qa.icon || o.icon || '＋' }), qa.label || `记一条${o.label}`));
    }
    box.append(row);
  }

  const statRow = el('div', { class: 'stat-row' });
  const panelWrap = el('div', { class: 'panels' });
  box.append(statRow, panelWrap);

  if (home.principles?.length) {
    box.append(el('div', { class: 'principles' },
      el('h3', { text: home.principlesTitle || '记住这几条' }),
      el('ul', {}, ...home.principles.map((p) => el('li', { text: p })))));
  }

  // 需要哪些表的数据
  const need = new Set([...(home.stats || []), ...(home.panels || [])].map((x) => x.object).filter(Boolean));
  const loaded = {};
  await Promise.all([...need].map(async (k) => {
    try { loaded[k] = await store.load(k); } catch { loaded[k] = []; }
  }));

  for (const s of home.stats || []) {
    const o = store.obj(s.object);
    const recs = loaded[s.object] || [];
    if (!o) continue;
    const dk = s.dateField || mainDateField(o, null);
    let rows = recs.filter((r) => inRange(r[dk], s.range));
    for (const [k, v] of Object.entries(s.filter || {})) rows = rows.filter((r) => String(r[k] ?? '') === String(v));
    let n;
    if (s.agg === 'sum') n = rows.reduce((a, r) => a + (Number(r[s.field]) || 0), 0);
    else if (s.agg === 'avg') n = rows.length ? Math.round(rows.reduce((a, r) => a + (Number(r[s.field]) || 0), 0) / rows.length) : 0;
    else n = rows.length;
    statRow.append(el('div', { class: 'stat' },
      el('div', { class: 'n', text: s.unit ? `${n}${s.unit}` : n }),
      el('div', { class: 'l', text: s.label })));
  }
  if (!statRow.children.length) statRow.remove();

  for (const p of home.panels || []) {
    const o = store.obj(p.object);
    if (!o) continue;
    let rows = loaded[p.object] || [];
    for (const [k, v] of Object.entries(p.filter || {})) rows = rows.filter((r) => String(r[k] ?? '') === String(v));
    const dk = p.dateField || mainDateField(o, null);
    rows = [...rows].sort((a, b) => (parseDate(b[dk]) || 0) - (parseDate(a[dk]) || 0)).slice(0, p.limit || 5);

    const panel = el('div', { class: 'panel' },
      el('h3', {}, p.label || o.label,
        el('span', { style: { float: 'right', fontWeight: '400', cursor: 'pointer', color: 'var(--accent)' },
          text: '全部 ›', onclick: () => go(`#/o/${o.key}/0`) })));
    if (!rows.length) panel.append(el('div', { class: 'readonly-meta', text: '还没有内容' }));
    rows.forEach((r) => panel.append(el('div', {
      class: 'panel-item', onclick: () => openRecord(o, r, { onSaved: renderHome }),
    }, el('span', { class: 'pi-t', text: titleOf(o, r) }),
       el('span', { class: 'pi-m', text: r[dk] ? relDate(r[dk]) : '' }))));
    panelWrap.append(panel);
  }
  if (!panelWrap.children.length) panelWrap.remove();
}

/* ================= 对象页 ================= */
async function renderObject() {
  const obj = store.obj(route.key);
  if (!obj) { go('#/'); return; }
  markNav(obj.key);
  ui.title.textContent = obj.label;
  ui.search.hidden = false;
  ui.btnNew.hidden = false;
  ui.btnNew.textContent = '＋ ' + (obj.newLabel || `新建${obj.label}`);
  ui.btnNew.onclick = () => openRecord(obj, null, { onSaved: renderObject });

  const views = obj.views?.length ? obj.views : [{ type: 'table', label: '全部' }];
  const vi = Math.min(route.view || 0, views.length - 1);
  const view = views[vi];

  ui.viewbar.hidden = views.length < 2;
  ui.viewbar.innerHTML = '';
  views.forEach((v, i) => ui.viewbar.append(el('button', {
    class: 'view-tab' + (i === vi ? ' on' : ''),
    text: v.label || v.type,
    onclick: () => go(`#/o/${obj.key}/${i}`),
  })));

  const box = ui.content;
  box.innerHTML = '';
  box.append(el('div', { class: 'readonly-meta', text: '读取中…' }));

  let records;
  try {
    [records] = await Promise.all([store.load(obj.key), store.loadLinkTargets(obj)]);
  } catch (e) {
    box.innerHTML = '';
    box.append(el('div', { class: 'empty' }, `读不到「${obj.label}」：${e.message}`));
    return;
  }
  if (route.key !== obj.key) return; // 期间切走了

  let rows = [...records];
  for (const [k, v] of Object.entries(view.filter || {})) rows = rows.filter((r) => String(r[k] ?? '') === String(v));

  const q = ui.search.value.trim().toLowerCase();
  if (q) rows = rows.filter((r) => Object.entries(r)
    .filter(([k]) => !k.startsWith('_'))
    .some(([, v]) => String(v ?? '').toLowerCase().includes(q)));

  if (view.sort) {
    const desc = view.sort.startsWith('-');
    const k = desc ? view.sort.slice(1) : view.sort;
    rows.sort((a, b) => {
      const av = a[k] ?? '', bv = b[k] ?? '';
      return (av > bv ? 1 : av < bv ? -1 : 0) * (desc ? -1 : 1);
    });
  } else {
    const dk = mainDateField(obj, view);
    rows.sort((a, b) => (parseDate(b[dk]) || 0) - (parseDate(a[dk]) || 0));
  }

  box.innerHTML = '';
  const fn = VIEWS[view.type] || VIEWS.table;
  fn(box, obj, view, rows, renderObject);

  if (rows.length) {
    box.append(el('div', { class: 'readonly-meta', style: { marginTop: '16px' },
      text: `共 ${rows.length} 条${q ? `（在 ${records.length} 条里搜到）` : ''}` }));
  }
}

/* ================= 备份 & 关于 ================= */
async function doBackup() {
  if (store.meta.storage === 'feishu') {
    toast('飞书版的数据在多维表格里，去表格右上角「⋯ → 导出」下载备份', true);
    return;
  }
  try {
    toast('正在备份…');
    const r = await api.backup();
    toast(`已备份到：${r.name}`);
  } catch (e) { toast(e.message, true); }
}

function showAbout() {
  const m = store.meta;
  const wb = store.workbench;
  const isLocal = m.storage !== 'feishu';
  const line = (k, v) => el('div', { class: 'field' },
    el('label', { text: k }), el('div', { style: { fontSize: '14px', lineHeight: '1.7', wordBreak: 'break-all' } }, v));

  openModal(el('div', { class: 'modal' },
    el('div', { class: 'modal-head' },
      el('h3', { text: `关于「${wb.name}」` }),
      el('button', { class: 'icon-btn', text: '✕', onclick: closeModal })),
    el('div', { class: 'modal-body' },
      line('我的数据存在哪里', isLocal
        ? el('code', { text: m.dataPath || '我的数据/' })
        : '飞书多维表格。在飞书里打开这个表格，就能直接看到、改、导出所有原始数据。'),
      line('页面代码在哪里', el('code', { text: m.appPath || '系统文件/' })),
      line('怎么备份', isLocal
        ? '点左下角「备份数据」，会把「我的数据」整个复制一份到 备份/ 文件夹，可以直接用访达打开。'
        : '在飞书多维表格里「⋯ → 导出」，可导出 Excel / CSV。'),
      line('怎么恢复', isLocal
        ? '把 备份/ 里某个时间的文件夹，整个复制回去覆盖「我的数据」，再重新启动即可。'
        : '在飞书多维表格里用版本历史，或把导出的表重新导入。'),
      line('换电脑怎么办', isLocal
        ? '把整个工作台文件夹拷走就行，数据都在里面，没有任何东西留在别处。'
        : '数据在飞书账号里，换电脑登录同一个飞书就能看到。'),
      line('谁能看到', isLocal
        ? '只有能打开这台电脑的人。这个工作台只监听本机，同一个网络里的其他设备也访问不了。'
        : '取决于你在飞书里给这张多维表格设置的协作权限。'),
      line('数据结构版本', `schema ${store.schema.schemaVersion || '1.0.0'}　应用 ${store.schema.appVersion || '1.0.0'}`)),
    el('div', { class: 'modal-foot' },
      isLocal ? el('button', { class: 'sub-btn', text: '从备份恢复…', onclick: showRestore }) : null,
      el('span', { class: 'spacer' }),
      el('button', { class: 'primary-btn', text: '知道了', onclick: closeModal }))));
}

async function showRestore() {
  let backups = [];
  try { backups = (await (await fetch('/api/backups')).json()).backups || []; }
  catch (e) { return toast(e.message, true); }

  const pick = el('select', { class: 'inp' },
    ...backups.map((b) => el('option', { value: b.id, text: `${b.kind}　${b.name}　（${b.time}）` })));

  openModal(el('div', { class: 'modal', style: { maxWidth: '520px' } },
    el('div', { class: 'modal-head' },
      el('h3', { text: '从备份恢复' }),
      el('button', { class: 'icon-btn', text: '✕', onclick: closeModal })),
    el('div', { class: 'modal-body' },
      backups.length ? el('div', { class: 'field' }, el('label', { text: '恢复到哪个时间点' }), pick)
                     : el('div', { class: 'empty', text: '还没有任何备份' }),
      el('div', { class: 'hint', style: { lineHeight: '1.9' } },
        '恢复会用备份里的内容替换掉现在的「我的数据」。',
        el('br'),
        '别担心弄错：恢复之前会先把当前数据存进 备份/恢复前/，随时能换回来。')),
    el('div', { class: 'modal-foot' },
      el('span', { class: 'spacer' }),
      el('button', { class: 'sub-btn', text: '取消', onclick: closeModal }),
      backups.length ? el('button', {
        class: 'primary-btn', text: '恢复',
        onclick: async () => {
          if (!await confirmBox('确认恢复？', `会用「${pick.selectedOptions[0].textContent.trim()}」替换掉现在的数据。当前数据会先存进 备份/恢复前/。`, '确认恢复')) return;
          try {
            await fetch('/api/restore', { method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: pick.value }) }).then(async (r) => {
                if (!r.ok) throw new Error((await r.json()).error || '恢复失败');
              });
            toast('已恢复，正在重新读取…');
            setTimeout(() => location.reload(), 700);
          } catch (e) { toast(e.message, true); }
        },
      }) : null)));
}

boot();
