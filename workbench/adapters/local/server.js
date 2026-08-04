#!/usr/bin/env node
/**
 * 本地文件适配器 —— 工作台的「后端」
 *
 * 它做三件事：
 *   1. 把 系统文件/app/ 里的页面发给浏览器
 *   2. 把你的增删改查，落到「我的数据」文件夹里的 CSV 和 Markdown
 *   3. 备份和恢复
 *
 * 三条铁律（改代码时不要破坏）：
 *   · 只监听 127.0.0.1，同一个 Wi-Fi 下别的设备也访问不到
 *   · 只读写「我的数据」和「备份」两个文件夹，绝不碰外面
 *   · 零 npm 依赖，只用 Node 自带模块
 */

'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

/* ============ 路径 ============ */
const SYS   = __dirname;                     // 系统文件/
const ROOT  = path.dirname(SYS);             // 工作台根目录
const APP   = path.join(SYS, 'app');         // 页面
const DATA  = path.join(ROOT, '我的数据');
const FILES = path.join(DATA, '附件');
const BACKUP = path.join(ROOT, '备份');
const AUTO_BK = path.join(BACKUP, '自动备份');
const MANUAL_BK = path.join(BACKUP, '手动备份');
const PRE_RESTORE = path.join(BACKUP, '恢复前');
const SCHEMA_FILE = path.join(SYS, 'schema.json');

const SYS_ID = '记录ID', SYS_CREATED = '创建时间', SYS_UPDATED = '更新时间';
const SEP = '、';
const KEEP_DAILY = 7;

