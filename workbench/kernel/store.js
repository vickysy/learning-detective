// 全局状态：schema、记录缓存、关联表查名
import { api, titleOf } from './util.js';

export const store = {
  meta: null,       // { storage, workbenchPath, dataPath }
  schema: null,
  objects: {},      // key -> object 定义
  cache: {},        // key -> records[]
  loading: {},      // key -> Promise

  get workbench() { return this.schema?.workbench || {}; },
  get objectList() { return this.schema?.objects || []; },

  obj(key) { return this.objects[key]; },

  async init() {
    const meta = await api.meta();
    this.meta = meta;
    this.schema = meta.schema;
    this.objects = {};
    for (const o of this.schema.objects || []) this.objects[o.key] = o;
    return meta;
  },

  /** 读取某张表的全部记录（带缓存）。force=true 强制重取 */
  async load(key, force = false) {
    if (!force && this.cache[key]) return this.cache[key];
    if (!force && this.loading[key]) return this.loading[key];
    const p = api.list(key).then((r) => {
      this.cache[key] = r.records || [];
      delete this.loading[key];
      return this.cache[key];
    }).catch((e) => { delete this.loading[key]; throw e; });
    this.loading[key] = p;
    return p;
  },

  /** 预载某个对象所有 link 字段指向的表，用于显示关联记录的名字 */
  async loadLinkTargets(obj) {
    const targets = [...new Set((obj.fields || [])
      .filter((f) => f.type === 'link' && f.target && this.objects[f.target])
      .map((f) => f.target))];
    await Promise.all(targets.map((t) => this.load(t).catch(() => [])));
  },

  linkName(targetKey, id) {
    const t = this.objects[targetKey];
    const recs = this.cache[targetKey];
    if (!t || !recs) return id;
    const r = recs.find((x) => x._id === id);
    return r ? titleOf(t, r) : id;
  },

  /** 不传 key 就整个清掉（练习一次会同时动好几张表） */
  invalidate(key) { if (key === undefined) this.cache = {}; else delete this.cache[key]; },
};
