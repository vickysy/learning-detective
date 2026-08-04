// 学科练习：排今天的任务 → 出题 → 作答 → 判分 → 回写日志和错题本 → 算下次该练
//
// 三条原则：
//   · 出题全在本地。不联网、不调模型、不花钱。默写题每次随机挑句，所以同一篇练两次不一样。
//   · 理解题机器不判分，只能孩子自己对照参考答案判。假装能自动判理解题是砸招牌的事。
//   · 判错了要能翻案。默写严格，字词宽松，判错的孩子可以点「我其实答对了」。

import { el, api, toast, todayStr, parseDate, pad, closeModal } from './util.js';
import { store } from './store.js';
import { loadPlan, intervalsOf, isRestDay, openPlanEditor, planLine, targetStatus } from './plan.js';

/* ============ 熟练度与间隔 ============ */
export const LEVELS = ['还没', '有点会', '会了', '背熟了'];
const INTERVALS = [1, 3, 7, 15];          // 兜底：没设置学习计划时用这个

const addDays = (n, from = new Date()) => {
  const d = new Date(from);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const yesterdayStr = () => addDays(-1);

/* ============ 配置 ============ */
export function practiceConfig() {
  const p = store.schema?.practice;
  if (!p || !p.packs?.length) return null;
  return {
    dailyNew: p.dailyNew ?? 1,
    reviewMax: p.reviewMax ?? 6,
    intervals: null,      // 由 applyPlan 填
    restToday: false,
    ...p,
    F: {                                   // 字段名映射，让它不绑死某一套 schema
      mastery: p.masteryFields || {}, log: p.logFields || {}, mistake: p.mistakeFields || {},
    },
  };
}

/** 把「我的数据/学习计划.json」里的设置灌进 cfg。没设置过就用 schema 里的默认值。 */
export async function applyPlan(cfg) {
  const plan = await loadPlan({ dailyNew: cfg.dailyNew, reviewMax: cfg.reviewMax });
  cfg.dailyNew = plan.dailyNew;
  cfg.reviewMax = plan.reviewMax;
  cfg.intervals = intervalsOf(plan);
  cfg.restToday = isRestDay(plan);
  cfg.plan = plan;
  return plan;
}

let packCache = null;
export async function loadPacks(cfg) {
  if (packCache) return packCache;
  const out = [];
  for (const id of cfg.packs) {
    try {
      const res = await fetch('/api/packs/' + encodeURIComponent(id));
      if (!res.ok) throw new Error(`内容包「${id}」没读到`);
      out.push(await res.json());
    } catch (e) { toast(e.message, true); }
  }
  packCache = out;
  return out;
}

/* ============ 排今天的任务 ============ */
/**
 * 今天要练什么 =
 *   ① 昨天练过的（趁热打铁，第二天必回顾）
 *   ② 到期的（间隔重复算出来的，防止第 3~7 天的遗忘）
 *   ③ 补新的，直到 dailyNew
 */
export function planToday(cfg, packs, masteryRows) {
  const F = cfg.F.mastery;
  const today = todayStr(), yst = yesterdayStr();
  const all = packs.flatMap((p) => p.items.map((it) => ({ ...it, _pack: p })));
  const byId = new Map(masteryRows.map((r) => [r[F.itemId], r]));

  const seen = new Set();
  const take = (arr, why) => arr.filter((x) => !seen.has(x.id) && seen.add(x.id))
    .map((x) => ({ item: x, row: byId.get(x.id) || null, why }));

  const learned = all.filter((x) => byId.has(x.id));

  const yesterday = take(learned.filter((x) => String(byId.get(x.id)[F.lastAt] || '').slice(0, 10) === yst), '昨天练的');
  const due = take(learned.filter((x) => {
    const n = String(byId.get(x.id)[F.nextAt] || '').slice(0, 10);
    return n && n <= today;
  }), '该复习了').slice(0, cfg.reviewMax);

  // 休息日不排新的，只把到期该复习的留下——留白也是计划的一部分
  const newQuota = cfg.restToday ? 0 : cfg.dailyNew;
  const fresh = take(all.filter((x) => !byId.has(x.id)), '新学').slice(0, newQuota);

  return { yesterday, due, fresh, list: [...yesterday, ...due, ...fresh] };
}

/* ============ 出题 ============ */
const CLAUSE = /[，。？！；、]/;
const strip = (s) => String(s ?? '').replace(/[\s，。？！；：、「」《》""''（）,.?!;:]/g, '');

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/** 一篇出三道：默写、字词、理解。字词没有注释就跳过。 */
export function makeQuestions(item) {
  const qs = [];

  // ① 默写
  const i = Math.floor(Math.random() * item.lines.length);
  const line = item.lines[i];
  const parts = line.split(CLAUSE).filter(Boolean);
  if (parts.length >= 2) {
    const head = parts[0];
    qs.push({ type: 'fill', prompt: `${head}，＿＿＿＿＿＿`, hint: `《${item.title}》`,
      answer: parts.slice(1).join('，') });
  } else if (i > 0) {
    qs.push({ type: 'fill', prompt: `上一句是「${item.lines[i - 1]}」，下一句是？`, hint: `《${item.title}》`,
      answer: line });
  } else {
    qs.push({ type: 'fill', prompt: `《${item.title}》（${item.author}）的第一句是？`, hint: '',
      answer: line });
  }

  // ② 字词
  const keys = Object.keys(item.notes || {}).filter((k) => item.notes[k]);
  if (keys.length) {
    const k = pick(keys);
    qs.push({ type: 'word', prompt: `「${k}」在这里是什么意思？`, hint: `《${item.title}》`,
      answer: item.notes[k] });
  }

  // ③ 理解（只能自己判）
  if (item.think) qs.push({ type: 'think', prompt: item.think, hint: '', answer: null });

  return qs;
}

/**
 * 默写严格（错一个字就是错），字词宽松。
 *
 * 字词题不能用「完全相同」或「包含」来判：孩子说「碧绿的颜色」，
 * 标准答案是「碧绿色」，这明明答对了。所以按**字的重合率**判——
 * 答案里的字有六成以上出现在孩子的回答里，就算对。
 * 宁可放过，不要错杀：判错一次，下次他就不想写了。
 */
export function judge(q, given) {
  if (q.type === 'think') return null;                 // 交给孩子自己判
  const a = strip(q.answer), g = strip(given);
  if (!g || !a) return false;
  if (q.type === 'fill') return a === g;
  if (g === a) return true;
  // 包含关系可以算对，但答得太短不算——答案「碧绿色」只写一个「绿」不该判对
  const enough = g.length >= Math.max(2, Math.ceil(a.length * 0.6));
  if (g.includes(a)) return true;
  if (a.includes(g) && enough) return true;
  if (!enough) return false;
  const chars = [...new Set(a)];
  const hit = chars.filter((c) => g.includes(c)).length;
  return hit / chars.length >= 0.6;
}

/* ============ 交卷：回写三张表 ============ */
export async function submitSession(cfg, results) {
  const F = cfg.F;
  const today = todayStr();
  const wrongs = results.filter((r) => r.correct === false);
  const rights = results.filter((r) => r.correct === true);

  // ① 一次练习写一条学习日志
  if (cfg.log) {
    const titles = [...new Set(results.map((r) => r.item.title))];
    const body = [
      `练了 ${titles.length} 篇：${titles.map((t) => '《' + t + '》').join('、')}`,
      `${rights.length} 对 ${wrongs.length} 错`,
      wrongs.length ? '\n错的：\n' + wrongs.map((r) => `· 《${r.item.title}》${r.q.prompt}\n  我写的：${r.given || '（没写）'}\n  正确：${r.q.answer}`).join('\n') : '\n全对。',
    ].join('\n');
    const rec = {};
    const put = (k, v) => { if (F.log[k]) rec[F.log[k]] = v; };
    put('title', `古诗文练习 · ${titles.slice(0, 2).map((t) => '《' + t + '》').join('')}${titles.length > 2 ? ' 等' : ''}`);
    put('date', today);
    put('subject', cfg.subject || '语文');
    put('minutes', Math.max(1, Math.round(results.length * 1.5)));
    put('feeling', wrongs.length === 0 ? '很顺' : wrongs.length <= rights.length ? '还行' : '有点难');
    put('tags', ['古诗文', '练习']);
    put('body', body);
    try { await api.create(cfg.log, rec); store.invalidate(cfg.log); }
    catch (e) { toast('学习日志没写进去：' + e.message, true); }
  }

  // ② 每道错题写一条错题本
  if (cfg.mistake) {
    for (const r of wrongs) {
      const rec = {};
      const put = (k, v) => { if (F.mistake[k]) rec[F.mistake[k]] = v; };
      const KIND = { fill: '默写', word: '字词', think: '想一想' };
      const CAUSE = { fill: '背不出', word: '记混了', think: '不会' };
      put('title', `《${r.item.title}》${KIND[r.q.type] || '字词'}：${r.q.prompt.slice(0, 24)}`);
      put('date', today);
      put('subject', cfg.subject || '语文');
      put('cause', CAUSE[r.q.type] || '记混了');
      put('wrong', r.given || '（没写出来）');
      put('right', r.q.answer || '（这题没有标准答案，是自己判的「没想到」）');
      put('mastered', '还没');
      try { await api.create(cfg.mistake, rec); }
      catch (e) { toast('错题没写进去：' + e.message, true); }
    }
    if (wrongs.length) store.invalidate(cfg.mistake);
  }

  // ③ 每篇更新背诵进度，算出下次该练哪天
  if (cfg.mastery) {
    const F2 = F.mastery;
    const rows = await store.load(cfg.mastery, true).catch(() => []);
    const byItem = new Map(rows.map((r) => [r[F2.itemId], r]));
    const byPiece = {};
    for (const r of results) (byPiece[r.item.id] ||= { item: r.item, wrong: 0, total: 0 }),
      byPiece[r.item.id].total++, (r.correct === false && byPiece[r.item.id].wrong++);

    for (const { item, wrong } of Object.values(byPiece)) {
      const old = byItem.get(item.id);
      const curLv = Math.max(0, LEVELS.indexOf(old?.[F2.level] ?? '还没'));
      const newLv = wrong ? Math.max(0, curLv - 1) : Math.min(LEVELS.length - 1, curLv + 1);
      const gap = wrong ? 1 : (cfg.intervals || INTERVALS)[newLv];

      const rec = {};
      const put = (k, v) => { if (F2[k]) rec[F2[k]] = v; };
      put('title', item.title);
      put('itemId', item.id);
      put('subject', cfg.subject || '语文');
      put('grade', item.grade || '');
      put('level', LEVELS[newLv]);
      put('lastAt', today);
      put('nextAt', addDays(gap));
      put('times', (Number(old?.[F2.times]) || 0) + 1);
      put('wrongs', (Number(old?.[F2.wrongs]) || 0) + wrong);

      try {
        if (old) await api.update(cfg.mastery, old._id, rec);
        else await api.create(cfg.mastery, rec);
      } catch (e) { toast('背诵进度没存上：' + e.message, true); }
    }
    store.invalidate(cfg.mastery);
  }
}

/* ============ 界面：今天要练 ============ */
export async function renderPractice(box, goHome) {
  const cfg = practiceConfig();
  if (!cfg) {
    box.append(el('div', { class: 'empty' }, '这个工作台还没配学科练习。',
      el('br'), '跟 AI 说「给我的工作台加上古诗文练习」就行。'));
    return;
  }

  box.append(el('div', { class: 'readonly-meta', text: '正在排今天的任务…' }));
  const myPlan = await applyPlan(cfg);
  const packs = await loadPacks(cfg);
  const rows = cfg.mastery ? await store.load(cfg.mastery).catch(() => []) : [];
  const plan = planToday(cfg, packs, rows);
  box.innerHTML = '';

  const total = plan.list.length;
  const done = rows.filter((r) => String(r[cfg.F.mastery.lastAt] || '').slice(0, 10) === todayStr()).length;

  box.append(el('div', { class: 'hero' },
    el('h2', { text: total ? '今天要练这些' : (cfg.restToday ? '今天休息 🌿' : '今天的都练完了 🎉') }),
    el('p', { text: total
      ? `${plan.yesterday.length} 篇昨天练过的　${plan.due.length} 篇该复习的　${plan.fresh.length} 篇新的`
      : cfg.restToday
        ? '按你定的计划，今天不排新的。想练随时可以点下面。'
        : `今天已经练了 ${done} 篇。明天这个时候会自动排新的。` })));

  // 计划条：一行说明 + 改计划入口
  const rerender = () => { box.innerHTML = ''; renderPractice(box, goHome); };
  box.append(el('div', { class: 'plan-bar' },
    el('span', { class: 'plan-txt', text: planLine(myPlan) }),
    el('button', { class: 'sub-btn', text: '改计划', onclick: () => openPlanEditor(myPlan, rerender) })));

  // 目标进度（设了目标才显示）
  const mastered = rows.filter((r) => ['会了', '背熟了'].includes(r[cfg.F.mastery.level])).length;
  const ts = targetStatus(myPlan, mastered);
  if (ts) {
    box.append(el('div', { class: 'target-card' + (ts.enough ? '' : ' tight') },
      el('div', { class: 'tg-t', text: ts.label }),
      el('div', { class: 'tg-bar' }, el('i', { style: { width: Math.min(100, ts.done / ts.total * 100) + '%' } })),
      el('div', { class: 'tg-s', text: ts.left === 0
        ? `已经全部过关，${ts.total} 篇一个不落 🎉`
        : `已过关 ${ts.done}/${ts.total} 篇　还剩 ${ts.daysLeft} 天（能练 ${ts.workDays} 天）` }),
      el('div', { class: 'tg-h', text: ts.left === 0 ? ''
        : ts.enough
          ? `按每天 ${myPlan.dailyNew} 篇的速度，来得及。`
          : `按现在的速度差一点——每天要 ${ts.needPerDay} 篇才够，或者把目标日期往后挪挪。` })));
  }

  if (!total) {
    box.append(el('div', { class: 'empty' },
      el('button', { class: 'sub-btn', text: '我还想再练几篇', onclick: () => startExtra(cfg, packs, rows, box, goHome) })));
    return renderProgress(box, cfg, packs, rows);
  }

  const list = el('div');
  for (const { item, row, why } of plan.list) {
    list.append(el('div', { class: 'list-row' },
      el('span', { class: 't' }, `《${item.title}》`,
        el('span', { class: 'readonly-meta', text: `　${item.author}　${item.grade || ''}` })),
      el('span', { class: 'tag' + (why === '新学' ? ' accent' : ''), text: why }),
      row ? el('span', { class: 'readonly-meta', text: row[cfg.F.mastery.level] || '' }) : null));
  }
  box.append(list);

  box.append(el('div', { style: { marginTop: '22px' } },
    el('button', { class: 'primary-btn', style: { fontSize: '16px', padding: '12px 28px' },
      text: `开始练（${plan.list.length} 篇）`,
      onclick: () => runQuiz(cfg, plan.list.map((x) => x.item), () => goHome()) })));

  renderProgress(box, cfg, packs, rows);
}

function startExtra(cfg, packs, rows, box, goHome) {
  const F = cfg.F.mastery;
  const all = packs.flatMap((p) => p.items);
  const byId = new Map(rows.map((r) => [r[F.itemId], r]));
  // 挑熟练度最低、最久没练的几篇
  const sorted = [...all].sort((a, b) => {
    const la = LEVELS.indexOf(byId.get(a.id)?.[F.level] ?? '还没');
    const lb = LEVELS.indexOf(byId.get(b.id)?.[F.level] ?? '还没');
    if (la !== lb) return la - lb;
    return String(byId.get(a.id)?.[F.lastAt] || '').localeCompare(String(byId.get(b.id)?.[F.lastAt] || ''));
  }).slice(0, 3);
  runQuiz(cfg, sorted, () => goHome());
}

function renderProgress(box, cfg, packs, rows) {
  const F = cfg.F.mastery;
  const all = packs.flatMap((p) => p.items);
  const byId = new Map(rows.map((r) => [r[F.itemId], r]));
  const count = (lv) => all.filter((x) => (byId.get(x.id)?.[F.level] ?? null) === lv).length;
  const untouched = all.filter((x) => !byId.has(x.id)).length;

  box.append(el('h3', { style: { marginTop: '34px', fontSize: '15px' }, text: `全部进度（共 ${all.length} 篇）` }));
  const row = el('div', { class: 'stat-row' });
  row.append(el('div', { class: 'stat' }, el('div', { class: 'n', text: untouched }), el('div', { class: 'l', text: '还没开始' })));
  for (const lv of LEVELS) {
    row.append(el('div', { class: 'stat' }, el('div', { class: 'n', text: count(lv) }), el('div', { class: 'l', text: lv })));
  }
  box.append(row);
}

/* ============ 界面：做题 ============ */
function runQuiz(cfg, items, onDone) {
  const queue = [];
  for (const item of items) for (const q of makeQuestions(item)) queue.push({ item, q });

  const results = [];
  let idx = 0;

  const modal = el('div', { class: 'modal quiz-modal' });
  const head = el('div', { class: 'modal-head' });
  const body = el('div', { class: 'modal-body' });
  const foot = el('div', { class: 'modal-foot' });
  modal.append(head, body, foot);

  function step() {
    head.innerHTML = ''; body.innerHTML = ''; foot.innerHTML = '';

    if (idx >= queue.length) return finish();

    const { item, q } = queue[idx];
    head.append(
      el('h3', { text: `《${item.title}》` }),
      el('span', { class: 'readonly-meta', text: `${idx + 1} / ${queue.length}` }),
      el('button', { class: 'icon-btn', text: '✕', onclick: () => {
        if (results.length) { if (!confirm('现在退出，这次练的就不记了。确定？')) return; }
        closeModal(); onDone();
      } }));
    body.append(el('div', { class: 'quiz-bar' }, el('i', { style: { width: (idx / queue.length * 100) + '%' } })));

    const label = { fill: '默写', word: '字词', think: '想一想' }[q.type];
    body.append(el('div', { class: 'quiz-kind' }, el('span', { class: 'tag accent', text: label }),
      q.hint ? el('span', { class: 'readonly-meta', text: '　' + q.hint }) : null));
    body.append(el('div', { class: 'quiz-q', text: q.prompt }));

    if (q.type === 'think') {
      // 理解题：先自己想，再看参考答案，自己判
      const ta = el('textarea', { class: 'inp', placeholder: '先自己说说看，写几个字也行' });
      body.append(ta);
      foot.append(el('span', { class: 'spacer' }),
        el('button', { class: 'sub-btn', text: '跳过', onclick: () => { results.push({ item, q, given: ta.value, correct: null }); idx++; step(); } }),
        el('button', { class: 'primary-btn', text: '我想好了', onclick: () => {
          foot.innerHTML = '';
          body.append(el('div', { class: 'quiz-ref' },
            el('strong', { text: '这道题没有标准答案。' }),
            el('br'), '自己判：刚才想到的，和你现在读完这段的感觉，差多少？'));
          foot.append(el('span', { class: 'spacer' }),
            ...[['想到了', true], ['差不多', true], ['没想到', false]].map(([t, c]) =>
              el('button', { class: c ? 'sub-btn' : 'danger-btn', text: t,
                onclick: () => { results.push({ item, q, given: ta.value, correct: c, self: t }); idx++; step(); } })));
        } }));
      setTimeout(() => ta.focus(), 60);
      return;
    }

    const inp = el('input', { class: 'inp quiz-input', type: 'text',
      placeholder: q.type === 'fill' ? '把下一句写出来' : '用自己的话说说',
      onkeydown: (e) => { if (e.key === 'Enter') check(); } });
    body.append(inp);
    foot.append(el('span', { class: 'spacer' }),
      el('button', { class: 'sub-btn', text: '不会，看答案', onclick: () => reveal(false, '') }),
      el('button', { class: 'primary-btn', text: '对一下', onclick: check }));
    setTimeout(() => inp.focus(), 60);

    function check() { reveal(judge(q, inp.value), inp.value); }

    function reveal(correct, given) {
      foot.innerHTML = '';
      body.append(el('div', { class: 'quiz-ref ' + (correct ? 'good' : 'bad') },
        el('strong', { text: correct ? '✅ 对了' : '❌ 不对' }),
        el('br'),
        el('span', { text: '正确答案：' }), el('b', { text: q.answer }),
        given && !correct ? el('div', { class: 'readonly-meta', style: { marginTop: '6px' }, text: `你写的：${given}` }) : null));

      const next = () => { idx++; step(); };
      foot.append(
        correct ? null : el('button', { class: 'danger-btn', text: '我其实答对了',
          onclick: () => { results.push({ item, q, given, correct: true }); next(); } }),
        el('span', { class: 'spacer' }),
        el('button', { class: 'primary-btn', text: idx + 1 >= queue.length ? '交卷' : '下一题',
          onclick: () => { results.push({ item, q, given, correct }); next(); } }));
    }
  }

  async function finish() {
    const wrong = results.filter((r) => r.correct === false);
    const right = results.filter((r) => r.correct === true);
    head.innerHTML = ''; body.innerHTML = ''; foot.innerHTML = '';
    head.append(el('h3', { text: '练完了' }));
    body.append(el('div', { class: 'quiz-done' },
      el('div', { class: 'big', text: wrong.length === 0 ? '🎉' : '💪' }),
      el('div', { class: 'n', text: `${right.length} 对　${wrong.length} 错` }),
      el('p', { text: wrong.length === 0
        ? '全对。这几篇会隔久一点再出现。'
        : `错的 ${wrong.length} 道已经记进错题本了，明天还会再出一次。` })));
    foot.append(el('span', { class: 'spacer' }), el('span', { class: 'readonly-meta', text: '正在保存…' }));

    try {
      await submitSession(cfg, results);
      foot.innerHTML = '';
      foot.append(el('span', { class: 'readonly-meta', text: '已存进学习日志' + (wrong.length ? ' 和错题本' : '') }),
        el('span', { class: 'spacer' }),
        el('button', { class: 'primary-btn', text: '好', onclick: () => { closeModal(); onDone(); } }));
    } catch (e) {
      foot.innerHTML = '';
      foot.append(el('span', { class: 'readonly-meta', style: { color: 'var(--danger)' }, text: e.message }),
        el('span', { class: 'spacer' }),
        el('button', { class: 'primary-btn', text: '知道了', onclick: () => { closeModal(); onDone(); } }));
    }
  }

  step();
  const root = document.getElementById('modalRoot');
  root.innerHTML = '';
  root.append(modal);
  root.hidden = false;
}

/* ============ 首页面板用：今天还剩几篇 ============ */
export async function todaySummary() {
  const cfg = practiceConfig();
  if (!cfg) return null;
  try {
    await applyPlan(cfg);
    const packs = await loadPacks(cfg);
    const rows = cfg.mastery ? await store.load(cfg.mastery) : [];
    const plan = planToday(cfg, packs, rows);
    return { count: plan.list.length, plan, cfg, rest: cfg.restToday };
  } catch { return null; }
}
