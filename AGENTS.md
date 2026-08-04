# 学科大侦探 · Codex / 其他 Agent 入口

本文件与 `CLAUDE.md` 内容一致，两端共用同一份 `skills/`，改一处三端同步。

## 用户说什么 → 你做什么

| 用户的话 | 读哪个 |
|---|---|
| 「做一套 XX 大侦探」「让孩子自己研究 XX」「做个探究课题 / PBL」 | `skills/subject-detective/SKILL.md` |
| 「做个学习台 / 工作台」「给孩子做个学习系统」 | `skills/study-workbench/SKILL.md` |
| 「从课本里提取 XX」「把这本电子课本整理成清单」 | `skills/textbook-extract/SKILL.md` |
| 「换个界面风格」 | 改 `workbench/kernel/themes/` 里的 CSS，别动结构 |

## 三条不许破的规矩

1. **谜底不能提前出现在孩子拿到的材料上**。探究版证据卡不含权威结构字段，任务书不含成人手册内容。
2. **数据必须真实**。不确定就标注「约」「据传」，或者不写。宁可缺，不可错。
3. **教材内容不进仓库**。见 `NOTICE.md`。需要教材数据走 `textbook-extract`，在用户本地生成。

## 生成完必须自检

`skills/subject-detective/SKILL.md` 末尾有「硬性质量线」，逐条过并逐条汇报。打印类产物要实际验证分页。