/* ============ 小工具 ============ */
const pad = (n) => String(n).padStart(2, '0');
const nowStamp = () => { const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const todayStr = () => nowStamp().slice(0, 10);
const fileStamp = () => { const d = new Date();
  return `${todayStr()}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`; };

const ensure = (p) => { fs.mkdirSync(p, { recursive: true }); return p; };

function newId() {
  const d = new Date();
  const rnd = Math.random().toString(16).slice(2, 8);
  return `rec_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}_${rnd}`;
}

/** 文件名安全化：去掉路径分隔符和系统保留字符 */
function safeName(s, max = 40) {
  return String(s ?? '').replace(/[\\/:*?"<>|\n\r\t]/g, '').trim().slice(0, max) || '未命名';
}

/** 把任意用户给的相对路径钉死在某个根目录内，防目录穿越 */
function within(root, rel) {
  const p = path.resolve(root, '.' + path.sep + String(rel).replace(/^[/\\]+/, ''));
  if (p !== root && !p.startsWith(root + path.sep)) throw new Error('不允许访问这个位置');
  return p;
}

/* ============ schema ============ */
function loadSchema() {
  if (!fs.existsSync(SCHEMA_FILE)) throw new Error('找不到 系统文件/schema.json');
  let raw;
  try { raw = JSON.parse(fs.readFileSync(SCHEMA_FILE, 'utf8')); }
  catch (e) { throw new Error('系统文件/schema.json 格式坏了：' + e.message); }
  if (!Array.isArray(raw.objects) || !raw.objects.length) throw new Error('schema.json 里没有 objects');
  return raw;
}
const objOf = (schema, key) => {
  const o = (schema.objects || []).find((x) => x.key === key);
  if (!o) throw new Error(`没有这张表：${key}`);
  return o;
};
const fieldsOf = (obj) => obj.fields || [];
const isMulti = (t) => t === 'multiselect' || t === 'tags' || t === 'attachment';

/* ============ 值 <-> 文本 ============ */
function toText(field, v) {
  if (v === null || v === undefined) return '';
  const t = field.type;
  if (t === 'checkbox') return (v === true || v === '是' || v === 'true') ? '是' : '否';
  if (t === 'link') {
    const arr = Array.isArray(v) ? v : (v === '' ? [] : [v]);
    return arr.filter(Boolean).join(SEP);
  }
  if (isMulti(t)) {
    const arr = Array.isArray(v) ? v : String(v).split(/[、,，;；]/);
    return arr.map((s) => String(s).trim()).filter(Boolean).join(SEP);
  }
  return String(v);
}

function fromText(field, s) {
  const t = field.type;
  if (s === '' || s === undefined || s === null) return isMulti(t) || t === 'link' ? [] : '';
  if (t === 'checkbox') return s === '是' || s === 'true' || s === '1';
  if (t === 'number' || t === 'currency' || t === 'progress' || t === 'rating') {
    const n = Number(s); return Number.isNaN(n) ? '' : n;
  }
  if (t === 'link') {
    const arr = String(s).split(/[、,，;；]/).map((x) => stripLinkLabel(x.trim())).filter(Boolean);
    return field.multiple ? arr : (arr[0] || '');
  }
  if (isMulti(t)) return String(s).split(/[、,，;；]/).map((x) => x.trim()).filter(Boolean);
  return s;
}

/** 关联字段在 CSV 里写成「显示名 «rec_xxx»」，读的时候把 ID 抠出来 */
const LINK_RE = /«(rec_[A-Za-z0-9_]+)»/;
function stripLinkLabel(s) {
  const m = String(s).match(LINK_RE);
  return m ? m[1] : String(s).trim();
}
function decorateLink(schema, field, id) {
  if (!id) return '';
  try {
    const target = objOf(schema, field.target);
    const rows = readAll(schema, target);
    const hit = rows.find((r) => r._id === id);
    if (hit) {
      const title = String(hit[target.titleField] ?? '').trim();
      if (title) return `${safeName(title, 30)} «${id}»`;
    }
  } catch { /* 关联表读不到就退回裸 ID */ }
  return id;
}

/* ============ CSV ============ */
function parseCSV(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c === '\r') { /* 忽略 */ }
    else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((x) => String(x).trim() !== ''));
}

const csvCell = (v) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const toCSV = (rows) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';

const csvPath = (obj) => path.join(DATA, safeName(obj.label) + '.csv');
const headersOf = (obj) => [SYS_ID, ...fieldsOf(obj).map((f) => f.label), SYS_CREATED, SYS_UPDATED];

function readCSVRecords(obj) {
  const file = csvPath(obj);
  if (!fs.existsSync(file)) return [];
  const rows = parseCSV(fs.readFileSync(file, 'utf8'));
  if (!rows.length) return [];
  const head = rows[0].map((h) => String(h).trim());
  const idx = (name) => head.indexOf(name);
  const out = [];
  for (const r of rows.slice(1)) {
    const rec = {
      _id: r[idx(SYS_ID)] || newId(),
      _created: r[idx(SYS_CREATED)] || '',
      _updated: r[idx(SYS_UPDATED)] || '',
    };
    for (const f of fieldsOf(obj)) {
      let i = idx(f.label);
      if (i < 0) i = head.indexOf(f.key);        // 容错：表头被改成英文 key
      rec[f.key] = i >= 0 ? fromText(f, r[i] ?? '') : (isMulti(f.type) ? [] : '');
    }
    out.push(rec);
  }
  return out;
}

function writeCSVRecords(schema, obj, records) {
  const head = headersOf(obj);
  const rows = [head];
  for (const rec of records) {
    const line = [rec._id];
    for (const f of fieldsOf(obj)) {
      if (f.type === 'link') {
        const ids = Array.isArray(rec[f.key]) ? rec[f.key] : (rec[f.key] ? [rec[f.key]] : []);
        line.push(ids.map((id) => decorateLink(schema, f, id)).join(SEP));
      } else line.push(toText(f, rec[f.key]));
    }
    line.push(rec._created || '', rec._updated || '');
    rows.push(line);
  }
  ensure(DATA);
  fs.writeFileSync(csvPath(obj), toCSV(rows), 'utf8');
}

/* ============ Markdown ============ */
const mdDir = (obj) => path.join(DATA, safeName(obj.label));
const bodyFieldOf = (obj) => fieldsOf(obj).find((f) => f.type === 'longtext');

function parseFrontmatter(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: text };
  const meta = {};
  for (const line of m[1].split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i < 0) continue;
    const k = line.slice(0, i).trim();
    let v = line.slice(i + 1).trim();
    if (/^".*"$/.test(v)) v = v.slice(1, -1).replace(/\\"/g, '"');
    meta[k] = v;
  }
  return { meta, body: m[2] };
}

