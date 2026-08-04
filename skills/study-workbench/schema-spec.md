# 数据建模：schema.json 规范

> 这是整个 skill 的地基。界面怎么长、飞书建什么表、本地存什么文件，全部由 `schema.json` 派生。
> **先写 schema，再谈页面。schema 没和用户确认，不许开始生成界面。**

---

## 一、四类对象：任何工作台都只由这四类构成

不要按行业想「需要哪些表」，按这四问想：

| 类型 `kind` | 一句话 | 回答的问题 | 典型 |
|---|---|---|---|
| `object` | 你在持续关注谁/什么 | 我管着哪些人和事？ | 学生、孩子、客户、账号、书、产品 |
| `action` | 接下来要做什么 | 我该干什么？ | 任务、备课、选题、跟进、共学计划 |
| `record` | 刚刚发生了什么 | 我看到了什么？ | 课堂观察、成长记录、咨询记录、灵感 |
| `review` | 从中看到了什么 | 我学到了什么？ | 周复盘、月报、教学反思 |

**判断规则：**
- 有"状态会推进"（待办→进行中→完成）→ `action`
- 有"发生时间、写完就不改" → `record`
- 有"档案属性、长期存在、被别的表引用" → `object`
- 有"周期、总结、下一步" → `review`

一个工作台不必四类齐全。最小可用组合：

```
只管个人任务      → action + review
内容创作          → object(选题) + action + record + review
班主任            → object(学生) + action + record + review
家长成长记录      → object(孩子) + action(共学项目) + record(成长记录) + review
咨询师            → object(客户) + action(跟进) + record(咨询记录) + review
```

**反模式**：一上来建十几张表。宁可先建 3 张跑起来，用两周再加。

---

## 二、schema.json 完整结构

```json
{
  "schemaVersion": "1.0.0",
  "appVersion": "1.0.0",

  "workbench": {
    "id": "parent-growth",
    "name": "小满成长记录台",
    "subtitle": "看见他，而不是评价他",
    "owner": "木妈",
    "theme": "warm",
    "storage": "local"
  },

  "objects":  [ /* 见第三节 */ ],
  "home":     { /* 见第五节 */ },
  "practice": { /* 可选，学科练习。见 08-学科内容包.md */ }
}
```

### workbench 字段

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✓ | 英文短横线，用作文件夹名/飞书表格名前缀 |
| `name` | ✓ | 用户看到的工作台名，出现在标题栏和手机桌面图标下 |
| `subtitle` | | 首页副标题，放工作原则/一句话提醒 |
| `owner` | | 谁的工作台 |
| `theme` | | `warm` / `ink` / `forest` / `dusk` / `paper`，见 `assets/kernel/themes/` |
| `storage` | ✓ | `local`（本地文件）或 `feishu`（飞书多维表格） |

> `storage` 是**唯一**区分两条出口的开关。同一份 schema 改这一个词，界面完全不变，数据换个地方落。

---

## 三、objects：数据表定义

```json
{
  "key": "growth_log",
  "label": "成长记录",
  "kind": "record",
  "icon": "🌱",
  "titleField": "title",
  "localFormat": "markdown",
  "fields": [ ... ],
  "views":  [ ... ],
  "defaults": { "happened_at": "@today" }
}
```

| 字段 | 必填 | 说明 |
|---|---|---|
| `key` | ✓ | 英文小写下划线。程序内部标识，**永不改**（改了等于换表） |
| `label` | ✓ | 中文名。CSV 文件名、飞书数据表名、界面菜单名都用它 |
| `kind` | ✓ | `object` / `action` / `record` / `review` |
| `icon` | | 一个 emoji，做左侧导航图标 |
| `titleField` | ✓ | 哪个字段当"这条记录叫什么"，列表和关联选择器显示它 |
| `newLabel` | | 新建按钮上写什么。不写就是"新建<label>"。**记录类一定要写**——「记一道错题」比「新建错题本」自然得多 |
| `localFormat` | | `csv`（默认）或 `markdown`。仅 `storage=local` 时生效，见第六节 |
| `defaults` | | 新建时的默认值，支持 `@today` `@now` `@me` |

