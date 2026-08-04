#!/usr/bin/env node
/**
 * 把一份 schema.json 组装成一个可以直接双击打开的工作台文件夹。
 *
 *   node build.mjs <schema.json> <输出目录> [--force]
 *
 * 它会：先校验 schema（错了直接报，不生成半成品）→ 铺目录 → 拷内核 →
 * 建空数据表 → 生成《使用说明》。
 *
 * 重要：对已存在的工作台重复执行时，只覆盖「系统文件」，
 * 绝不动「我的数据」和「备份」。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const KERNEL = path.join(HERE, 'kernel');
const ADAPTERS = path.join(HERE, 'adapters');
const STARTERS = path.join(HERE, 'starters');
// 内容包可以放在 build.mjs 同级，也可以放在仓库根目录（本项目用后者）
const PACK_DIRS = [path.join(HERE, 'packs'), path.join(HERE, '..', 'packs')];
const findPack = (id) => PACK_DIRS.map((d) => path.join(d, id + '.json')).find((f) => fs.existsSync(f));

const FIELD_TYPES = ['text', 'longtext', 'number', 'currency', 'progress', 'rating', 'date', 'datetime',
  'select', 'multiselect', 'tags', 'checkbox', 'url', 'link', 'attachment'];
const KINDS = ['object', 'action', 'record', 'review'];
const VIEW_TYPES = ['table', 'board', 'timeline', 'calendar', 'gallery', 'list'];
const RESERVED = ['记录ID', '创建时间', '更新时间'];

/* ---------------- 校验 ---------------- */
export function validate(schema) {
  const errs = [];
  const warns = [];
  const E = (m) => errs.push(m);
  const W = (m) => warns.push(m);

  const wb = schema.workbench;
  if (!wb) E('缺少 workbench');
  else {
    if (!wb.id) E('workbench.id 必填（英文小写短横线）');
    if (!wb.name) E('workbench.name 必填（用户看到的工作台名）');
    if (!['local', 'feishu'].includes(wb.storage)) E('workbench.storage 只能是 local 或 feishu');
  }

  const objs = schema.objects || [];
  if (!objs.length) E('至少要有一张表');
  if (objs.length > 9) W(`一共 ${objs.length} 张表，对第一版偏多了。先砍到 6 张以内，用两周再加。`);

  const keys = new Set();
  for (const o of objs) {
    const at = `表「${o.label || o.key}」`;
    if (!o.key || !/^[a-z][a-z0-9_]*$/.test(o.key)) E(`${at}：key 必须是英文小写下划线`);
    if (keys.has(o.key)) E(`${at}：key 重复了`);
    keys.add(o.key);
    if (!o.label) E(`${at}：label 必填`);
    if (!KINDS.includes(o.kind)) E(`${at}：kind 只能是 ${KINDS.join(' / ')}`);
    if (o.localFormat && !['csv', 'markdown'].includes(o.localFormat)) E(`${at}：localFormat 只能是 csv 或 markdown`);

    const fields = o.fields || [];
    if (!fields.length) E(`${at}：一个字段都没有`);
    if (fields.length > 14) W(`${at}：${fields.length} 个字段，录入会很累。想想哪些是真的每次都要填的。`);

    const fkeys = new Set(), flabels = new Set();
    for (const f of fields) {
      const af = `${at} 字段「${f.label || f.key}」`;
      if (!f.key || !/^[a-z][a-z0-9_]*$/.test(f.key)) E(`${af}：key 必须是英文小写下划线`);
      if (f.key?.startsWith('_')) E(`${af}：key 不能以下划线开头（那是系统字段）`);
      if (fkeys.has(f.key)) E(`${af}：key 在这张表里重复`);
      fkeys.add(f.key);
      if (!f.label) E(`${af}：label 必填`);
      if (RESERVED.includes(f.label)) E(`${af}：「${f.label}」是系统保留列名，换一个`);
      if (flabels.has(f.label)) E(`${af}：label 在这张表里重复（CSV 表头会撞）`);
      flabels.add(f.label);
      if (!FIELD_TYPES.includes(f.type)) E(`${af}：type「${f.type}」不认识，可选 ${FIELD_TYPES.join('/')}`);
      if ((f.type === 'select' || f.type === 'multiselect') && !(f.options || []).length) {
        E(`${af}：${f.type} 必须给 options`);
      }
      if (f.type === 'link') {
        if (!f.target) E(`${af}：link 必须写 target`);
        else if (!objs.some((x) => x.key === f.target)) E(`${af}：target「${f.target}」这张表不存在`);
      }
      if (f.default !== undefined && f.type === 'select' && f.options && !f.options.includes(f.default)) {
        E(`${af}：default「${f.default}」不在 options 里`);
      }
    }

    if (!o.titleField) E(`${at}：必须指定 titleField`);
    else if (!fkeys.has(o.titleField)) E(`${at}：titleField「${o.titleField}」不是这张表的字段`);

    for (const v of o.views || []) {
      const av = `${at} 视图「${v.label || v.type}」`;
      if (!VIEW_TYPES.includes(v.type)) E(`${av}：type 只能是 ${VIEW_TYPES.join('/')}`);
      if (v.type === 'board') {
        const gf = fields.find((f) => f.key === v.groupBy);
        if (!gf) E(`${av}：board 需要 groupBy，且必须是本表字段`);
        else if (gf.type !== 'select') E(`${av}：groupBy「${gf.label}」必须是 select 类型`);
      }
      if ((v.type === 'timeline' || v.type === 'calendar')) {
        const df = v.dateField && fields.find((f) => f.key === v.dateField);
        const anyDate = fields.some((f) => f.type === 'date' || f.type === 'datetime');
        if (v.dateField && !df) E(`${av}：dateField「${v.dateField}」不是本表字段`);
        else if (!v.dateField && !anyDate) E(`${av}：这张表没有日期字段，${v.type} 视图排不出来`);
      }
      if (v.type === 'gallery') {
        const anyAtt = fields.some((f) => f.type === 'attachment');
        if (!anyAtt) E(`${av}：gallery 需要至少一个 attachment 字段`);
      }
      for (const k of Object.keys(v.filter || {})) if (!fkeys.has(k)) E(`${av}：filter 里的「${k}」不是本表字段`);
      const sk = String(v.sort || '').replace(/^-/, '');
      if (sk && !fkeys.has(sk) && !['_created', '_updated'].includes(sk)) E(`${av}：sort「${sk}」不是本表字段`);
    }
    if (!(o.views || []).length) W(`${at}：没写 views，会默认只给一个表格视图。`);
  }

  const home = schema.home || {};
  for (const q of home.quickActions || []) {
    if (!keys.has(q.object)) E(`首页快捷入口指向了不存在的表「${q.object}」`);
  }
  for (const s of home.stats || []) {
    if (!keys.has(s.object)) E(`首页统计指向了不存在的表「${s.object}」`);
    else {
      const o = objs.find((x) => x.key === s.object);
      if ((s.agg === 'sum' || s.agg === 'avg')) {
        const f = (o.fields || []).find((x) => x.key === s.field);
        if (!f) E(`首页统计「${s.label}」用了 ${s.agg} 但 field「${s.field}」不存在`);
        else if (!['number', 'currency', 'progress', 'rating'].includes(f.type)) {
          E(`首页统计「${s.label}」：${f.label} 不是数字类字段，加不起来`);
        }
      }
      for (const k of Object.keys(s.filter || {})) {
        if (!(o.fields || []).some((f) => f.key === k)) E(`首页统计「${s.label}」的 filter「${k}」不是该表字段`);
      }
    }
  }
  for (const p of home.panels || []) if (!keys.has(p.object)) E(`首页面板指向了不存在的表「${p.object}」`);

  // 学科练习
  const pr = schema.practice;
  if (pr) {
    if (!(pr.packs || []).length) E('practice 里没写 packs，练习模块起不来');
    for (const id of pr.packs || []) {
      if (!findPack(id)) E(`内容包「${id}」找不到——应放在 packs/ 或 workbench/packs/ 下`);
    }
    const checkMap = (role, objKey, map, must) => {
      if (!objKey) { if (must.length) E(`practice.${role} 没指定是哪张表`); return; }
      const o = objs.find((x) => x.key === objKey);
      if (!o) { E(`practice.${role} 指向了不存在的表「${objKey}」`); return; }
      const fk = new Set((o.fields || []).map((f) => f.key));
      for (const [alias, key] of Object.entries(map || {})) {
        if (alias.startsWith('_')) continue;
        if (!fk.has(key)) E(`practice.${role}Fields 里的「${alias} → ${key}」不是表「${o.label}」的字段`);
      }
      for (const need of must) {
        if (!map?.[need]) E(`practice.${role}Fields 缺少必需的「${need}」映射`);
      }
      return o;
    };
    const mObj = checkMap('mastery', pr.mastery, pr.masteryFields, ['title', 'itemId', 'level', 'lastAt', 'nextAt']);
    checkMap('log', pr.log, pr.logFields, ['title', 'date', 'body']);
    checkMap('mistake', pr.mistake, pr.mistakeFields, ['title', 'date', 'wrong', 'right']);

    if (mObj && pr.masteryFields?.level) {
      const lf = mObj.fields.find((f) => f.key === pr.masteryFields.level);
      const want = ['还没', '有点会', '会了', '背熟了'];
      if (lf && (lf.type !== 'select' || want.some((w, i) => lf.options?.[i] !== w))) {
        E(`练习要求熟练度字段「${lf.label}」是 select，且选项恰好是：${want.join(' / ')}（顺序也要一致，间隔重复靠它算天数）`);
      }
    }
    const mkObj = objs.find((x) => x.key === pr.mistake);
    const cf = mkObj?.fields.find((f) => f.key === pr.mistakeFields?.cause);
    if (cf && !(cf.options || []).includes('背不出')) {
      W(`错题本的「${cf.label}」没有「背不出」「记混了」这两个选项，默写错题会写不进去`);
    }
  }
  if (!(home.quickActions || []).length) W('首页没有快捷记录入口。录入超过两步，这个工作台大概率会被弃用。');
  if (!(home.principles || []).length) W('首页没写 principles。只有数字没有方法的工作台，用一个月就会停。');

  return { errs, warns };
}