function buildFrontmatter(schema, obj, rec) {
  const body = bodyFieldOf(obj);
  const lines = [`${SYS_ID}: ${rec._id}`];
  for (const f of fieldsOf(obj)) {
    if (body && f.key === body.key) continue;
    let v;
    if (f.type === 'link') {
      const ids = Array.isArray(rec[f.key]) ? rec[f.key] : (rec[f.key] ? [rec[f.key]] : []);
      v = ids.map((id) => decorateLink(schema, f, id)).join(SEP);
    } else v = toText(f, rec[f.key]);
    if (/[:#"\n]/.test(v)) v = '"' + v.replace(/"/g, '\\"').replace(/\n/g, ' ') + '"';
    lines.push(`${f.label}: ${v}`);
  }
  lines.push(`${SYS_CREATED}: ${rec._created || ''}`, `${SYS_UPDATED}: ${rec._updated || ''}`);
  return `---\n${lines.join('\n')}\n---\n\n${body ? (rec[body.key] || '') : ''}\n`;
}

function readMDRecords(obj) {
  const dir = mdDir(obj);
  if (!fs.existsSync(dir)) return [];
  const body = bodyFieldOf(obj);
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.toLowerCase().endsWith('.md')) continue;
    const { meta, body: text } = parseFrontmatter(fs.readFileSync(path.join(dir, name), 'utf8'));
    const rec = {
      _id: meta[SYS_ID] || newId(),
      _created: meta[SYS_CREATED] || '',
      _updated: meta[SYS_UPDATED] || '',
      _file: name,
    };
    for (const f of fieldsOf(obj)) {
      if (body && f.key === body.key) { rec[f.key] = text.trim(); continue; }
      const raw = meta[f.label] !== undefined ? meta[f.label] : meta[f.key];
      rec[f.key] = fromText(f, raw ?? '');
    }
    out.push(rec);
  }
  return out;
}

function mdFileName(obj, rec, existing) {
  const dateField = fieldsOf(obj).find((f) => f.type === 'date' || f.type === 'datetime');
  const d = (dateField && String(rec[dateField.key] || '').slice(0, 10)) || (rec._created || todayStr()).slice(0, 10);
  const title = safeName(rec[obj.titleField] || '记录', 30);
  let name = `${d}-${title}.md`;
  if (existing && existing.has(name)) name = `${d}-${title}-${rec._id.slice(-4)}.md`;
  return name;
}

function writeMDRecord(schema, obj, rec, oldFile) {
  const dir = ensure(mdDir(obj));
  const existing = new Set(fs.readdirSync(dir));
  if (oldFile) existing.delete(oldFile);
  const name = mdFileName(obj, rec, existing);
  fs.writeFileSync(path.join(dir, name), buildFrontmatter(schema, obj, rec), 'utf8');
  if (oldFile && oldFile !== name && fs.existsSync(path.join(dir, oldFile))) {
    fs.unlinkSync(path.join(dir, oldFile));
  }
  return name;
}

/* ============ 统一读写 ============ */
const useMD = (obj) => obj.localFormat === 'markdown';
const readAll = (schema, obj) => (useMD(obj) ? readMDRecords(obj) : readCSVRecords(obj));

function createRecord(schema, obj, fields) {
  const rec = { _id: newId(), _created: nowStamp(), _updated: nowStamp() };
  for (const f of fieldsOf(obj)) rec[f.key] = fields[f.key] !== undefined ? fields[f.key] : (isMulti(f.type) ? [] : '');
  if (useMD(obj)) writeMDRecord(schema, obj, rec);
  else writeCSVRecords(schema, obj, [...readCSVRecords(obj), rec]);
  return rec;
}

function updateRecord(schema, obj, id, fields) {
  const all = readAll(schema, obj);
  const i = all.findIndex((r) => r._id === id);
  if (i < 0) throw new Error('找不到这条记录，可能已经被删了');
  const rec = { ...all[i] };
  for (const f of fieldsOf(obj)) if (fields[f.key] !== undefined) rec[f.key] = fields[f.key];
  rec._updated = nowStamp();
  if (useMD(obj)) writeMDRecord(schema, obj, rec, all[i]._file);
  else { all[i] = rec; writeCSVRecords(schema, obj, all); }
  return rec;
}

function deleteRecord(schema, obj, id) {
  const all = readAll(schema, obj);
  const hit = all.find((r) => r._id === id);
  if (!hit) throw new Error('找不到这条记录');
  if (useMD(obj)) {
    const p = path.join(mdDir(obj), hit._file);
    if (fs.existsSync(p)) fs.unlinkSync(p);
  } else writeCSVRecords(schema, obj, all.filter((r) => r._id !== id));
  return true;
}

/* ============ 备份 ============ */
function copyData(destDir) {
  ensure(path.dirname(destDir));
  if (fs.existsSync(destDir)) fs.rmSync(destDir, { recursive: true, force: true });
  ensure(DATA);
  fs.cpSync(DATA, destDir, { recursive: true });
  return destDir;
}

function autoBackup() {
  const dest = path.join(AUTO_BK, todayStr());
  if (fs.existsSync(dest)) return null;                 // 今天已备份过
  copyData(dest);
  const days = fs.readdirSync(AUTO_BK).filter((n) => /^\d{4}-\d{2}-\d{2}$/.test(n)).sort();
  for (const old of days.slice(0, Math.max(0, days.length - KEEP_DAILY))) {
    fs.rmSync(path.join(AUTO_BK, old), { recursive: true, force: true });
  }
  return dest;
}