---

## 四、fields：字段类型

```json
{ "key": "status", "label": "状态", "type": "select",
  "options": ["待开始", "进行中", "已完成"], "default": "待开始" }
```

| `type` | 界面表现 | 本地 CSV/MD | 飞书字段类型 |
|---|---|---|---|
| `text` | 单行输入 | 原文 | 多行文本 (1) |
| `longtext` | 多行文本框 | Markdown 正文 / CSV 转义 | 多行文本 (1) |
| `number` | 数字输入 | 数字 | 数字 (2) |
| `currency` | 金额输入 | 数字 | 数字 (2)，货币格式 |
| `progress` | 进度条 0–100 | 数字 | 数字 (2)，进度格式 |
| `rating` | 星标 1–5 | 数字 | 数字 (2)，评分格式 |
| `date` | 日期选择 | `YYYY-MM-DD` | 日期 (5) |
| `datetime` | 日期时间 | `YYYY-MM-DD HH:mm` | 日期 (5) |
| `select` | 下拉单选 | 选项文字 | 单选 (3) |
| `multiselect` | 多选标签 | `、` 分隔 | 多选 (4) |
| `tags` | 自由标签 | `、` 分隔 | 多选 (4) |
| `checkbox` | 勾选框 | `是` / `否` | 复选框 (7) |
| `url` | 链接 | 原文 | 超链接 (15) |
| `link` | 关联另一个对象 | 对方的 `记录ID` | 单向关联 (18) |
| `attachment` | 上传文件/图片 | 附件相对路径，`、` 分隔 | 附件 (17) |

字段还有几个可选开关：`required`（必填）、`default`、`placeholder`（输入框里的灰字，**用它写引导问题**）、`hint`（输入框下方的说明）、`showOnCard`（在看板卡片上显示）、`hidden`（不出现在编辑弹窗里）。

`link` 必须写 `"target": "对方对象的 key"`：

```json
{ "key": "child", "label": "孩子", "type": "link", "target": "child" }
```

**每条记录自带三个系统字段**，不用写进 `fields`，程序自动维护：

| 列名 | 说明 |
|---|---|
| `记录ID` | 唯一标识，形如 `rec_20260803_a7f3`。**任何情况下不许改** |
| `创建时间` | 首次保存时间 |
| `更新时间` | 最后一次修改时间 |

---

## 五、views：这张表怎么看

```json
"views": [
  { "type": "board", "label": "内容流程", "groupBy": "status" },
  { "type": "table", "label": "全部选题" },
  { "type": "timeline", "label": "成长时间线", "dateField": "happened_at" }
]
```

| `type` | 用途 | 必填参数 |
|---|---|---|
| `table` | 表格，能排序筛选，最通用 | — |
| `board` | 看板，拖卡片改状态 | `groupBy`（必须是 `select` 字段） |
| `timeline` | 时间线，按日期倒序流式展示 | `dateField` |
| `calendar` | 月历 | `dateField` |
| `gallery` | 图卡墙（作品、素材） | `imageField`（`attachment` 字段） |
| `list` | 紧凑清单 | — |

通用可选参数：`filter`（`{"status": "进行中"}`）、`sort`（`"-happened_at"` 前缀减号=倒序）、`columns`（表格显示哪几列）。

---

## 六、home：首页

首页是工作台最重要的一屏。它回答三件事：**我今天干什么、我快速记什么、我按什么原则做**。

```json
"home": {
  "greeting": "今天看见了什么？",
  "quickActions": [
    { "object": "growth_log", "label": "记一次观察", "icon": "🌱",
      "prefill": { "type": "观察" } },
    { "object": "artwork",    "label": "添加作品",   "icon": "🎨" }
  ],
  "stats": [
    { "label": "本周观察", "object": "growth_log", "agg": "count", "range": "thisWeek" },
    { "label": "共学完成", "object": "project", "agg": "count",
      "filter": { "status": "已完成" }, "range": "thisMonth" },
    { "label": "本月记账", "object": "expense", "agg": "sum", "field": "amount", "range": "thisMonth" }
  ],
  "panels": [
    { "type": "recent", "object": "growth_log", "label": "最近记录", "limit": 5 },
    { "type": "todo",   "object": "project", "label": "本周共学", "filter": { "status": "进行中" } }
  ],
  "principles": [
    "先描述，再判断",
    "问「你怎么想的」，不问「对不对」"
  ]
}
```