/* ---------------- 组装 ---------------- */
const safeName = (s) => String(s ?? '').replace(/[\\/:*?"<>|\n\r\t]/g, '').trim().slice(0, 40) || '未命名';
const ensure = (p) => { fs.mkdirSync(p, { recursive: true }); return p; };

function copyDir(src, dest) {
  ensure(dest);
  for (const n of fs.readdirSync(src)) {
    const s = path.join(src, n), d = path.join(dest, n);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

function seedData(schema, root) {
  const DATA = ensure(path.join(root, '我的数据'));
  ensure(path.join(DATA, '附件', '图片'));
  ensure(path.join(DATA, '附件', '音频'));
  ensure(path.join(DATA, '附件', '文档'));
  for (const o of schema.objects) {
    if (o.localFormat === 'markdown') { ensure(path.join(DATA, safeName(o.label))); continue; }
    const file = path.join(DATA, safeName(o.label) + '.csv');
    if (fs.existsSync(file)) continue;                       // 已有数据，绝不覆盖
    const head = ['记录ID', ...(o.fields || []).map((f) => f.label), '创建时间', '更新时间'];
    let out = '﻿' + head.join(',') + '\r\n';
    // schema.seed 里的初始内容，只在这张表第一次创建时写入，之后永不重写
    const esc = (v) => { const t = String(v ?? ''); return /[",\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t; };
    const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
    ((schema.seed || {})[o.key] || []).forEach((r, i) => {
      const id = 'rec_seed_' + String(i + 1).padStart(4, '0');
      out += [id, ...(o.fields || []).map((f) => esc(r[f.key])), stamp, stamp].join(',') + '\r\n';
    });
    fs.writeFileSync(file, out, 'utf8');
  }
  ensure(path.join(root, '备份', '自动备份'));
  ensure(path.join(root, '备份', '手动备份'));
}

function manual(schema, root) {
  const wb = schema.workbench;
  const local = wb.storage === 'local';
  const tables = schema.objects.map((o) => {
    const where = o.localFormat === 'markdown'
      ? `我的数据/${safeName(o.label)}/ 里的一堆 .md 文件`
      : `我的数据/${safeName(o.label)}.csv`;
    return `| ${o.icon || ''} ${o.label} | ${o.fields.length} 个字段 | ${local ? where : '飞书多维表格里的同名数据表'} |`;
  }).join('\n');

  return `# ${wb.name} · 使用说明

${wb.subtitle ? `> ${wb.subtitle}\n` : ''}
## 怎么打开

Mac：双击 **打开工作台-Mac.command**
Windows：双击 **打开工作台-Windows.bat**

会弹出一个黑窗口，然后自动打开浏览器。**用的时候别关黑窗口**，关了工作台就停了。
用完直接关掉黑窗口即可。

第一次打开如果提示要装 Node.js，按提示去 https://nodejs.org 下载 LTS 版本装一次就行，以后不用再装。

---

## 我的数据存在哪里

${local ? `就在这个文件夹里的 **我的数据/**。用访达（Windows 用文件资源管理器）直接打开就能看到：

| 表 | | 存成什么 |
|---|---|---|
${tables}

- \`.csv\` 用 Excel、Numbers、WPS 都能直接打开
- \`.md\` 是纯文本，用记事本、备忘录、Obsidian 都能打开
- 上传的图片和文件在 **我的数据/附件/** 里，按 图片 / 音频 / 文档 分好了

**没有任何数据存在别的地方。** 不联网也能用。` : `在飞书多维表格里。在飞书打开那张表，就能看到、改、导出全部原始数据。

| 表 | | 存在哪 |
|---|---|---|
${tables}`}

---

## 怎么备份

${local ? `点左下角 **备份数据**，会把「我的数据」整个复制一份到 **备份/手动备份/** 里。

另外，**每天第一次打开工作台时会自动备份一次**，存在 备份/自动备份/ 里，保留最近 7 天。

想更保险：把整个工作台文件夹放进 iCloud、坚果云、百度网盘同步盘，或者定期拷到 U 盘。` : `在飞书多维表格里点右上角「⋯ → 导出」，可以导出成 Excel 或 CSV。建议每月导一次存到本地。`}

## 数据丢了怎么恢复

${local ? `1. 打开 **备份/** 文件夹
2. 找到你要恢复的那个时间点的文件夹
3. 把它整个复制出来，改名成「我的数据」，替换掉原来的
4. 重新双击打开工作台

也可以在工作台里点「这个工作台 → 从备份恢复」，它会先把当前的数据存进 备份/恢复前/，再恢复——**恢复也能后悔**。` : `飞书多维表格自带版本历史，右上角可以回退。或者把之前导出的表重新导入。`}

## 换电脑怎么办

${local ? `把**整个工作台文件夹**拷到新电脑（U 盘、网盘、AirDrop 都行），装好 Node.js，双击打开即可。数据全在文件夹里，没有任何东西留在原来的电脑上。` : `数据在飞书账号里，新电脑登录同一个飞书就能看到。`}

## 谁能看到我的数据

${local ? `**只有能打开这台电脑的人。**

这个工作台只监听 127.0.0.1（也就是「只有本机」），同一个 Wi-Fi 下的其他手机、电脑都访问不到，公网上更加没有。它也不会在后台往任何地方上传数据。

如果哪天你想在手机上也能用，那就不再是本地版了，得换成飞书数据库版——找 AI 说「把这个工作台换成飞书版」。` : `取决于你在飞书里给这张多维表格设置的协作权限。默认只有你自己。加人之前先想清楚这张表里有没有不该给对方看的内容。`}

## 怎么彻底删掉

${local ? `把整个工作台文件夹拖进废纸篓，清空。没有云端副本，删了就是真的删了——所以删之前先确认备份还要不要。` : `在飞书里删掉这张多维表格，并清空回收站。`}

---

## 想加功能 / 改样子

对 AI 说人话就行，比如：

- 「给这个工作台加一个『${schema.objects[0]?.label || '新表'}』的月历视图」
- 「首页多显示一个『本月完成了几件事』」
- 「把颜色换成深色的」

**但要提醒 AI 一句：只能改「系统文件」，不许动「我的数据」。**

改字段（加一列、改类型）之前，一定先点「备份数据」。

---

数据结构版本 ${schema.schemaVersion || '1.0.0'}　应用版本 ${schema.appVersion || '1.0.0'}
`;
}

/* ---------------- 主流程 ---------------- */
export function build(schemaPath, outDir) {
  const schema = JSON.parse(fs.readFileSync(schemaPath, 'utf8'));
  const { errs, warns } = validate(schema);
  if (warns.length) console.log('\n提醒：\n' + warns.map((w) => '  · ' + w).join('\n'));
  if (errs.length) {
    console.error('\nschema 有问题，没有生成任何东西：\n' + errs.map((e) => '  ✗ ' + e).join('\n') + '\n');
    process.exitCode = 1;
    return null;
  }

  const root = ensure(path.resolve(outDir));
  const SYS = ensure(path.join(root, '系统文件'));

  // 系统文件可以随便重写
  fs.rmSync(path.join(SYS, 'app'), { recursive: true, force: true });
  copyDir(KERNEL, path.join(SYS, 'app'));
  fs.writeFileSync(path.join(SYS, 'schema.json'), JSON.stringify(schema, null, 2), 'utf8');

  if (schema.workbench.storage === 'local') {
    fs.copyFileSync(path.join(ADAPTERS, 'local', 'server.js'), path.join(SYS, 'server.js'));
    const mac = path.join(root, '打开工作台-Mac.command');
    fs.copyFileSync(path.join(STARTERS, '打开工作台-Mac.command'), mac);
    fs.chmodSync(mac, 0o755);
    fs.copyFileSync(path.join(STARTERS, '打开工作台-Windows.bat'), path.join(root, '打开工作台-Windows.bat'));
  } else {
    copyDir(path.join(ADAPTERS, 'feishu'), SYS);
    const mac = path.join(root, '本地试运行-Mac.command');
    fs.copyFileSync(path.join(STARTERS, '本地试运行-Mac.command'), mac);
    fs.chmodSync(mac, 0o755);
    // 密钥永远不进代码，也永远不进版本库
    const gi = path.join(root, '.gitignore');
    const rules = ['.env', '.env.*', '!.env.example', '备份/', 'node_modules/'].join('\n') + '\n';
    if (!fs.existsSync(gi)) fs.writeFileSync(gi, rules, 'utf8');
    else if (!fs.readFileSync(gi, 'utf8').includes('.env')) fs.appendFileSync(gi, '\n' + rules);
  }

  // 学科内容包：只补缺的。用户可能改过里面的年级标注或加过篇目，绝不覆盖。
  for (const id of schema.practice?.packs || []) {
    const src = findPack(id) || '';
    const dest = path.join(ensure(path.join(SYS, 'packs')), id + '.json');
    if (!src || !fs.existsSync(src)) { console.log(`  ⚠️  内容包「${id}」在 skill 里找不到`); continue; }
    if (fs.existsSync(dest)) console.log(`  = 内容包「${id}」已存在，保留你改过的版本`);
    else fs.copyFileSync(src, dest);
  }

  // 飞书版的数据在飞书，本地不建空表，免得用户以为数据存在两个地方
  if (schema.workbench.storage === 'local') seedData(schema, root);   // 只补缺的，不覆盖已有
  fs.writeFileSync(path.join(root, '使用说明.md'), manual(schema, root), 'utf8');

  console.log(`\n✅ 工作台已生成：${root}`);
  console.log(`   ${schema.objects.length} 张表　${schema.objects.reduce((a, o) => a + o.fields.length, 0)} 个字段`);
  console.log(schema.workbench.storage === 'local'
    ? `   双击「打开工作台-Mac.command」就能用\n`
    : `   下一步：填 .env 里的飞书凭证，再跑 node 系统文件/bootstrap.mjs 建表\n`);
  return root;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , schemaPath, outDir] = process.argv;
  if (!schemaPath || !outDir) {
    console.error('用法：node build.mjs <schema.json> <输出目录>');
    process.exit(1);
  }
  build(schemaPath, outDir);
}