function listBackups() {
  const out = [];
  for (const [kind, dir] of [['自动备份', AUTO_BK], ['手动备份', MANUAL_BK], ['恢复前', PRE_RESTORE]]) {
    if (!fs.existsSync(dir)) continue;
    for (const n of fs.readdirSync(dir)) {
      const p = path.join(dir, n);
      if (!fs.statSync(p).isDirectory()) continue;
      out.push({ kind, name: n, id: `${kind}/${n}`, time: fs.statSync(p).mtime.toISOString().slice(0, 16).replace('T', ' ') });
    }
  }
  return out.sort((a, b) => (a.time < b.time ? 1 : -1));
}

function restoreBackup(id) {
  const [kind, name] = String(id).split('/');
  const dirMap = { 自动备份: AUTO_BK, 手动备份: MANUAL_BK, 恢复前: PRE_RESTORE };
  if (!dirMap[kind]) throw new Error('备份位置不对');
  const src = within(dirMap[kind], name);
  if (!fs.existsSync(src)) throw new Error('这个备份不存在了');
  copyData(path.join(PRE_RESTORE, fileStamp()));        // 先把现在的存一份，恢复也能后悔
  fs.rmSync(DATA, { recursive: true, force: true });
  fs.cpSync(src, DATA, { recursive: true });
  return true;
}

/* ============ HTTP ============ */
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4',
  '.pdf': 'application/pdf', '.txt': 'text/plain; charset=utf-8', '.md': 'text/markdown; charset=utf-8' };

const sendJSON = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
};