- `stats.agg`：`count` / `sum` / `avg`；`sum`/`avg` 需要 `field`
- `stats.range`：`today` / `thisWeek` / `thisMonth` / `all`
- `principles`：**这一项别省**。工作台不只是数据页，也是你的工作方法提醒板。很多人用一个月就弃用，是因为首页只有数字没有方法。

---

## 七、本地存储怎么落地（`storage: local`）

原则：**用户脱离这套程序，仍然能读懂、打开、带走自己的数据。**

| `localFormat` | 落成什么 | 适合 |
|---|---|---|
| `csv`（默认） | `我的数据/学生.csv`，表头是**中文字段名**，Excel/WPS 直接打开 | 结构化的表：任务、档案、账目 |
| `markdown` | `我的数据/成长记录/2026-08-03-第一次自己编故事.md` | 有大段正文的：观察、日记、咨询记录、复盘 |

Markdown 文件长这样，**Obsidian 打开就是一篇正常笔记**：

```markdown
---
记录ID: rec_20260803_a7f3
标题: 第一次自己编故事
孩子: 小满
发生日期: 2026-08-03
类型: 观察
标签: 语言、想象力
创建时间: 2026-08-03 21:14
更新时间: 2026-08-03 21:14
---

睡前没让我讲，他说今天他来讲。讲了一个关于电梯里住着一只猫的故事……
```

正文 = 该对象的**第一个 `longtext` 字段**。其余字段进 frontmatter。

**不许用 SQLite 做唯一数据源**——数据虽然在你电脑里，但你打不开，等于看不见。

---

## 八、飞书存储怎么落地（`storage: feishu`）

一个工作台 = 一个多维表格（Base），每个 object = 一张数据表。

- `label` → 数据表名
- 每个 field → 一列，类型按第四节映射
- `记录ID` → 飞书自带 `record_id`，不额外建列
- `创建时间` / `更新时间` → 用飞书的自动字段（1001 / 1002）
- `link` → 单向关联，指向 `target` 那张表

建表由 `assets/adapters/feishu/bootstrap.mjs` 自动完成，结果写回 `系统文件/feishu.json`：

```json
{
  "app_token": "bascnXXXXXXXX",
  "tables": { "child": "tblXXXX", "growth_log": "tblYYYY" }
}
```

**这个文件里没有任何密钥**，可以放心提交和分享。密钥永远只在 `.env` 或平台环境变量里。

---

## 九、schema 变更协议

`schemaVersion` 只在**数据结构变了**的时候动：

| 改动 | 要不要升 schemaVersion | 要不要备份 |
|---|---|---|
| 改颜色、改文案、改首页排版 | 否 | 否 |
| 加视图 | 否 | 否 |
| **加字段** | 是（小版本） | **是** |
| **改字段 key / 删字段 / 改类型** | 是（大版本） | **是，且必须写迁移** |

改字段 `key` 等于删了旧字段建新字段，**旧数据会丢**。宁可 `key` 难看也不要改，要改就走迁移脚本。

---

## 十、从用户回答到 schema 的推导路径

用户说：

> 我是小学班主任，带一个班 42 人，每天要备课、记课堂上谁状态不对、周五要给家长发反馈。

推导：

```
"我带一个班 42 人"       → object: 学生
"每天要备课"             → action: 教学任务
"记课堂上谁状态不对"      → record: 课堂观察（link 到学生）
"周五给家长发反馈"        → action: 家校沟通  +  review: 周复盘
```

再问三句补全字段：
1. 这个表里，你最想**一眼看到**哪一列？→ 决定 `titleField` 和表格 `columns`
2. 这个表你会**怎么筛**？→ 决定要不要 `select` 字段和 `board` 视图
3. 有没有**必须填**的？→ 决定 `required`

**别问用户要什么字段类型。** 用户描述场景，你负责翻译。
