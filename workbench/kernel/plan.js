/* 学习计划 —— 每天练几篇、复习节奏、休息日、目标日期。
   存在「我的数据/学习计划.json」：是用户数据，重建工作台不会被覆盖，备份和恢复都带着它。
   改这里只影响排课，不动已经练过的记录。 */
import { el, api, toast, openModal, closeModal, todayStr } from './util.js';

/* 三档节奏对应的复习间隔（天），四个熟练度各一档 */
export const PACES = {
  紧凑: { intervals: [1, 2, 4, 8], desc: '忘得慢，适合考前突击' },
  标准: { intervals: [1, 3, 7, 15], desc: '大多数情况用这个' },
  宽松: { intervals: [2, 5, 12, 30], desc: '每天时间少，或者只想保持手感' },
};

export const DEFAULT_PLAN = {
  dailyNew: 1,
  reviewMax: 6,
  pace: '标准',
  restDays: [],          // 0=周日 … 6=周六
  targetLabel: '',
  targetDate: '',
  targetCount: 0,
};

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

let cached = null;

export async function loadPlan(fallback = {}) {
  if (cached) return cached;
  let saved = {};
  try { saved = (await api.plan()).plan || {}; } catch { saved = {}; }
  cached = { ...DEFAULT_PLAN, ...fallback, ...saved };
  return cached;
}

export async function savePlan(plan) {
  cached = { ...DEFAULT_PLAN, ...plan };
  await api.savePlan(cached);
  return cached;
}

export const intervalsOf = (plan) => (PACES[plan?.pace] || PACES['标准']).intervals;

/** 今天是不是休息日 */
export function isRestDay(plan, d = new Date()) {
  return (plan?.restDays || []).includes(d.getDay());
}

/** 目标进度：还剩几天、按当前速度来不来得及 */
export function targetStatus(plan, doneCount) {
  if (!plan?.targetDate || !plan?.targetCount) return null;
  const today = new Date(todayStr());
  const end = new Date(plan.targetDate);
  const daysLeft = Math.max(0, Math.round((end - today) / 86400000));
  const left = Math.max(0, plan.targetCount - doneCount);
  const restPerWeek = (plan.restDays || []).length;
  const workDays = Math.max(0, Math.round(daysLeft * (7 - restPerWeek) / 7));
  const canDo = workDays * (plan.dailyNew || 1);
  return {
    daysLeft, left, workDays, canDo,
    done: doneCount,
    total: plan.targetCount,
    label: plan.targetLabel || '目标',
    enough: canDo >= left,
    needPerDay: workDays ? Math.ceil(left / workDays) : left,
  };
}

/* ================= 设置面板 ================= */
export function openPlanEditor(plan, onSaved) {
  const cur = { ...DEFAULT_PLAN, ...plan };
  const body = el('div', { class: 'modal-body' });

  const num = (key, label, hint, min, max) => {
    const inp = el('input', { class: 'inp', type: 'number', min: String(min), max: String(max), value: String(cur[key] ?? 0) });
    inp.oninput = () => { cur[key] = Math.max(min, Math.min(max, Number(inp.value) || 0)); };
    return el('label', { class: 'fld' }, el('span', { class: 'fld-l', text: label }), inp,
      hint ? el('span', { class: 'fld-h', text: hint }) : null);
  };

  const paceRow = el('div', { class: 'seg' });
  const paint = () => [...paceRow.children].forEach((b) => b.classList.toggle('on', b.dataset.v === cur.pace));
  Object.entries(PACES).forEach(([k, v]) => {
    paceRow.append(el('button', {
      class: 'seg-b', text: k, title: v.desc, 'data-v': k,
      onclick: () => { cur.pace = k; paint(); paceHint.textContent = v.desc + '　复习间隔：' + v.intervals.join(' / ') + ' 天'; },
    }));
  });
  const paceHint = el('div', { class: 'fld-h', text: PACES[cur.pace].desc + '　复习间隔：' + PACES[cur.pace].intervals.join(' / ') + ' 天' });
  paint();

  const restRow = el('div', { class: 'seg wrap' });
  WEEK.forEach((w, i) => {
    const b = el('button', { class: 'seg-b' + (cur.restDays.includes(i) ? ' on' : ''), text: w });
    b.onclick = () => {
      cur.restDays = cur.restDays.includes(i) ? cur.restDays.filter((x) => x !== i) : [...cur.restDays, i];
      b.classList.toggle('on');
    };
    restRow.append(b);
  });

  const tLabel = el('input', { class: 'inp', value: cur.targetLabel, placeholder: '比如：开学前把课文古诗过完' });
  const tDate = el('input', { class: 'inp', type: 'date', value: cur.targetDate });
  const tCount = el('input', { class: 'inp', type: 'number', min: '0', value: String(cur.targetCount || 0), placeholder: '要过关多少篇' });

  body.append(
    el('p', { class: 'modal-sub', text: '改这里只影响以后怎么排，已经练过的记录不动。' }),
    num('dailyNew', '每天新学几篇', '贪多嚼不烂。一天 1~2 篇，一个月就是 30~60 篇', 0, 10),
    num('reviewMax', '每天最多复习几篇', '到期该复习的太多时，只排这么多，剩下的顺延', 1, 30),
    el('label', { class: 'fld' }, el('span', { class: 'fld-l', text: '复习节奏' }), paceRow, paceHint),
    el('label', { class: 'fld' }, el('span', { class: 'fld-l', text: '休息日' }), restRow,
      el('span', { class: 'fld-h', text: '选中的日子不排新的，只留到期复习——留白也是计划的一部分' })),
    el('div', { class: 'fld-group' },
      el('span', { class: 'fld-l', text: '目标（可不填）' }),
      tLabel, el('div', { class: 'fld-row' }, tDate, tCount),
      el('span', { class: 'fld-h', text: '填了就会算给你看：还剩几天、按现在的速度来不来得及' })),
  );

  const modal = el('div', { class: 'modal' },
    el('div', { class: 'modal-head' }, el('h3', { text: '学习计划' })),
    body,
    el('div', { class: 'modal-foot' },
      el('button', { class: 'sub-btn', text: '取消', onclick: closeModal }),
      el('span', { class: 'spacer' }),
      el('button', {
        class: 'primary-btn', text: '存下来',
        onclick: async () => {
          cur.targetLabel = tLabel.value.trim();
          cur.targetDate = tDate.value;
          cur.targetCount = Number(tCount.value) || 0;
          try {
            const saved = await savePlan(cur);
            closeModal(); toast('计划存好了');
            onSaved?.(saved);
          } catch (e) { toast('没存上：' + e.message, true); }
        },
      })));
  openModal(modal);
}

/** 首页/练习页那一行小字：今天按什么计划排的 */
export function planLine(plan) {
  const bits = [`每天 ${plan.dailyNew} 篇新的`, `最多复习 ${plan.reviewMax} 篇`, `${plan.pace}节奏`];
  if ((plan.restDays || []).length) bits.push(plan.restDays.map((i) => WEEK[i]).join('、') + '休息');
  return bits.join('　·　');
}