function sendFile(res, file) {
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('Not found'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
    'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

function readBody(req, limit = 60 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('文件太大了（单次上限 60MB）')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

/** 极简 multipart 解析，只取文件字段 */
function parseMultipart(buf, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!m) throw new Error('上传格式不对');
  const boundary = Buffer.from('--' + (m[1] || m[2]).trim());
  const files = [];
  let pos = buf.indexOf(boundary);
  while (pos >= 0) {
    const start = pos + boundary.length;
    if (buf.slice(start, start + 2).toString() === '--') break;
    const headEnd = buf.indexOf('\r\n\r\n', start);
    if (headEnd < 0) break;
    const head = buf.slice(start, headEnd).toString('utf8');
    const next = buf.indexOf(boundary, headEnd);
    if (next < 0) break;
    const content = buf.slice(headEnd + 4, next - 2);        // 去掉结尾 \r\n
    const fn = /filename\*?=(?:UTF-8''([^\r\n;]+)|"([^"]*)")/i.exec(head);
    if (fn) {
      const raw = fn[1] ? decodeURIComponent(fn[1]) : fn[2];
      if (raw) files.push({ filename: raw, data: content });
    }
    pos = next;
  }
  return files;
}

const IMG = /\.(png|jpe?g|gif|webp|bmp|heic|svg)$/i;
const AUD = /\.(mp3|m4a|wav|aac|ogg|amr)$/i;
const DANGER = /\.(exe|bat|cmd|sh|command|app|scr|msi|jar|com|pif|vbs|ps1|dll)$/i;

function saveUpload(f) {
  if (DANGER.test(f.filename)) throw new Error('不接收可执行文件');
  const sub = IMG.test(f.filename) ? '图片' : AUD.test(f.filename) ? '音频' : '文档';
  const ym = todayStr().slice(0, 7).replace('-', '');
  const dir = ensure(path.join(FILES, sub, ym));
  const ext = path.extname(f.filename);
  let base = safeName(path.basename(f.filename, ext), 30) || '文件';
  let name = base + ext;
  let i = 1;
  while (fs.existsSync(path.join(dir, name))) name = `${base}-${i++}${ext}`;
  fs.writeFileSync(path.join(dir, name), f.data);
  return { name, path: path.join('附件', sub, ym, name).split(path.sep).join('/') };
}

/* ============ 路由 ============ */
async function handle(req, res, url) {
  const p = url.pathname;

  if (p === '/api/meta') {
    const schema = loadSchema();
    return sendJSON(res, 200, {
      storage: 'local',
      schema,
      workbenchPath: ROOT,
      dataPath: DATA,
      appPath: SYS,
      backups: listBackups(),
    });
  }

  if (p === '/api/records') {
    const schema = loadSchema();
    if (req.method === 'GET') {
      const obj = objOf(schema, url.searchParams.get('object'));
      return sendJSON(res, 200, { records: readAll(schema, obj) });
    }
    const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
    const obj = objOf(schema, body.object);
    if (req.method === 'POST')   return sendJSON(res, 200, { record: createRecord(schema, obj, body.fields || {}) });
    if (req.method === 'PATCH')  return sendJSON(res, 200, { record: updateRecord(schema, obj, body.id, body.fields || {}) });
    if (req.method === 'DELETE') { deleteRecord(schema, obj, body.id); return sendJSON(res, 200, { ok: true }); }
    return sendJSON(res, 405, { error: '不支持的方法' });
  }

  if (p === '/api/attachments' && req.method === 'POST') {
    const buf = await readBody(req);
    const files = parseMultipart(buf, req.headers['content-type']).map(saveUpload);
    return sendJSON(res, 200, { files });
  }

  if (p === '/api/backup' && req.method === 'POST') {
    const name = fileStamp();
    copyData(path.join(MANUAL_BK, name));
    return sendJSON(res, 200, { ok: true, name: `备份/手动备份/${name}` });
  }
  if (p === '/api/backups') return sendJSON(res, 200, { backups: listBackups() });
  if (p === '/api/restore' && req.method === 'POST') {
    const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
    restoreBackup(body.id);
    return sendJSON(res, 200, { ok: true });
  }

  // 学习计划：存在「我的数据/学习计划.json」，是用户数据，重建工作台不会被覆盖
  if (p === '/api/plan') {
    const file = path.join(DATA, '学习计划.json');
    if (req.method === 'GET') {
      let plan = {};
      if (fs.existsSync(file)) {
        try { plan = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { plan = {}; }
      }
      return sendJSON(res, 200, { plan });
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}');
      ensure(DATA);
      fs.writeFileSync(file, JSON.stringify(body.plan || {}, null, 2), 'utf8');
      return sendJSON(res, 200, { ok: true });
    }
  }

  // 学科内容包（古诗文题库等）。改 系统文件/packs/*.json 后刷新页面即可生效。
  if (p === '/api/packs' || p.startsWith('/api/packs/')) {
    const dir = path.join(SYS, 'packs');
    const rest = decodeURIComponent(p.slice('/api/packs'.length).replace(/^\//, ''));
    if (!rest) {
      const list = fs.existsSync(dir)
        ? fs.readdirSync(dir).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)) : [];
      return sendJSON(res, 200, { packs: list });
    }
    return sendFile(res, within(dir, rest.endsWith('.json') ? rest : rest + '.json'));
  }

  // 附件
  if (p.startsWith('/files/')) {
    return sendFile(res, within(DATA, decodeURIComponent(p.slice('/files/'.length))));
  }

  // 页面
  const rel = p === '/' ? 'index.html' : decodeURIComponent(p.slice(1));
  return sendFile(res, within(APP, rel));
}

const server = http.createServer(async (req, res) => {
  // 只信任本机来的请求
  const ra = req.socket.remoteAddress || '';
  if (!(ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1')) {
    res.writeHead(403); return res.end('只允许本机访问');
  }
  const url = new URL(req.url, 'http://127.0.0.1');
  try {
    await handle(req, res, url);
  } catch (e) {
    if (!res.headersSent) sendJSON(res, 400, { error: e.message });
    else res.end();
    if (!/找不到|不允许|太大/.test(e.message)) console.error('  ⚠️ ', e.message);
  }
});

/* ============ 启动 ============ */
function openBrowser(u) {
  if (process.env.NO_OPEN) return;
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'start' : 'xdg-open';
  try { spawn(cmd, [u], { shell: process.platform === 'win32', stdio: 'ignore', detached: true }).unref(); } catch {}
}

function listen(port, tries = 20) {
  server.once('error', (e) => {
    if (e.code === 'EADDRINUSE' && tries > 0) return listen(port + 1, tries - 1);
    console.error('\n启动失败：', e.message, '\n');
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    const u = `http://127.0.0.1:${port}`;
    let name = '工作台';
    try { name = loadSchema().workbench?.name || name; } catch {}
    console.log(`\n  ${name} 已经打开`);
    console.log(`  ${u}`);
    console.log(`\n  你的数据在：${DATA}`);
    console.log(`  用完直接关掉这个黑窗口就行。\n`);
    openBrowser(u);
  });
}

[DATA, FILES, AUTO_BK, MANUAL_BK].forEach(ensure);
try {
  const bk = autoBackup();
  if (bk) console.log(`  已自动备份今天的数据 → ${path.relative(ROOT, bk)}`);
} catch (e) { console.error('  自动备份没成功：', e.message); }

listen(Number(process.env.PORT) || 7788);
